import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {hashPassword} from '../src/lib/auth-genovaai';
import {handle} from '../src/modules/v3/api';
import {tenant,AppError} from '../src/modules/v3/core';
import {processOne} from '../src/modules/v3/worker';
import {MAX_MODEL_CALLS,consumeCall,retryAfter,retryDelay} from '../src/modules/v3/execution';
import {secureProviderFetch} from '../src/lib/secure-provider-http';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'',workerUrl=process.env.V3_WORKER_DATABASE_URL||'';
if(!((ownerUrl.includes('127.0.0.1'))||(process.env.GENOVA_DISPOSABLE_DB==='1'&&new URL(ownerUrl).hostname==='db'&&/^\/genova_v3_test_\d+$/.test(new URL(ownerUrl).pathname)))||process.env.GENOVA_MOCK_PROVIDER!=='1')throw Error('Disposable mock database required');
const owner=createPrismaClient(ownerUrl,4),worker=createPrismaClient(workerUrl,4);
const suffix=randomUUID(),password='Local-UAT-Only-12345';
let adminId:string,superId:string,aId:string,bId:string,a:string,b:string,admin:string,superAdmin:string,sid:string;
const provider={baseUrl:'https://mock.genova.invalid/v1',apiKey:'mock-test-key',model:'mock-study-model',vision:false};
async function call(path:string,method='GET',body?:unknown,token?:string){
 const headers:Record<string,string>={'Content-Type':'application/json',origin:'http://localhost:8090'};if(token?.startsWith('web:')){headers.cookie='genova_access='+ token.slice(4);headers.origin=new URL('http://localhost:8090').origin;}else if(token)headers.Authorization='Bearer '+token;
 const res=await handle(new Request('http://localhost:8090/api/v3/'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),path.split('?')[0].split('/'));
 const json=await res.json();const cookie=res.headers.getSetCookie().find(x=>x.startsWith('genova_access='));if(cookie&&json.data)json.data.accessToken='web:'+cookie.split(';')[0].slice('genova_access='.length);return {status:res.status,data:json.data,code:json.error?.code};
}
function status(r:Awaited<ReturnType<typeof call>>,expected:number){assert.equal(r.status,expected,r.code);}
before(async()=>{
 const hash=await hashPassword(password),users=await Promise.all(['super_admin','admin','customer','customer'].map((role,i)=>owner.user.create({data:{email:'ops'+i+'-'+suffix+'@example.invalid',name:'Ops '+i,password:hash,emailVerified:new Date(),role}})));
 [superId,adminId,aId,bId]=users.map(u=>u.id);
 const auth=await Promise.all(users.map(u=>call('auth/login','POST',{email:u.email,password,client:u.role==='customer'?'extension':'web'})));auth.forEach(r=>status(r,200));[superAdmin,admin,a,b]=auth.map(r=>r.data.accessToken);
 const s=await call('sessions','POST',{name:'Archive fixture'},a);status(s,201);sid=s.data.id;
});
after(async()=>{await owner.v3AdminEvent.deleteMany({where:{actorId:superId}});await owner.user.deleteMany({where:{email:{endsWith:suffix+'@example.invalid'}}});await Promise.all([owner.$disconnect(),worker.$disconnect(),prisma.$disconnect()]);});
test('archive, restore, quota and destructive confirmation preserve isolation',async()=>{
 status(await call('sessions/'+sid+'/purge','DELETE',{confirmName:'Archive fixture'},a),404);
 await tenant(aId,tx=>tx.v3Document.create({data:{userId:aId,sessionId:sid,name:'fixture.txt',mime:'txt',size:7,sha256:'archive-fixture',original:Buffer.from('fixture')}}));
 assert.equal((await call('usage','GET',undefined,a)).data.bytes,7);
 status(await call('sessions/'+sid,'DELETE',undefined,a),200);
 assert.equal((await call('sessions/archived','GET',undefined,a)).data[0].id,sid);
 assert.equal((await call('sessions/archived','GET',undefined,b)).data.length,0);
 status(await call('sessions/'+sid+'/restore','POST',{},b),404);
 status(await call('sessions/'+sid+'/purge','DELETE',{confirmName:'Archive fixture'},b),404);
 status(await call('sessions/'+sid+'/purge','DELETE',{confirmName:'wrong'},a),400);
 status(await call('sessions/'+sid+'/restore','POST',{},a),200);
 assert.equal((await call('sessions/'+sid+'/documents','GET',undefined,a)).data[0].status,'failed');
 status(await call('sessions/'+sid,'DELETE',undefined,a),200);
 status(await call('sessions/'+sid+'/purge','DELETE',{confirmName:'Archive fixture'},a),200);
 assert.equal((await call('usage','GET',undefined,a)).data.bytes,0);
 assert.equal(await owner.v3Session.count({where:{id:sid}}),0);
 status(await call('sessions/archived?limit=1000','GET',undefined,a),400);
 sid=(await call('sessions','POST',{name:'Request fixture'},a)).data.id;
});
test('saved-key discovery and tested model update never returns secret',async()=>{
 const first=await call('provider','PUT',provider,a);status(first,200);
 status(await call('provider/models-saved','POST',{},a),200);
 status(await call('provider/test-model','POST',{model:provider.model,vision:true},a),200);
 const next=await call('provider/model','PUT',{model:provider.model,vision:false},a);status(next,200);
 assert.equal(next.data.revision,first.data.revision+1);assert.equal(next.data.apiKeyCipher,undefined);
 status(await call('provider/models-saved','POST',{},b),409);
});
test('execution budget persists after retry and expiry; abort prevents network work',async()=>{
 const expired=await call('sessions/'+sid+'/requests','POST',{question:'Expired job',idempotencyKey:randomUUID()},a);status(expired,202);
 await owner.v3Request.update({where:{id:expired.data.id},data:{deadlineAt:new Date(Date.now()-1000)}});
 assert.equal(await processOne(worker,'agent'),true);
 const stopped=await owner.v3Request.findUniqueOrThrow({where:{id:expired.data.id}});assert.equal(stopped.errorCode,'REQUEST_DEADLINE_EXCEEDED');assert.equal(stopped.llmAttempts,0);
 const exhausted=await call('sessions/'+sid+'/requests','POST',{question:'Budget exhausted',idempotencyKey:randomUUID()},a);status(exhausted,202);
 await owner.v3Request.update({where:{id:exhausted.data.id},data:{llmAttempts:MAX_MODEL_CALLS}});
 await processOne(worker,'agent');
 assert.equal((await owner.v3Request.findUniqueOrThrow({where:{id:exhausted.data.id}})).errorCode,'MODEL_BUDGET_EXHAUSTED');
 const ok=await call('sessions/'+sid+'/requests','POST',{question:'Practice question',idempotencyKey:randomUUID()},a);status(ok,202);
 await processOne(worker,'agent');const done=await owner.v3Request.findUniqueOrThrow({where:{id:ok.data.id}});assert.equal(done.status,'completed');assert.equal(done.llmAttempts,1);assert.ok(done.deadlineAt);
 const abort=new AbortController();abort.abort(new AppError('REQUEST_CANCELLED',409));await assert.rejects(()=>consumeCall(worker,aId,sid,ok.data.id,abort.signal),/REQUEST_CANCELLED/);
 await assert.rejects(()=>secureProviderFetch('https://example.com',{signal:abort.signal}),/REQUEST_CANCELLED/);
 assert.equal(retryAfter('7'),7000);assert.equal(retryAfter('999'),999000);assert.equal(retryDelay(1,10000),10000);
});
test('cancelling a running request aborts its mock provider transport before delay finishes',async()=>{
 const q=await call('sessions/'+sid+'/requests','POST',{question:'Slow synthetic model',idempotencyKey:randomUUID()},a);status(q,202);
 process.env.GENOVA_MOCK_DELAY_MS='5000';
 const start=performance.now();
 const work=processOne(worker,'agent');
 try{
  let running=false;
  for(let i=0;i<80;i++){const row=await owner.v3Request.findUniqueOrThrow({where:{id:q.data.id}});if(row.llmAttempts===1&&row.status==='running'){running=true;break;}await new Promise(r=>setTimeout(r,40));}
  assert.ok(running,'Worker entered transport');status(await call('sessions/'+sid+'/requests/'+q.data.id+'/cancel','POST',{},a),200);
  await work;const row=await owner.v3Request.findUniqueOrThrow({where:{id:q.data.id}});
  assert.equal(row.status,'cancelled');assert.equal(row.answer,null);assert.equal(row.imageData,null);assert.ok(performance.now()-start<4800,'Transport was not aborted promptly');
 }finally{delete process.env.GENOVA_MOCK_DELAY_MS;await work;}
});
test('admin monitoring exposes only scoped usage metadata and denies ordinary users',async()=>{
 status(await call('admin/monitoring','GET',undefined,a),403);
 status(await call('admin/monitoring','GET',undefined,admin),403);
 await assert.rejects(()=>tenant(aId,tx=>tx.$queryRaw`SELECT public.genova_admin_monitor('', 'all', 1, 0)`));
 status(await call('admin/monitoring?limit=0','GET',undefined,superAdmin),400);
 status(await call('admin/monitoring?userId='+superId,'GET',undefined,superAdmin),404);
 await tenant(aId,tx=>tx.v3Document.create({data:{userId:aId,sessionId:sid,name:'PRIVATE_FILE_LABEL',mime:'txt',size:7,sha256:'admin-metadata-fixture',original:Buffer.from('fixture'),status:'ready'}}));
 const stats=await call('admin/monitoring?userId='+aId,'GET',undefined,superAdmin);status(stats,200);assert.equal(stats.data.summary.bytes,7);assert.equal(stats.data.summary.documents,1);assert.equal(stats.data.summary.openSessions,1);assert.equal(stats.data.total,1);assert.equal(stats.data.sessions[0].id,sid);assert.ok(stats.data.summary.modelCalls>=1);assert.ok(stats.data.summary.reportedTokens>=0);assert.equal(stats.data.sessions[0].userId,aId);
 const text=JSON.stringify(stats.data);for(const secret of ['PRIVATE_FILE_LABEL','Practice question','Request fixture','apiKeyCipher','original','question','answer'])assert.ok(!text.includes(secret),secret);
 const other=await call('admin/monitoring?userId='+bId,'GET',undefined,superAdmin);status(other,200);assert.equal(other.data.summary.bytes,0);assert.equal(other.data.total,0);
 const archived=await call('admin/monitoring?userId='+aId+'&state=archived','GET',undefined,superAdmin);status(archived,200);assert.equal(archived.data.total,0);assert.equal(archived.data.summary.openSessions,1);
 const list=await call('admin/users?role=customer&sort=storage&q='+encodeURIComponent(suffix),'GET',undefined,superAdmin);status(list,200);assert.equal(list.data.users[0].id,aId);assert.equal(list.data.users[0].bytes,7);assert.equal(list.data.users[0].documents,1);
});
test('admin metadata is protected; disabling user revokes sessions and pending jobs',async()=>{
 status(await call('admin/users','GET',undefined,a),403);
 status(await call('admin/users','GET',undefined,admin),403);
 const rows=await call('admin/users?q='+encodeURIComponent(suffix),'GET',undefined,superAdmin);status(rows,200);assert.equal(rows.data.total,4);assert.ok(rows.data.users.every((u:Record<string,unknown>)=>typeof u.sessions==='number'&&typeof u.requests30d==='number'&&u.lastLoginAt));const customers=await call('admin/users?role=customer&sort=requests&q='+encodeURIComponent(suffix),'GET',undefined,superAdmin);status(customers,200);assert.equal(customers.data.total,2);assert.ok(customers.data.users.every((u:{role:string})=>u.role==='customer'));assert.ok(rows.data.users.every((u:Record<string,unknown>)=>!('password'in u)&&!('apiKeyCipher'in u)));
 status(await call('admin/overview','GET',undefined,admin),200);
 await assert.rejects(()=>tenant(aId,tx=>tx.$queryRaw`SELECT * FROM public.genova_queue_summary()`));
 status(await call('admin/users/'+superId+'/status','PATCH',{active:false},superAdmin),403);
 status(await call('admin/users/'+adminId+'/status','PATCH',{active:false},superAdmin),403);
 const pending=await call('sessions/'+sid+'/requests','POST',{question:'Pending',idempotencyKey:randomUUID()},a);status(pending,202);
 status(await call('admin/users/'+aId+'/status','PATCH',{active:false},superAdmin),200);
 status(await call('sessions','GET',undefined,a),401);
 assert.equal((await owner.v3Request.findUniqueOrThrow({where:{id:pending.data.id}})).status,'cancelled');
 assert.equal(await owner.userSession.count({where:{userId:aId,isActive:true}}),0);
 status(await call('admin/users/'+aId+'/status','PATCH',{active:true},superAdmin),200);
 status(await call('sessions','GET',undefined,a),401);
 const events=await call('admin/events','GET',undefined,superAdmin);status(events,200);assert.ok(events.data.filter((e:{targetId:string})=>e.targetId===aId).length===2);
 status(await call('admin/events','GET',undefined,b),403);
});
