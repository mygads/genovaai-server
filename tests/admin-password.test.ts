import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {hashPassword,comparePassword} from '../src/lib/auth-genovaai';
import {handle} from '../src/modules/v3/api';
const url=process.env.MIGRATION_DATABASE_URL||'';
if(!((url.includes('127.0.0.1'))||(process.env.GENOVA_DISPOSABLE_DB==='1'&&new URL(url).hostname==='db'&&/^\/genova_v3_test_\d+$/.test(new URL(url).pathname))))throw Error('Disposable database required');
test('synthetic accounts: password reset authorization, reauthentication and revocation',async()=>{
 const owner=createPrismaClient(url,4),suffix=randomUUID(),fixturePassword=randomUUID(),replacement=randomUUID();
 const origin=process.env.GENOVA_WEB_ORIGIN||'http://localhost:8090';
 async function api(path:string,method:string,data?:unknown,token?:string){
  const headers:Record<string,string>={origin,'Content-Type':'application/json'};if(token?.startsWith('web:')){headers.cookie='genova_access='+ token.slice(4);headers.origin=origin;}else if(token)headers.Authorization='Bearer '+token;
  const res=await handle(new Request(origin+'/api/v3/'+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)}),path.split('/'));
  const json=await res.json();const cookie=res.headers.getSetCookie().find(x=>x.startsWith('genova_access='));if(cookie&&json.data)json.data.accessToken='web:'+cookie.split(';')[0].slice('genova_access='.length);return {status:res.status,...json};
 }
 let superId='';
 try{
  const hashed=await hashPassword(fixturePassword);
  const fixtures=await Promise.all(['super_admin','admin','customer','super_admin'].map((role,i)=>owner.user.create({data:{email:'synthetic-reset-'+i+'-'+suffix+'@example.invalid',role,password:hashed}})));
  superId=fixtures[0].id;
  const tokens=await Promise.all(fixtures.map(u=>api('auth/login','POST',{email:u.email,password:fixturePassword,client:u.role==='customer'?'extension':'web'})));
  tokens.forEach(r=>assert.equal(r.status,200));
  const path='admin/users/'+fixtures[2].id+'/password',input={adminPassword:fixturePassword,newPassword:replacement};
  assert.equal((await api(path,'PATCH',input)).status,401);
  for(const i of [1,2])assert.equal((await api(path,'PATCH',input,tokens[i].data.accessToken)).status,403);
  assert.equal((await api(path,'PATCH',{...input,adminPassword:randomUUID()},tokens[0].data.accessToken)).status,400);
  assert.equal((await api('admin/users/'+fixtures[3].id+'/password','PATCH',input,tokens[0].data.accessToken)).status,403);
  assert.equal((await api(path,'PATCH',input,tokens[0].data.accessToken)).status,200);
  const target=await owner.user.findUniqueOrThrow({where:{id:fixtures[2].id}});
  assert.ok(await comparePassword(replacement,target.password));
  assert.equal(await owner.userSession.count({where:{userId:target.id,isActive:true}}),0);
  assert.equal((await api('me','GET',undefined,tokens[2].data.accessToken)).status,401);
  assert.equal((await api('auth/refresh','POST',{client:'extension',refreshToken:tokens[2].data.refreshToken})).status,401);
  const events=await api('admin/events','GET',undefined,tokens[0].data.accessToken);
  assert.ok(events.data.some((e:{targetId:string;action:string})=>e.targetId===target.id&&e.action==='password_reset'));
  assert.ok(!JSON.stringify(events).includes(replacement));
 }finally{if(superId)await owner.v3AdminEvent.deleteMany({where:{actorId:superId}});await owner.user.deleteMany({where:{email:{endsWith:suffix+'@example.invalid'}}});await Promise.all([owner.$disconnect(),prisma.$disconnect()]);}
});
