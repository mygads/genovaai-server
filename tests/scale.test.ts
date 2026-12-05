import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {generateAccessToken,hashPassword} from '../src/lib/auth-genovaai';
import {seal} from '../src/modules/v3/provider';
import {handle} from '../src/modules/v3/api';
import {processOne} from '../src/modules/v3/worker';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'',workerUrl=process.env.V3_WORKER_DATABASE_URL||'';
if(!((ownerUrl.includes('127.0.0.1'))||(process.env.GENOVA_DISPOSABLE_DB==='1'&&new URL(ownerUrl).hostname==='db'&&/^\/genova_v3_test_\d+$/.test(new URL(ownerUrl).pathname)))||process.env.GENOVA_MOCK_PROVIDER!=='1')throw Error('Disposable mock database required');
function percentile(values:number[],p:number){return [...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];}
test('10, 25 and 50 concurrent tenants, mock workload latency and tenant ownership',async()=>{
 const owner=createPrismaClient(ownerUrl,4),workers=Array.from({length:4},()=>createPrismaClient(workerUrl,4)),suffix=randomUUID();
 try{
 const password=await hashPassword('Synthetic-Load-Only-123456'),actors:Array<{userId:string;sid:string;token:string}>=[];
 for(let i=0;i<50;i++){
  const u=await owner.user.create({data:{email:'scale'+i+'-'+suffix+'@example.invalid',password,role:'customer',emailVerified:new Date()}});
  const [s,session]=await Promise.all([owner.v3Session.create({data:{userId:u.id,name:'Synthetic scale session'}}),owner.userSession.create({data:{id:randomUUID(),userId:u.id,token:randomUUID().replaceAll('-','').repeat(2),expiresAt:new Date(Date.now()+600000)}}),owner.v3Provider.create({data:{userId:u.id,baseUrl:'https://mock.genova.invalid/v1',apiKeyCipher:seal(u.id,'mock-test-key'),model:'mock-study-model',testedAt:new Date()}})]);
  actors.push({userId:u.id,sid:s.id,token:await generateAccessToken({userId:u.id,email:u.email,role:u.role,sessionId:session.id})});
 }
 for(const n of [10,25,50]){
  const latencies:number[]=[],start=performance.now();
  const ids=await Promise.all(actors.slice(0,n).map(async a=>{
   const before=performance.now(),route='sessions/'+a.sid+'/requests';
   const res=await handle(new Request('http://localhost:8090/api/v3/'+route,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+a.token},body:JSON.stringify({question:'Synthetic practice question',idempotencyKey:randomUUID()})}),route.split('/'));
   const j=await res.json();latencies.push(performance.now()-before);assert.equal(res.status,202,j.error?.code);return j.data.id as string;
  }));
  const queued=performance.now();
  for(let round=0;round<n*2;round++){
   await Promise.all(workers.map(w=>processOne(w,'agent')));
   if(await owner.v3Request.count({where:{id:{in:ids},status:'completed'}})===n)break;
   await new Promise(r=>setTimeout(r,20));
  }
  const rows=await owner.v3Request.findMany({where:{id:{in:ids}}});
  assert.equal(rows.length,n);
  assert.ok(rows.every(r=>r.status==='completed'&&r.llmAttempts===1&&r.imageData===null));
  assert.ok(rows.every(r=>actors.some(a=>a.userId===r.userId&&a.sid===r.sessionId)));
  console.log('Scale fixture: '+n+' tenants; '+rows.length+'/'+n+' completed; API p50='+percentile(latencies,.5).toFixed(1)+'ms p95='+percentile(latencies,.95).toFixed(1)+'ms; drain='+(performance.now()-queued).toFixed(0)+'ms total='+(performance.now()-start).toFixed(0)+'ms; mock provider, 4 workers');
 }
 }finally{await owner.user.deleteMany({where:{email:{endsWith:suffix+'@example.invalid'}}});await Promise.all([owner.$disconnect(),prisma.$disconnect(),...workers.map(w=>w.$disconnect())]);}
});
