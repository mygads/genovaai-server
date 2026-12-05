import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {tenant} from '../src/modules/v3/core';
import {processOne} from '../src/modules/v3/worker';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'',workerUrl=process.env.V3_WORKER_DATABASE_URL||'';
const u=new URL(ownerUrl);
if(!((u.hostname==='127.0.0.1'&&u.pathname==='/genova_v3')||(process.env.GENOVA_DISPOSABLE_DB==='1'&&u.hostname==='db'&&/^\/genova_v3_test_\d+$/.test(u.pathname)))||process.env.GENOVA_MOCK_PROVIDER!=='1')throw Error('Disposable mock database only');
test('legacy rehearsal imports isolated extracted documents once, preserves legacy originals and does not copy provider or billing data',async()=>{
 const owner=createPrismaClient(ownerUrl,4),worker=createPrismaClient(workerUrl,4),suffix=randomUUID();
 let userId='',otherId='';
 function run(apply=false){
  const p=spawnSync(process.execPath,['--import','tsx','scripts/legacy-rehearsal.ts',...(apply?['--apply']:[])],{encoding:'utf8',env:{...process.env,GENOVA_LEGACY_REHEARSAL:'1'},timeout:60000});
  assert.equal(p.status,0,'Rehearsal command did not succeed');return p.stdout;
 }
 try{
  const a=await owner.user.create({data:{email:'legacy-fixture-'+suffix+'@example.invalid',password:'not-a-login-fixture',role:'customer',credits:7,balance:'12.34'}});userId=a.id;
  const b=await owner.user.create({data:{email:'legacy-other-'+suffix+'@example.invalid',password:'not-a-login-fixture',role:'customer'}});otherId=b.id;
  const external='legacy-session-'+suffix;
  const f=await owner.knowledgeFile.create({data:{userId:a.id,sessionId:external,fileName:'old-source.pdf',fileType:'PDF',fileSize:100,filePath:'synthetic-not-accessed.pdf',extractedText:'Legacy source states that a fact table stores measures.',isActive:true}});
  const foreign=await owner.knowledgeFile.create({data:{userId:b.id,fileName:'other.pdf',fileType:'PDF',fileSize:100,filePath:'synthetic-not-accessed.pdf',extractedText:'Other tenant private fixture',isActive:true}});
  await owner.extensionSession.create({data:{userId:a.id,sessionId:external,sessionName:'Historical study',knowledgeFileIds:[f.id,foreign.id],knowledgeContext:'Legacy session notes: dimensional modeling.'}});
  const before=await owner.v3Session.count({where:{userId:a.id}});
  assert.match(run(),/"mode":"dry-run"/);assert.equal(await owner.v3Session.count({where:{userId:a.id}}),before);
  const first=run(true);assert.match(first,/"importedExtractCopies":2/);
  const second=run(true);assert.match(second,/"importedExtractCopies":0/);
  const rows=await owner.v3Session.findMany({where:{userId:a.id}});assert.equal(rows.length,1);
  for(let i=0;i<2;i++)assert.equal(await processOne(worker,'document'),true);
  const docs=await owner.v3Document.findMany({where:{userId:a.id,sessionId:rows[0].id}});
  assert.equal(docs.length,2);assert.ok(docs.every(d=>d.status==='ready'&&d.name.startsWith('Legacy extracted - ')));
  assert.equal(await tenant(b.id,tx=>tx.v3Document.count({where:{sessionId:rows[0].id}})),0);
  assert.equal(await owner.knowledgeFile.count({where:{userId:{in:[a.id,b.id]}}}),2);
  assert.equal(await owner.v3Provider.count({where:{userId:a.id}}),0);
  const after=await owner.user.findUniqueOrThrow({where:{id:a.id},select:{credits:true,balance:true}});assert.equal(after.credits,7);assert.equal(after.balance.toString(),'12.34');
 }finally{await owner.user.deleteMany({where:{id:{in:[userId,otherId].filter(Boolean)}}});await Promise.all([owner.$disconnect(),worker.$disconnect(),prisma.$disconnect()]);}
});
