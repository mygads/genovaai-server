import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {hashPassword} from '../src/lib/auth-genovaai';
import {handle} from '../src/modules/v3/api';
import {processOne} from '../src/modules/v3/worker';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'',workerUrl=process.env.V3_WORKER_DATABASE_URL||'';
if(!((ownerUrl.includes('127.0.0.1'))||(process.env.GENOVA_DISPOSABLE_DB==='1'&&new URL(ownerUrl).hostname==='db'&&/^\/genova_v3_test_\d+$/.test(new URL(ownerUrl).pathname)))||!workerUrl.includes('genova_v3_worker')||process.env.GENOVA_MOCK_PROVIDER!=='1')throw Error('Local isolated test only');
test('8 tenants, 32 queued requests, 4 workers, expired lease recovery and bounded attempts',async()=>{
 const owner=createPrismaClient(ownerUrl,4),workers=Array.from({length:4},()=>createPrismaClient(workerUrl,4)),suffix=randomUUID(),password='Local-Load-Only-321';
 async function api(route:string,method:string,body?:unknown,token?:string){const h:Record<string,string>={'Content-Type':'application/json'};if(token)h.Authorization='Bearer '+token;const res=await handle(new Request('http://localhost:8090/api/v3/'+route,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)}),route.split('/'));const json=await res.json();assert.ok(res.ok,route+' '+res.status+' '+json.error?.code);return json.data;}
 try{
 const hashed=await hashPassword(password),users=await Promise.all(Array.from({length:8},(_,i)=>owner.user.create({data:{email:'load'+i+'-'+suffix+'@example.invalid',name:'Load '+i,password:hashed,emailVerified:new Date(),role:'customer'}})));
 const actors=await Promise.all(users.map(async u=>{const auth=await api('auth/login','POST',{email:u.email,password,client:'extension'});const token=auth.accessToken;await api('provider','PUT',{baseUrl:'https://mock.genova.invalid/v1',apiKey:'mock-test-key',model:'mock-study-model'},token);const s=await api('sessions','POST',{name:'Concurrency test'},token);return {u,token,s};}));
 const inputs=await Promise.all(actors.map(async ({u,token,s})=>({u,s,requests:await Promise.all(Array.from({length:4},(_,i)=>api('sessions/'+s.id+'/requests','POST',{question:'Practice question '+i,idempotencyKey:randomUUID()},token)))})));
 const requestIds=inputs.flatMap(a=>a.requests.map((r:{id:string})=>r.id)),recover=requestIds[0];
 await owner.v3Job.updateMany({where:{resourceId:recover},data:{state:'running',leaseToken:'expired-test-lease',leaseUntil:new Date(Date.now()-1000),attempts:1}});
 const start=Date.now();
 for(let round=0;round<60;round++){await Promise.all(workers.map(w=>processOne(w,'agent')));if(await owner.v3Request.count({where:{id:{in:requestIds},status:'completed'}})===32)break;await new Promise(r=>setTimeout(r,30));}
 const results=await owner.v3Request.findMany({where:{id:{in:requestIds}}}),jobs=await owner.v3Job.findMany({where:{resourceId:{in:requestIds}}});assert.equal(results.length,32);assert.equal(jobs.length,32);
 assert.ok(results.every(r=>r.status==='completed'&&r.answer&&r.imageData===null));assert.ok(jobs.every(j=>j.state==='completed'&&j.leaseToken===null&&j.attempts===(j.resourceId===recover?2:1)));
 for(const a of inputs){assert.equal(results.filter(r=>r.userId===a.u.id&&r.sessionId===a.s.id).length,4);}
 console.log('Mock workload: 32/32 completed across 8 isolated tenants; 4 workers; expired lease recovered; '+(Date.now()-start)+' ms.');
 }finally{await owner.user.deleteMany({where:{email:{endsWith:suffix+'@example.invalid'}}});await Promise.all([owner.$disconnect(),prisma.$disconnect(),...workers.map(w=>w.$disconnect())]);}
});
