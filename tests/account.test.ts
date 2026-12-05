import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {account} from '../src/modules/v3/account';
import {handle} from '../src/modules/v3/api';
const url=process.env.MIGRATION_DATABASE_URL||'';
if(!((url.includes('127.0.0.1'))||(process.env.GENOVA_DISPOSABLE_DB==='1'&&new URL(url).hostname==='db'&&/^\/genova_v3_test_\d+$/.test(new URL(url).pathname))))throw Error('Disposable database only');
const owner=createPrismaClient(url,4),suffix=randomUUID();
const origin=process.env.GENOVA_WEB_ORIGIN||'http://localhost:8090';
const fixture={name:'Synthetic registration',email:'register-'+suffix+'@example.invalid',password:randomUUID()};
async function registration(action:Parameters<typeof account>[1],data:unknown,from=origin){
 return account(new Request(origin+'/api/auth/'+action,{method:'POST',headers:{origin:from,'Content-Type':'application/json'},body:JSON.stringify(data)}),action);
}
async function api(path:string,data?:unknown,token?:string){
 const headers:Record<string,string>={origin,'Content-Type':'application/json'};
 if(token)headers.Authorization='Bearer '+token;
 const r=await handle(new Request(origin+'/api/v3/'+path,{method:data===undefined?'GET':'POST',headers,body:data===undefined?undefined:JSON.stringify(data)}),path.split('/'));
 return {status:r.status,...await r.json()};
}
after(async()=>{await owner.user.deleteMany({where:{email:fixture.email}});await Promise.all([owner.$disconnect(),prisma.$disconnect()]);});
test('registration immediately activates a normal account without sending email',async()=>{
 assert.equal((await registration('register',{...fixture,role:'super_admin',email:fixture.email.toUpperCase()})).status,201);
 const row=await owner.user.findUniqueOrThrow({where:{email:fixture.email}});
 assert.equal(row.emailVerified,null);assert.equal(row.emailVerificationToken,null);assert.equal(row.resetPasswordToken,null);assert.equal(row.role,'customer');assert.equal(row.isActive,true);
 assert.equal((await registration('register',fixture)).status,409);
 assert.equal((await api('auth/login',{email:fixture.email,password:fixture.password,client:'extension'})).status,200);
});
test('email flows disabled; registration validates origin and password',async()=>{
 assert.equal((await registration('register',fixture,'https://untrusted.example')).status,403);
 assert.equal((await registration('register',{...fixture,password:'short'})).status,400);
 for(const action of ['forgot-password','reset-password','verify-email','resend-verification'] as const)assert.equal((await registration(action,{})).status,410);
});
test('own password change rejects missing or incorrect current password',async()=>{
 const auth=await api('auth/login',{email:fixture.email,password:fixture.password,client:'extension'});
 assert.equal(auth.status,200);
 assert.equal((await api('auth/change-password',{currentPassword:'incorrect',newPassword:randomUUID()},auth.data.accessToken)).status,400);
 assert.equal((await api('auth/change-password',{newPassword:randomUUID()},auth.data.accessToken)).status,400);
});

test('own password update on a disposable account revokes all prior sessions',async()=>{
 const login=()=>api('auth/login',{email:fixture.email,password:fixture.password,client:'extension'});
 const first=await login(),second=await login(),next=randomUUID();
 assert.equal(first.status,200);assert.equal(second.status,200);
 const changed=await api('auth/change-password',{currentPassword:fixture.password,newPassword:next},first.data.accessToken);
 assert.equal(changed.status,200);
 assert.equal((await api('me',undefined,first.data.accessToken)).status,401);
 assert.equal((await api('me',undefined,second.data.accessToken)).status,401);
 assert.equal((await api('auth/refresh',{client:'extension',refreshToken:second.data.refreshToken})).status,401);
 assert.equal((await login()).status,401);
 assert.equal((await api('auth/login',{email:fixture.email,password:next,client:'extension'})).status,200);
 fixture.password=next;
});
