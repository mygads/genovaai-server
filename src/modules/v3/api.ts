import {z} from 'zod';
import {AppError,hash,identity,tenant,session,limit,lockTenant,lockedTenant,result,failure} from './core';
import {providerInput,normalizeBase,models,probe,seal,unseal} from './provider';
import {detectDocument,MAX_UPLOAD} from './document-validation';
import {signIn,refresh,signOut} from './auth';
import {prisma} from '@/lib/prisma';
import {archivedSessions,restoreSession,purgeSession,usage,pagination} from './lifecycle';
import {adminOverview,adminUsers,adminEvents,changeAccountStatus,editAccount,deleteAccount,adminMonitoring} from './administration';
import {boundedBytes} from './bounded-body';
import {changePassword,resetAccountPassword} from './passwords';
import {activity} from './activity';

const sessionInput=z.object({name:z.string().trim().min(1).max(100),knowledgeMode:z.enum(['knowledge_first','knowledge_only']).default('knowledge_first')});
const sessionPatch=sessionInput.partial();
const askInput=z.object({question:z.string().trim().min(1).max(16000),imageData:z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/).max(2_000_000).optional(),mode:z.enum(['fast','auto','deep']).default('auto'),idempotencyKey:z.string().uuid()});
const providerTest=providerInput.extend({vision:z.boolean().default(false)});
const providerModelInput=providerInput.omit({model:true});
const requestSelect={id:true,sessionId:true,question:true,mode:true,model:true,status:true,stage:true,answer:true,errorCode:true,createdAt:true,updatedAt:true,llmAttempts:true,usageReports:true,promptTokens:true,completionTokens:true,totalTokens:true,startedAt:true,finishedAt:true,stageDurations:true} as const;
const documentSelect={id:true,name:true,mime:true,size:true,status:true,errorCode:true,createdAt:true,updatedAt:true} as const;
const providerSelect={baseUrl:true,model:true,revision:true,vision:true,testedAt:true,updatedAt:true} as const;
async function readJson(req:Request,max=2_100_000){
  const reader=req.body?.getReader();if(!reader)return {};
  const buffers:Uint8Array[]=[];let size=0;
  try{while(true){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;if(size>max){await reader.cancel();throw new AppError('REQUEST_TOO_LARGE',413);}buffers.push(chunk.value);}}
  finally{reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(buffers).toString('utf8'));}catch{throw new AppError('INVALID_JSON');}
}
export async function handle(req:Request,path:string[]){
  try{
    if(process.env.GENOVA_V3_ENABLED!=='1')throw new AppError('V3_DISABLED',404);
    const method=req.method;
    const [root,id,resource,resourceId,action]=path;
    if(root==='auth'){
      if(method==='POST'&&id==='login')return await signIn(req,await readJson(req,4096));
      if(method==='POST'&&id==='refresh')return await refresh(req,await readJson(req,4096));
      if(method==='POST'&&id==='logout')return await signOut(req);
    }
    const actor=await identity(req),userId=actor.userId;
    if(root==='auth'&&id==='change-password'&&method==='POST')return result(await changePassword(actor,await readJson(req,4096)));
    if(root==='me'&&method==='GET'){
      const data=await prisma.user.findUnique({where:{id:userId},select:{id:true,name:true,email:true,role:true}});
      return result(data);
    }
    if(actor.role!=='customer'&&root!=='admin')throw new AppError('ADMIN_STUDY_FORBIDDEN',403);
    if(root==='usage'&&method==='GET')return result(await usage(userId));
    if(root==='provider'){
      if(!id&&method==='GET')return result(await tenant(userId,tx=>tx.v3Provider.findUnique({where:{userId},select:providerSelect})));
      if(id==='models'&&method==='POST'){
        const input=providerModelInput.parse(await readJson(req,4096));
        await tenant(userId,tx=>limit(tx,userId,'provider_models',6));
        return result(await models({...input,model:''}));
      }
      if(id==='test'&&method==='POST'){
        const input=providerTest.parse(await readJson(req,4096));
        await tenant(userId,tx=>limit(tx,userId,'provider_test',6));
        return result(await probe(input,input.vision));
      }
      if(!id&&method==='PUT'){
        const input=providerTest.parse(await readJson(req,4096));
        await tenant(userId,tx=>limit(tx,userId,'provider_save',4));
        const p={...input,baseUrl:normalizeBase(input.baseUrl)};
        await probe(p,p.vision);
        return result(await tenant(userId,async tx=>{await lockTenant(tx,userId);return tx.v3Provider.upsert({where:{userId},create:{userId,baseUrl:p.baseUrl,apiKeyCipher:seal(userId,p.apiKey),model:p.model,vision:p.vision,testedAt:new Date()},update:{baseUrl:p.baseUrl,apiKeyCipher:seal(userId,p.apiKey),model:p.model,vision:p.vision,testedAt:new Date(),revision:{increment:1}},select:providerSelect});}));
      }
      if(id==='models-saved'&&method==='POST'){
        await tenant(userId,tx=>limit(tx,userId,'provider_models',6));
        const p=await tenant(userId,tx=>tx.v3Provider.findUnique({where:{userId}}));
        if(!p)throw new AppError('PROVIDER_NOT_CONFIGURED',409);
        return result(await models({baseUrl:p.baseUrl,apiKey:unseal(userId,p.apiKeyCipher),model:p.model}));
      }
      if((id==='test-model'&&method==='POST')||(id==='model'&&method==='PUT')){
        const input=z.object({model:z.string().trim().min(1).max(200),vision:z.boolean().default(false)}).parse(await readJson(req,4096));
        await tenant(userId,tx=>limit(tx,userId,'provider_test',6));
        const p=await tenant(userId,tx=>tx.v3Provider.findUnique({where:{userId}}));
        if(!p)throw new AppError('PROVIDER_NOT_CONFIGURED',409);
        const report=await probe({baseUrl:p.baseUrl,apiKey:unseal(userId,p.apiKeyCipher),model:input.model},input.vision);
        if(id==='test-model')return result(report);
        return result(await tenant(userId,async tx=>{
          await lockTenant(tx,userId);
          const updated=await tx.v3Provider.updateMany({where:{userId,revision:p.revision},data:{model:input.model,vision:input.vision,revision:{increment:1},testedAt:new Date()}});
          if(!updated.count)throw new AppError('PROVIDER_CHANGED',409);
          return tx.v3Provider.findUnique({where:{userId},select:providerSelect});
        }));
      }
      if(id==='test-saved'&&method==='POST'){
        await tenant(userId,tx=>limit(tx,userId,'provider_test',6));
        const p=await tenant(userId,tx=>tx.v3Provider.findUnique({where:{userId}}));
        if(!p)throw new AppError('PROVIDER_NOT_CONFIGURED',409);
        return result(await probe({baseUrl:p.baseUrl,apiKey:unseal(userId,p.apiKeyCipher),model:p.model},p.vision));
      }
      if(!id&&method==='DELETE'){
        await tenant(userId,async tx=>{await lockTenant(tx,userId);await tx.v3Provider.deleteMany({where:{userId}});await tx.v3Job.updateMany({where:{userId,kind:'agent',state:{in:['queued','running']}},data:{state:'cancelled',leaseToken:null,leaseUntil:null}});await tx.v3Request.updateMany({where:{userId,status:{in:['queued','running']}},data:{status:'cancelled',stage:'cancelled',imageData:null,errorCode:'PROVIDER_REMOVED'}});});
        return result({});
      }
    }
    if(root==='sessions'){
      if(id==='archived'&&method==='GET')return result(await archivedSessions(userId,req));
      if(id&&resource==='restore'&&method==='POST')return result(await restoreSession(userId,id));
      if(id&&resource==='purge'&&method==='DELETE'){const p=z.object({confirmName:z.string().max(100)}).parse(await readJson(req,4096));return result(await purgeSession(userId,id,p.confirmName));}
      if(!id&&method==='GET')return result(await tenant(userId,tx=>tx.v3Session.findMany({where:{userId,archivedAt:null},orderBy:{updatedAt:'desc'},take:100,select:{id:true,name:true,knowledgeMode:true,knowledgeRevision:true,updatedAt:true,_count:{select:{documents:true,requests:true}}}})));
      if(!id&&method==='POST'){
        const input=sessionInput.parse(await readJson(req,4096));
        return result(await tenant(userId,async tx=>{await lockTenant(tx,userId);await limit(tx,userId,'session_create',10);if(await tx.v3Session.count({where:{userId,archivedAt:null}})>=100)throw new AppError('SESSION_LIMIT',409);return tx.v3Session.create({data:{userId,...input}});}),201);
      }
      if(!id)throw new AppError('NOT_FOUND',404);
      if(!resource&&method==='GET')return result(await tenant(userId,tx=>session(tx,userId,id)));
      if(resource==='activity'&&!resourceId&&method==='GET')return result(await activity(userId,id));
      if(!resource&&method==='PATCH'){
        const input=sessionPatch.parse(await readJson(req,4096));
        return result(await tenant(userId,async tx=>{await lockTenant(tx,userId);await session(tx,userId,id);return tx.v3Session.update({where:{userId_id:{userId,id}},data:{...input,...(input.knowledgeMode?{knowledgeRevision:{increment:1}}:{})}});}));
      }
      if(!resource&&method==='DELETE'){
        await tenant(userId,async tx=>{
          await lockTenant(tx,userId);await session(tx,userId,id);
          await tx.v3Job.updateMany({where:{userId,sessionId:id,state:{in:['queued','running']}},data:{state:'cancelled',leaseToken:null,leaseUntil:null}});
          await tx.v3Request.updateMany({where:{userId,sessionId:id,status:{in:['queued','running']}},data:{status:'cancelled',stage:'cancelled',imageData:null}});
          await tx.v3Document.updateMany({where:{userId,sessionId:id,status:{in:['queued','processing']}},data:{status:'failed',errorCode:'SESSION_ARCHIVED'}});
          await tx.v3Session.update({where:{userId_id:{userId,id}},data:{archivedAt:new Date(),knowledgeRevision:{increment:1}}});
        });return result({});
      }
      if(resource==='documents'){
        if(!resourceId&&method==='GET')return result(await tenant(userId,async tx=>{await session(tx,userId,id);return tx.v3Document.findMany({where:{userId,sessionId:id},select:documentSelect,orderBy:{createdAt:'desc'},take:100});}));
        if(!resourceId&&method==='POST'){
          const length=Number(req.headers.get('content-length'));
          if(!length||length>MAX_UPLOAD+65536)throw new AppError('DOCUMENT_SIZE_LIMIT',413);
          await tenant(userId,async tx=>{await session(tx,userId,id);await limit(tx,userId,'upload',10);});
          const raw=await boundedBytes(req,MAX_UPLOAD+65536);
          const form=await new Request(req.url,{method:'POST',headers:{'Content-Type':req.headers.get('content-type')||''},body:new Uint8Array(raw)}).formData(),file=form.get('file');
          if(!(file instanceof File))throw new AppError('FILE_REQUIRED');
          if(file.size>MAX_UPLOAD)throw new AppError('DOCUMENT_SIZE_LIMIT',413);
          const buffer=Buffer.from(await file.arrayBuffer()),name=file.name.replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,200),mime=detectDocument(name,buffer),sha256=hash(buffer);
          return result(await tenant(userId,async tx=>{
            await lockTenant(tx,userId);await session(tx,userId,id);
            const existing=await tx.v3Document.findUnique({where:{userId_sessionId_sha256:{userId,sessionId:id,sha256}},select:documentSelect});
            if(existing)return existing;
            const quota=await tx.v3Document.aggregate({where:{userId},_sum:{size:true},_count:{id:true}});
            if((quota._sum.size||0)+buffer.length>100*1024*1024||quota._count.id>=100)throw new AppError('STORAGE_QUOTA_EXCEEDED',409);
            const doc=await tx.v3Document.create({data:{userId,sessionId:id,name,mime,size:buffer.length,sha256,original:buffer},select:documentSelect});
            await tx.v3Job.create({data:{userId,sessionId:id,kind:'document',resourceId:doc.id}});
            return doc;
          }),202);
        }
        if(resourceId&&method==='GET'&&action==='download'){
          const doc=await tenant(userId,async tx=>{await session(tx,userId,id);return tx.v3Document.findFirst({where:{id:resourceId,userId,sessionId:id},select:{name:true,original:true}});});
          if(!doc)throw new AppError('DOCUMENT_NOT_FOUND',404);
          return new Response(new Uint8Array(doc.original),{headers:{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename*=UTF-8\'\''+encodeURIComponent(doc.name),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
        }
        if(resourceId&&method==='DELETE'){
          await tenant(userId,async tx=>{
            await lockTenant(tx,userId);await session(tx,userId,id);
            const deleted=await tx.v3Document.deleteMany({where:{id:resourceId,userId,sessionId:id}});
            if(!deleted.count)throw new AppError('DOCUMENT_NOT_FOUND',404);
            await tx.v3Job.deleteMany({where:{userId,sessionId:id,kind:'document',resourceId}});
            await tx.v3Session.update({where:{userId_id:{userId,id}},data:{knowledgeRevision:{increment:1}}});
          });return result({});
        }
        if(resourceId&&action==='retry'&&method==='POST'){
          return result(await tenant(userId,async tx=>{
            await lockTenant(tx,userId);await session(tx,userId,id);
            const updated=await tx.v3Document.updateMany({where:{id:resourceId,userId,sessionId:id,status:'failed'},data:{status:'queued',errorCode:null}});
            if(!updated.count)throw new AppError('DOCUMENT_NOT_RETRYABLE',409);
            await tx.v3Job.updateMany({where:{userId,sessionId:id,kind:'document',resourceId},data:{state:'queued',attempts:0,runAt:new Date(),leaseUntil:null,leaseToken:null}});
            return {id:resourceId,status:'queued'};
          }),202);
        }
      }
      if(resource==='skills'&&method==='GET'){
        return result(await tenant(userId,async tx=>{
          await session(tx,userId,id);
          if(resourceId){
            const skill=await tx.v3Skill.findFirst({where:{id:resourceId,userId,sessionId:id},select:{id:true,name:true,description:true,markdown:true,version:true,section:{select:{locator:true,document:{select:{id:true,name:true}}}}}});
            if(!skill)throw new AppError('SKILL_NOT_FOUND',404);return skill;
          }
          return tx.v3Skill.findMany({where:{userId,sessionId:id},select:{id:true,name:true,description:true,version:true,section:{select:{locator:true,document:{select:{id:true,name:true}}}}},orderBy:{id:'asc'},...pagination(req,100,500)});
        }));
      }
      if(resource==='requests'){
        if(!resourceId&&method==='GET')return result(await tenant(userId,async tx=>{await session(tx,userId,id);return tx.v3Request.findMany({where:{userId,sessionId:id},select:requestSelect,orderBy:[{createdAt:'desc'},{id:'desc'}],...pagination(req,50,100)});}));
        if(!resourceId&&method==='POST'){
          const input=askInput.parse(await readJson(req)),inputHash=hash(JSON.stringify({sessionId:id,question:input.question,imageData:input.imageData||null,mode:input.mode}));
          return result(await lockedTenant(userId,async tx=>{
            // One scoped admission read instead of separate session, provider and queue queries.
            const [s]=await tx.$queryRaw<Array<{knowledgeMode:string;knowledgeRevision:number;providerRevision:number|null;model:string|null;tested:boolean;pending:number}>>`SELECT s."knowledgeMode",s."knowledgeRevision",p.revision AS "providerRevision",p.model,(p."testedAt" IS NOT NULL) AS tested,(SELECT count(*)::int FROM "V3Job" j WHERE j."userId"=${userId} AND j.kind='agent' AND j.state IN ('queued','running')) AS pending FROM "V3Session" s LEFT JOIN "V3Provider" p ON p."userId"=s."userId" WHERE s.id=${id} AND s."userId"=${userId} AND s."archivedAt" IS NULL`;
            if(!s)throw new AppError('SESSION_NOT_FOUND',404);
            const previous=await tx.v3Request.findUnique({where:{userId_idempotencyKey:{userId,idempotencyKey:input.idempotencyKey}},select:{...requestSelect,inputHash:true}});
            if(previous){if(previous.inputHash!==inputHash)throw new AppError('IDEMPOTENCY_CONFLICT',409);const {inputHash:_,...safe}=previous;return safe;}
            await limit(tx,userId,'agent_submit',20);
            if(!s.tested||s.providerRevision===null||s.model===null)throw new AppError('PROVIDER_NOT_CONFIGURED',409);
            if(s.pending>=5)throw new AppError('QUEUE_LIMIT',429);
            const request=await tx.v3Request.create({data:{userId,sessionId:id,idempotencyKey:input.idempotencyKey,inputHash,question:input.question,imageData:input.imageData,mode:input.mode,knowledgeMode:s.knowledgeMode,knowledgeRevision:s.knowledgeRevision,providerRevision:s.providerRevision,model:s.model},select:requestSelect});
            await tx.v3Job.create({data:{userId,sessionId:id,kind:'agent',resourceId:request.id}});return request;
          }),202);
        }
        if(resourceId&&method==='GET'){
          return result(await tenant(userId,async tx=>{await session(tx,userId,id);const request=await tx.v3Request.findFirst({where:{id:resourceId,userId,sessionId:id},select:requestSelect});if(!request)throw new AppError('REQUEST_NOT_FOUND',404);return request;}));
        }
        if(resourceId&&action==='cancel'&&method==='POST'){
          await tenant(userId,async tx=>{
            await lockTenant(tx,userId);await session(tx,userId,id);
            const job=await tx.v3Job.updateMany({where:{userId,sessionId:id,kind:'agent',resourceId,state:{in:['queued','running']}},data:{state:'cancelled',leaseToken:null,leaseUntil:null}});
            if(!job.count)throw new AppError('REQUEST_NOT_CANCELLABLE',409);
            await tx.v3Request.updateMany({where:{id:resourceId,userId,sessionId:id},data:{status:'cancelled',stage:'cancelled',imageData:null}});
          });return result({});
        }
      }
    }
    if(root==='admin'){
      if(id==='overview'&&method==='GET')return result(await adminOverview(actor));
        if(id==='monitoring'&&method==='GET'&&!resource)return result(await adminMonitoring(actor,req));
      if(id==='users'&&method==='GET'&&!resource)return result(await adminUsers(actor,req));
      if(id==='events'&&method==='GET')return result(await adminEvents(actor,req));
      if(id==='users'&&resource&&!resourceId&&method==='PATCH')return result(await editAccount(actor,resource,await readJson(req,4096)));
      if(id==='users'&&resource&&!resourceId&&method==='DELETE')return result(await deleteAccount(actor,resource,await readJson(req,4096)));
      if(id==='users'&&resource&&resourceId==='password'&&method==='PATCH')return result(await resetAccountPassword(actor,resource,await readJson(req,4096)));
      if(id==='users'&&resource&&resourceId==='status'&&method==='PATCH')return result(await changeAccountStatus(actor,resource,await readJson(req,4096)));
    }
    throw new AppError('NOT_FOUND',404);
  }catch(error){return failure(error);}
}
