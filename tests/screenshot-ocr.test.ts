import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createCanvas} from '@napi-rs/canvas';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {tenant} from '../src/modules/v3/core';
import {seal} from '../src/modules/v3/provider';
import {processOne} from '../src/modules/v3/worker';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'',workerUrl=process.env.V3_WORKER_DATABASE_URL||'';
if(!((ownerUrl.includes('127.0.0.1'))||(process.env.GENOVA_DISPOSABLE_DB==='1'&&new URL(ownerUrl).hostname==='db'&&/^\/genova_v3_test_\d+$/.test(new URL(ownerUrl).pathname)))||process.env.GENOVA_MOCK_PROVIDER!=='1')throw Error('Disposable mock database required');
const owner=createPrismaClient(ownerUrl,4),worker=createPrismaClient(workerUrl,4);
test('text-only screenshot OCR request completes and purges image bytes; invalid image fails safely',async()=>{
 const u=await owner.user.create({data:{email:'image-'+randomUUID()+'@example.invalid',password:'not-a-login-fixture',role:'customer',emailVerified:new Date()}});
 try{
 const session=await tenant(u.id,tx=>tx.v3Session.create({data:{userId:u.id,name:'Image practice'}}));
 await tenant(u.id,tx=>tx.v3Provider.create({data:{userId:u.id,baseUrl:'https://mock.genova.invalid/v1',apiKeyCipher:seal(u.id,'mock-test-key'),model:'mock-study-model',vision:false,testedAt:new Date()}}));
 const canvas=createCanvas(1000,550),ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1000,550);ctx.fillStyle='black';ctx.font='bold 50px Arial';ctx.fillText('DATA WAREHOUSE',50,100);ctx.font='38px Arial';ctx.fillText('Fact table stores measures.',50,240);
 for(const [valid,image] of [[true,canvas.toDataURL('image/png')],[false,'data:image/png;base64,YmFk']] as const){
 const request=await tenant(u.id,async tx=>{const req=await tx.v3Request.create({data:{userId:u.id,sessionId:session.id,idempotencyKey:randomUUID(),inputHash:randomUUID(),question:'Explain my practice material',mode:'auto',knowledgeMode:'knowledge_first',knowledgeRevision:session.knowledgeRevision,providerRevision:1,model:'mock-study-model',imageData:image}});await tx.v3Job.create({data:{userId:u.id,sessionId:session.id,kind:'agent',resourceId:req.id}});return req;});
 assert.equal(await processOne(worker,'agent'),true);
 const out=await tenant(u.id,tx=>tx.v3Request.findUniqueOrThrow({where:{id:request.id}}));
 assert.equal(out.imageData,null);
 if(valid){assert.equal(out.status,'completed',out.errorCode||'');assert.match(JSON.stringify(out.answer),/local OCR/);}
 else{assert.equal(out.status,'failed');assert.ok(['INVALID_IMAGE','OCR_FAILED','OCR_IMAGE_LIMIT'].includes(out.errorCode||''));}
 }
 }finally{await owner.user.delete({where:{id:u.id}});await Promise.all([owner.$disconnect(),worker.$disconnect(),prisma.$disconnect()]);}
});
