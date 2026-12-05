import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {boundedDatabaseUrl} from '../src/lib/db-pool';
import {generateAccessToken} from '../src/lib/auth-genovaai';
import {seal} from '../src/modules/v3/provider';
import {handle} from '../src/modules/v3/api';
import {processOne} from '../src/modules/v3/worker';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'',workerUrl=process.env.V3_WORKER_DATABASE_URL||'';
const checkUrl=(url:string)=>{const u=new URL(url);return (['127.0.0.1','host.docker.internal'].includes(u.hostname)&&u.pathname==='/genova_v3')||(process.env.GENOVA_DISPOSABLE_DB==='1'&&u.hostname==='db'&&/^\/genova_v3_test_\d+$/.test(u.pathname))};
if(process.env.GENOVA_SOAK_LOCAL!=='1'||process.env.GENOVA_MOCK_PROVIDER!=='1'||!checkUrl(ownerUrl)||!checkUrl(workerUrl))throw Error('Explicit local disposable mock fixture required');
const seconds=Math.max(30,Math.min(3600,Number(process.env.GENOVA_SOAK_SECONDS)||300)),owner=createPrismaClient(ownerUrl,2),worker=createPrismaClient(workerUrl,4),suffix=randomUUID(),actors:{userId:string;sid:string;token:string;email:string;role:string;authSessionId:string}[]=[],ids:string[]=[];
const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const pct=(v:number[],p:number)=>v.length?Number([...v].sort((a,b)=>a-b)[Math.ceil(v.length*p)-1].toFixed(1)):null;
async function main(){
 let submitted=0,completed=0,failed=0,round=0,peakRSS=0;const timings:number[]=[],drains:number[]=[],started=performance.now();
 try{
  for(let i=0;i<50;i++){
   const u=await owner.user.create({data:{email:'soak-'+i+'-'+suffix+'@example.invalid',password:'not-a-login-fixture',role:'customer'}});
   ids.push(u.id);
   const [s,session]=await Promise.all([owner.v3Session.create({data:{userId:u.id,name:'Synthetic soak session'}}),owner.userSession.create({data:{id:randomUUID(),userId:u.id,token:randomUUID(),expiresAt:new Date(Date.now()+7200000)}}),owner.v3Provider.create({data:{userId:u.id,baseUrl:'https://mock.genova.invalid/v1',apiKeyCipher:seal(u.id,'mock-test-key'),model:'mock-study-model',testedAt:new Date()}})]);
   actors.push({userId:u.id,sid:s.id,email:u.email,role:u.role,authSessionId:session.id,token:await generateAccessToken({userId:u.id,email:u.email,role:u.role,sessionId:session.id})});
  }
  const deadline=Date.now()+seconds*1000;let renewed=Date.now();
  while(Date.now()<deadline){
   if(Date.now()-renewed>600000){for(const a of actors)a.token=await generateAccessToken({userId:a.userId,email:a.email,role:a.role,sessionId:a.authSessionId});renewed=Date.now();}
   const n=[10,25,50][round%3],batchStart=performance.now();
   const selected=actors.slice(0,n),batch=await Promise.all(selected.map(async a=>{
    const before=performance.now(),route='sessions/'+a.sid+'/requests';
    const res=await handle(new Request('http://localhost:8090/api/v3/'+route,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+a.token},body:JSON.stringify({question:'Synthetic practice question',idempotencyKey:randomUUID()})}),route.split('/'));
    timings.push(performance.now()-before);const j=await res.json();if(res.status!==202)throw Error('Unexpected submit '+res.status+' '+j.error?.code);return j.data.id as string;
   }));submitted+=batch.length;
   let terminal=0;
   for(let attempt=0;attempt<n*4;attempt++){
    await Promise.all(Array.from({length:4},()=>processOne(worker,'agent')));
    terminal=await owner.v3Request.count({where:{id:{in:batch},status:{in:['completed','failed','cancelled']}}});
    if(terminal===n)break;await wait(25);
   }
   const rows=await owner.v3Request.findMany({where:{id:{in:batch}},select:{id:true,userId:true,sessionId:true,status:true,llmAttempts:true,imageData:true}});
   if(rows.length!==n||rows.some(r=>!selected.some(a=>a.userId===r.userId&&a.sid===r.sessionId)))throw Error('Tenant or cardinality mismatch');
   completed+=rows.filter(r=>r.status==='completed'&&r.llmAttempts===1&&r.imageData===null).length;failed+=rows.filter(r=>r.status!=='completed'||r.llmAttempts!==1||r.imageData!==null).length;
   if(terminal!==n||failed)throw Error('Unexpected terminal result');
   drains.push(performance.now()-batchStart);peakRSS=Math.max(peakRSS,process.memoryUsage().rss/1048576);round++;
   console.log(JSON.stringify({round,concurrency:n,submitted,completed,failed,p95Ms:pct(timings,.95),rssMiB:Math.round(peakRSS)}));
   // One batch per 8 seconds prevents hitting the intended per-account submission rate.
   await wait(Math.max(0,Math.min(deadline-Date.now(),8000-(performance.now()-batchStart))));
  }
  console.log('SOAK_RESULT '+JSON.stringify({seconds:Math.round((performance.now()-started)/1000),rounds:round,submitted,completed,failed,p50Ms:pct(timings,.5),p95Ms:pct(timings,.95),p99Ms:pct(timings,.99),batchP95Ms:pct(drains,.95),peakRssMiB:Math.round(peakRSS),model:'mock',workers:4,concurrency:[10,25,50]}));
 }finally{if(ids.length)await owner.user.deleteMany({where:{id:{in:ids},email:{endsWith:suffix+'@example.invalid'}}});await Promise.all([owner.$disconnect(),prisma.$disconnect(),worker.$disconnect()]);}
}
main().catch(e=>{console.error('SOAK_FAILED '+(e instanceof Error?e.name:'unknown')+' '+(e&&typeof e==='object'&&'code' in e?e.code:''));process.exitCode=1});
