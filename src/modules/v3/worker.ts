import {createPrismaClient} from '../../lib/prisma-client';
import 'dotenv/config';
import {randomUUID} from 'node:crypto';
import {PrismaClient,Prisma} from '@/generated/prisma/client';
import {boundedDatabaseUrl} from '@/lib/db-pool';
import {AppError,tenant,lockTenant,lockedTenant,type Tx} from './core';
import {extract,compileSkill} from './documents';
import {runRequest} from './agent';
import {consumeCall,recordProviderUsage,ensureRunning,EXECUTION_MS,MAX_MODEL_CALLS,retryDelay} from './execution';

type Job={id:string;userId:string;sessionId:string;kind:string;resourceId:string;attempts:number;leaseToken:string};
const leaseMs=180000;
async function claim(client:PrismaClient,kind:string):Promise<Job|null>{
  return client.$transaction(async tx=>{
    const rows=await tx.$queryRaw<Array<{id:string;userId:string}>>`
      SELECT j.id,j."userId" FROM "V3Job" j
      WHERE j.kind=${kind} AND ((j.state='queued' AND j."runAt"<=now()) OR (j.state='running' AND j."leaseUntil"<now()))
      AND NOT EXISTS (SELECT 1 FROM "V3Job" k WHERE k."userId"=j."userId" AND k.kind=j.kind AND k.state='running' AND k."leaseUntil">now())
      ORDER BY j."runAt",j."createdAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
    if(!rows.length)return null;
    const row=rows[0];
    const lock=await tx.$queryRaw<Array<{locked:boolean}>>`SELECT pg_try_advisory_xact_lock(hashtext(${row.userId})) AS locked`;
    if(!lock[0].locked)return null;
    if(await tx.v3Job.count({where:{userId:row.userId,kind,state:'running',leaseUntil:{gt:new Date()}}}))return null;
    return tx.v3Job.update({where:{id:row.id},data:{state:'running',attempts:{increment:1},leaseToken:randomUUID(),leaseUntil:new Date(Date.now()+leaseMs)}}) as Promise<Job>;
  });
}
async function fenced<T>(client:PrismaClient,job:Job,fn:(tx:Tx)=>Promise<T>){
  return lockedTenant(job.userId,async tx=>{
    const own=await tx.v3Job.updateMany({where:{id:job.id,state:'running',leaseToken:job.leaseToken,leaseUntil:{gt:new Date()}},data:{updatedAt:new Date(),leaseUntil:new Date(Date.now()+leaseMs)}});
    if(own.count!==1)throw new AppError('JOB_LEASE_LOST',409);
    return fn(tx);
  },client);
}
async function stage(client:PrismaClient,job:Job,value:string){
  await fenced(client,job,async tx=>{await tx.v3Request.updateMany({where:{id:job.resourceId,userId:job.userId,sessionId:job.sessionId,status:{in:['queued','running']}},data:{status:'running',stage:value}});});
}
async function finish(client:PrismaClient,job:Job,answer?:Prisma.InputJsonValue){
  await fenced(client,job,async tx=>{
    if(answer){
      const request=await tx.v3Request.findFirst({where:{id:job.resourceId,userId:job.userId,sessionId:job.sessionId}});
      const session=await tx.v3Session.findFirst({where:{id:job.sessionId,userId:job.userId,archivedAt:null}});
      const provider=await tx.v3Provider.findUnique({where:{userId:job.userId}});
      if(!request||!session||session.knowledgeRevision!==request.knowledgeRevision||provider?.revision!==request.providerRevision)throw new AppError('CONTEXT_CHANGED',409);
      await tx.v3Request.updateMany({where:{id:job.resourceId,userId:job.userId,sessionId:job.sessionId},data:{status:'completed',stage:'completed',answer:typeof answer==='object'&&!Array.isArray(answer)?{...answer,llmCalls:request.llmAttempts}:answer,imageData:null,errorCode:null}});
    }
    await tx.v3Job.update({where:{id:job.id},data:{state:'completed',leaseUntil:null,leaseToken:null}});
  });
}
async function document(client:PrismaClient,job:Job){
  const doc=await fenced(client,job,async tx=>{
    const d=await tx.v3Document.findFirst({where:{id:job.resourceId,userId:job.userId,sessionId:job.sessionId}});
    if(!d)throw new AppError('DOCUMENT_NOT_FOUND',404);
    await tx.v3Document.update({where:{id:d.id},data:{status:'processing',errorCode:null}});return d;
  });
  const sections=await extract(doc.name,Buffer.from(doc.original));
  await fenced(client,job,async tx=>{
    const active=await tx.v3Session.findFirst({where:{id:job.sessionId,userId:job.userId,archivedAt:null}});
    if(!active)throw new AppError('SESSION_NOT_FOUND',404);
    await tx.v3Section.deleteMany({where:{userId:job.userId,sessionId:job.sessionId,documentId:doc.id}});
    for(const section of sections){
      const id=randomUUID();
      const skill=compileSkill(section,doc.name,id);
      await tx.v3Section.create({data:{id,userId:job.userId,sessionId:job.sessionId,documentId:doc.id,...section,skill:{create:skill}}});
    }
    await tx.v3Document.update({where:{id:doc.id},data:{status:'ready',errorCode:null}});
    await tx.v3Session.update({where:{userId_id:{userId:job.userId,id:job.sessionId}},data:{knowledgeRevision:{increment:1}}});
    await tx.v3Job.update({where:{id:job.id},data:{state:'completed',leaseToken:null,leaseUntil:null}});
  });
}
async function fail(client:PrismaClient,job:Job,error:unknown){
  const code=error instanceof AppError?error.code:job.kind==='document'?'DOCUMENT_EXTRACTION_FAILED':'AGENT_FAILED';
  if(code==='JOB_LEASE_LOST')return;
  const retry=error instanceof AppError&&error.retryable&&job.attempts<3;
  try{await fenced(client,job,async tx=>{
    const wait=retryDelay(job.attempts,error instanceof AppError?error.retryAfterMs:undefined);
    const request=job.kind==='agent'?await tx.v3Request.findFirst({where:{id:job.resourceId,userId:job.userId,sessionId:job.sessionId},select:{deadlineAt:true,llmAttempts:true}}):null;
    const again=retry&&(!request||(request.llmAttempts<MAX_MODEL_CALLS&&(!request.deadlineAt||request.deadlineAt.getTime()>Date.now()+wait)));
    await tx.v3Job.update({where:{id:job.id},data:{state:again?'queued':'failed',runAt:new Date(Date.now()+wait),leaseUntil:null,leaseToken:null}});
    if(job.kind==='agent')await tx.v3Request.updateMany({where:{id:job.resourceId,userId:job.userId,sessionId:job.sessionId},data:{status:again?'queued':'failed',stage:again?'retrying':'failed',errorCode:code,...(!again?{imageData:null}:{})}});
    else await tx.v3Document.updateMany({where:{id:job.resourceId,userId:job.userId,sessionId:job.sessionId},data:{status:again?'queued':'failed',errorCode:code}});
  });}catch(e){if(!(e instanceof AppError&&e.code==='JOB_LEASE_LOST'))throw e;}
}
async function executeAgent(client:PrismaClient,job:Job){
 const deadline=await fenced(client,job,async tx=>{
  const r=await tx.v3Request.findFirst({where:{id:job.resourceId,userId:job.userId,sessionId:job.sessionId,status:{in:['queued','running']}}});
  if(!r)throw new AppError('JOB_LEASE_LOST',409);
  if(r.llmAttempts>=MAX_MODEL_CALLS)throw new AppError('MODEL_BUDGET_EXHAUSTED',409);
  const deadlineAt=r.deadlineAt||new Date(Date.now()+EXECUTION_MS);
  if(deadlineAt.getTime()<=Date.now())throw new AppError('REQUEST_DEADLINE_EXCEEDED',409);
  await tx.v3Request.update({where:{id:r.id},data:{status:'running',deadlineAt}});
  return deadlineAt;
 });
 const controller=new AbortController(),signal=controller.signal;
 const timer=setTimeout(()=>controller.abort(new AppError('REQUEST_DEADLINE_EXCEEDED',409)),Math.max(0,deadline.getTime()-Date.now()));
 let checking=false;
 const monitor=setInterval(()=>{if(checking||signal.aborted)return;checking=true;
  void Promise.all([client.v3Job.findFirst({where:{id:job.id,state:'running',leaseToken:job.leaseToken,leaseUntil:{gt:new Date()}},select:{id:true}}),client.user.findFirst({where:{id:job.userId,isActive:true,role:'customer'},select:{id:true}})])
    .then(([j,u])=>{if(!j)controller.abort(new AppError('JOB_LEASE_LOST',409));else if(!u)controller.abort(new AppError('ACCOUNT_DISABLED',403));})
    .catch(()=>controller.abort(new AppError('WORKER_DATABASE_UNAVAILABLE',503,true))).finally(()=>checking=false);
 },1000);
 try{
  const answer=await runRequest(client,job.userId,job.sessionId,job.resourceId,async s=>{ensureRunning(signal);await stage(client,job,s);},{signal,beforeCall:()=>consumeCall(client,job.userId,job.sessionId,job.resourceId,signal,{id:job.id,token:job.leaseToken}),recordUsage:(call,usage)=>recordProviderUsage(client,job.userId,job.sessionId,job.resourceId,call,usage)});
  ensureRunning(signal);await finish(client,job,answer);
 }finally{clearInterval(monitor);clearTimeout(timer);}
}
export async function processOne(client:PrismaClient,kind:'agent'|'document'){
  const job=await claim(client,kind);if(!job)return false;
  try{
    if(job.attempts>3)throw new AppError('RETRY_BUDGET_EXHAUSTED',409);
    const user=await client.user.findFirst({where:{id:job.userId,isActive:true,role:'customer'},select:{id:true}});if(!user)throw new AppError('ACCOUNT_DISABLED',403);
    if(kind==='document')await document(client,job);
    else await executeAgent(client,job);
  }catch(e){await fail(client,job,e);}
  return true;
}
async function main(){
  const url=process.env.V3_WORKER_DATABASE_URL;if(!url)throw new Error('V3_WORKER_DATABASE_URL required');
  const kind=process.argv[2];if(kind!=='agent'&&kind!=='document')throw new Error('Usage: worker.ts agent|document');
  const client=createPrismaClient(url,4);
  let stopping=false;process.on('SIGINT',()=>{stopping=true;});process.on('SIGTERM',()=>{stopping=true;});
  console.log('V3 worker started:',kind);
  let nextCleanup=0;
  try{while(!stopping){try{if(kind==='document'&&Date.now()>=nextCleanup){nextCleanup=Date.now()+3600000;try{const rows=await client.$queryRaw<Array<{summary:unknown}>>`SELECT public.genova_cleanup_operational() AS summary`;console.log('Operational cleanup',rows[0]?.summary);}catch{console.warn('Operational cleanup unavailable');}}if(!await processOne(client,kind))await new Promise(r=>setTimeout(r,1000));}catch(e){console.error('Worker operation failed:',e instanceof Error?e.name:'unknown');await new Promise(r=>setTimeout(r,2000));}}}
  finally{await client.$disconnect();}
}
if(process.argv[1]?.replace(/\\/g,'/').endsWith('/worker.ts'))main().catch(e=>{console.error(e instanceof Error?e.message:'Worker startup failed');process.exitCode=1;});
