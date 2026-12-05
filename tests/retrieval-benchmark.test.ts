import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {tenant} from '../src/modules/v3/core';
import {compileSkill} from '../src/modules/v3/documents';
import {retrieve} from '../src/modules/v3/agent';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'',workerUrl=process.env.V3_WORKER_DATABASE_URL||'';
if(!((ownerUrl.includes('127.0.0.1'))||(process.env.GENOVA_DISPOSABLE_DB==='1'&&new URL(ownerUrl).hostname==='db'&&/^\/genova_v3_test_\d+$/.test(new URL(ownerUrl).pathname))))throw Error('Disposable database required');
const owner=createPrismaClient(ownerUrl,4),worker=createPrismaClient(workerUrl,4);
const fixture=[
 ['Fact table','Fact tables store numeric measures and foreign keys to dimensions. The grain defines the measurement event.'],
 ['Dimension table','A dimension contains descriptive attributes used to group and filter facts.'],
 ['Star schema','A star schema connects a central fact table directly to denormalized dimension tables.'],
 ['Snowflake schema','A snowflake schema normalizes dimension tables into multiple related tables.'],
 ['ETL extraction','Extraction retrieves records from operational data sources before transformation.'],
 ['OLAP drilldown','Drill down moves from aggregated yearly totals to monthly or daily details. Roll up aggregates detail.'],
 ['Net profit margin','Net profit margin equals net profit divided by revenue multiplied by 100 percent.'],
 ['Database isolation','Transaction isolation controls concurrent visibility. Serializable transactions prevent serialization anomalies.'],
 ['PostgreSQL row-level security','Row-level security restricts table rows using policies tied to a tenant identity.'],
 ['Jaringan komputer router','Router meneruskan paket antar jaringan berdasarkan alamat IP. Switch meneruskan frame pada jaringan lokal.'],
 ['Sensor ultrasonik','Sensor ultrasonik mengukur jarak menggunakan waktu pantulan gelombang suara.'],
 ['Pengendali ESP32','ESP32 membaca input sensor dan mengendalikan aktuator melalui GPIO.'],
 ['Indeks database','Indeks B-tree mempercepat pencarian rentang dan pengurutan; penulisan dapat menjadi lebih mahal.'],
 ['Cloudflare Tunnel','Cloudflare Tunnel creates outbound connections so an application can be exposed without inbound ports.'],
 ['Bcrypt password hashing','Bcrypt hashes passwords with a salt and cost factor; it is not reversible encryption.'],
 ['Dimensi waktu','Dimensi waktu berisi tanggal, bulan, kuartal dan tahun untuk agregasi historis.']
] as const;
const questions:Array<[string,number]>=[
 ['What does a fact table store?',0],['numeric measures foreign keys',0],['measurement event grain',0],
 ['descriptive attributes filter facts',1],['dimension contains grouping attributes',1],['central fact denormalized dimensions',2],['star schema',2],
 ['normalized dimension hierarchy snowflake',3],['snowflake schema',3],['retrieves operational records extraction',4],['ETL extraction data sources',4],
 ['yearly monthly details drilldown',5],['roll up aggregates detail',5],['net profit divided by revenue',6],['net profit margin formula',6],
 ['serializable transactions anomalies',7],['concurrent visibility isolation',7],['row-level security tenant policies',8],['PostgreSQL rows restricted tenant',8],
 ['router meneruskan paket antar jaringan',9],['alamat IP router',9],['gelombang suara pantulan jarak',10],['sensor ultrasonik',10],
 ['aktuator GPIO ESP32',11],['ESP32 sensor input',11],['indeks B-tree pencarian rentang',12],['indeks database pengurutan',12],
 ['outbound connections without inbound ports',13],['Cloudflare Tunnel',13],['bcrypt salt cost factor',14],['password hashing irreversible',14],['tanggal bulan kuartal tahun',15]
];
test('bilingual retrieval benchmark, source provenance and isolation',async()=>{
 const suffix=randomUUID(),email='retrieval-'+suffix+'@example.invalid';
 const u=await owner.user.create({data:{email,password:'not-a-login-fixture',role:'customer',emailVerified:new Date()}});
 try{
  const [s,other]=await tenant(u.id,async tx=>Promise.all([tx.v3Session.create({data:{userId:u.id,name:'Retrieval fixture'}}),tx.v3Session.create({data:{userId:u.id,name:'Isolated fixture'}})]));
  const ids:string[]=[];
  for(const [i,[title,text]] of fixture.entries()){
   const doc=await tenant(u.id,tx=>tx.v3Document.create({data:{userId:u.id,sessionId:s.id,name:'fixture-'+i+'.md',mime:'md',size:text.length,original:Buffer.from(text),sha256:'fixture-'+suffix+'-'+i,status:'ready'}}));
   const id=randomUUID();ids.push(id);const section={locator:'Text section 1',title,text,ordinal:1};
   await tenant(u.id,tx=>tx.v3Section.create({data:{id,userId:u.id,sessionId:s.id,documentId:doc.id,...section,skill:{create:compileSkill(section,doc.name,id)}}}));
  }
  let top1=0,top5=0,mrr=0;const start=Date.now(),misses:string[]=[];
  for(const [q,index] of questions){
   const rows=await retrieve(worker,u.id,s.id,q,5);
   const rank=rows.findIndex(r=>r.sourceId===ids[index])+1;
   if(rank===1)top1++;
   if(rank){top5++;mrr+=1/rank;}else misses.push(q);
   assert.ok(rows.every(r=>ids.includes(r.sourceId)));
  }
  assert.equal((await retrieve(worker,u.id,other.id,'fact table')).length,0);
  assert.equal((await retrieve(worker,u.id,s.id,'ZXQWJVN987654321')).length,0);
  const n=questions.length;
  console.log('Retrieval fixture: '+n+' questions; top1='+top1+'/'+n+'; recall@5='+top5+'/'+n+'; MRR@5='+(mrr/n).toFixed(3)+'; elapsed='+ (Date.now()-start)+'ms');
  assert.ok(top5/n>=0.95,'Misses: '+misses.join('; '));assert.ok(top1/n>=0.8);
 }finally{await owner.user.delete({where:{id:u.id}});await Promise.all([owner.$disconnect(),worker.$disconnect(),prisma.$disconnect()]);}
});
