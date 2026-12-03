import 'dotenv/config';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '../src/generated/prisma';
import {prisma} from '../src/lib/prisma';
import {account} from '../src/modules/v3/account';
import {comparePassword} from '../src/lib/auth-genovaai';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'';
if(!((ownerUrl.includes('127.0.0.1'))||(process.env.GENOVA_DISPOSABLE_DB==='1'&&new URL(ownerUrl).hostname==='db'&&/^\/genova_v3_test_\d+$/.test(new URL(ownerUrl).pathname))))throw Error('Disposable database required');
const owner=new PrismaClient({datasourceUrl:ownerUrl}),id=randomUUID(),email='account-'+id+'@example.invalid';
let verifyToken='',resetToken='';
const mailer={configured:()=>true,sendVerificationEmail:async(_e:string,_n:string|null,t:string)=>{verifyToken=t;},sendPasswordResetEmail:async(_e:string,_n:string|null,t:string)=>{resetToken=t;}};
const origin=process.env.GENOVA_WEB_ORIGIN||'http://localhost:8090';
async function call(action:Parameters<typeof account>[1],body:unknown,m=mailer,from=origin){const r=await account(new Request(origin+'/api/auth/'+action,{method:'POST',headers:{origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)}),action,m);return r.status;}
after(async()=>{await owner.user.deleteMany({where:{email:{contains:id}}});await Promise.all([owner.$disconnect(),prisma.$disconnect()]);});
test('account verification hashes tokens; one-time recovery and session revocation',async()=>{
 const password='Temporary-Password-1234';
 assert.equal(await call('register',{name:'Test user',email:email.toUpperCase(),password}),202);
 const u=await owner.user.findUniqueOrThrow({where:{email}});
 assert.notEqual(u.emailVerificationToken,verifyToken);assert.ok(u.emailVerificationExpires);assert.equal(u.emailVerified,null);
 assert.equal(await call('verify-email',{token:verifyToken}),200);
 assert.equal(await call('verify-email',{token:verifyToken}),400);
 assert.equal(await call('forgot-password',{email}),200);
 const pending=await owner.user.findUniqueOrThrow({where:{email}});assert.notEqual(pending.resetPasswordToken,resetToken);
 await owner.userSession.create({data:{id:randomUUID(),userId:u.id,token:randomUUID(),expiresAt:new Date(Date.now()+100000)}});
 const nextPassword='New-Password-123456';
 const results=await Promise.all([call('reset-password',{token:resetToken,password:nextPassword}),call('reset-password',{token:resetToken,password:nextPassword})]);
 assert.deepEqual(results.sort(),[200,400]);const next=await owner.user.findUniqueOrThrow({where:{email}});
 assert.ok(await comparePassword(nextPassword,next.password));assert.equal(next.resetPasswordToken,null);
 assert.equal(await owner.userSession.count({where:{userId:u.id,isActive:true}}),0);
});
test('missing or failed email delivery never reports success or leaves a new account',async()=>{
 const e='failed-'+id+'@example.invalid',input={name:'Failure test',email:e,password:'Temporary-Password-1234'};
 assert.equal(await call('register',input,{...mailer,configured:()=>false}),503);
 assert.equal(await call('register',input,{...mailer,sendVerificationEmail:async()=>{throw Error('simulated failure');}}),503);
 assert.equal(await owner.user.count({where:{email:e}}),0);
 assert.equal(await call('forgot-password',{email:e},{...mailer,configured:()=>false}),503);
});
test('untrusted origin and invalid passwords rejected',async()=>{
 assert.equal(await call('register',{name:'Test',email,password:'Temporary-Password-1234'},mailer,'https://untrusted.example'),403);
 assert.equal(await call('register',{name:'Test',email,password:'short'}),400);
});
