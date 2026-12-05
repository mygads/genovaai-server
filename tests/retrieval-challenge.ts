import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '../src/generated/prisma/client';
import {prisma} from '../src/lib/prisma';
import {tenant} from '../src/modules/v3/core';
import {retrieve} from '../src/modules/v3/agent';
import {compileSkill} from '../src/modules/v3/documents';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'',workerUrl=process.env.V3_WORKER_DATABASE_URL||'';
if(!((ownerUrl.includes('127.0.0.1'))||(process.env.GENOVA_DISPOSABLE_DB==='1'&&new URL(ownerUrl).hostname==='db'&&/^\/genova_v3_test_\d+$/.test(new URL(ownerUrl).pathname))))throw Error('Disposable database only');
const fixture=[
 {title:'Idempotency',text:'Repeated execution of an operation with the same idempotency key has the same effect as one execution. A payment request must not charge twice.',q:['prevent duplicate payment from repeated request','bagaimana supaya penagihan ulang tidak menggandakan transaksi']},
 {title:'Database deadlock',text:'Two transactions hold locks that the other transaction needs. PostgreSQL detects the cycle and aborts one transaction.',q:['transactions wait for each other in a lock cycle','dua proses saling menunggu kunci yang dipegang proses lain']},
 {title:'Optimistic locking',text:'A version column detects concurrent modifications. Update only if the stored version matches the version read earlier.',q:['version column compare before update','cegah perubahan bersamaan tanpa mengunci baris sejak awal']},
 {title:'Circuit breaker',text:'After repeated upstream failures, temporarily stop sending requests and allow a limited probe after a cooldown.',q:['upstream failure cooldown probe','layanan tujuan terus gagal hentikan sementara pemanggilan']},
 {title:'Normalisasi database',text:'Normalisasi memisahkan data menjadi tabel untuk mengurangi redundansi dan anomali penyisipan, perubahan, penghapusan.',q:['mengurangi redundansi anomali perubahan','decompose relations to avoid redundant values and update anomalies']},
 {title:'Regresi linear',text:'Regresi linear memperkirakan nilai numerik berdasarkan hubungan linear antara variabel bebas dan variabel terikat.',q:['memperkirakan nilai numerik hubungan variabel','fit a straight line to predict continuous dependent values']},
 {title:'Precision and recall',text:'Precision is relevant retrieved items divided by all retrieved items. Recall is relevant retrieved items divided by all relevant items.',q:['relevant retrieved divided by all relevant items','berapa bagian dari semua dokumen relevan yang berhasil ditemukan']},
 {title:'Exponential backoff',text:'Retry delay increases exponentially after transient failures; jitter spreads retries to avoid synchronized traffic spikes.',q:['retry delay grows and jitter spreads traffic','beri jeda yang makin lama setelah kegagalan sementara']},
 {title:'Dimensi perlahan berubah tipe 2',text:'Perubahan atribut dimensi disimpan sebagai baris baru dengan surrogate key dan periode berlaku, sehingga riwayat nilai lama tetap tersedia.',q:['surrogate key periode berlaku riwayat dimensi','preserve historical attribute changes by inserting new records with validity dates']},
 {title:'Row-level security',text:'Policies restrict which database rows a role can read or write according to the current tenant identity.',q:['tenant identity restrict rows using policies','pengguna hanya boleh membaca catatan milik akunnya sendiri']},
 {title:'Entropy decision tree',text:'Entropy measures impurity in a dataset; information gain is the reduction in entropy from splitting a node.',q:['information gain reduction of impurity','pilih pemisahan pohon yang paling banyak mengurangi ketidakmurnian']},
 {title:'Write-ahead logging',text:'A database writes changes to the transaction log before modifying data pages to enable crash recovery.',q:['transaction log before data pages crash recovery','simpan catatan perubahan sebelum halaman data supaya pulih setelah mati mendadak']}
];
async function main(){
 const owner=createPrismaClient(ownerUrl,4),worker=createPrismaClient(workerUrl,4),id=randomUUID();
 const u=await owner.user.create({data:{email:'challenge-'+id+'@example.invalid',password:'not-a-login-fixture',role:'customer'}});
 try{
 const s=await tenant(u.id,tx=>tx.v3Session.create({data:{userId:u.id,name:'Retrieval challenge'}})),ids:string[]=[];
 for(const [i,f] of fixture.entries()){
  const d=await tenant(u.id,tx=>tx.v3Document.create({data:{userId:u.id,sessionId:s.id,name:'challenge-'+i+'.md',mime:'md',size:f.text.length,sha256:id+'-'+i,original:Buffer.from(f.text),status:'ready'}}));
  const section={title:f.title,text:f.text,locator:'Text section 1',ordinal:1},sourceId=randomUUID();ids.push(sourceId);
  await tenant(u.id,tx=>tx.v3Section.create({data:{id:sourceId,userId:u.id,sessionId:s.id,documentId:d.id,...section,skill:{create:compileSkill(section,d.name,sourceId)}}}));
 }
 for(const group of [0,1]){
 let top1=0,top5=0,mrr=0;const misses:string[]=[];
 for(let i=0;i<fixture.length;i++){const hits=await retrieve(worker,u.id,s.id,fixture[i].q[group],5),rank=hits.findIndex(h=>h.sourceId===ids[i])+1;if(rank===1)top1++;if(rank){top5++;mrr+=1/rank}else misses.push(fixture[i].title);if(!hits.every(h=>ids.includes(h.sourceId)))throw Error('Tenant leak');}
 console.log(JSON.stringify({group:group?'cross-language paraphrase':'lexical paraphrase',questions:fixture.length,top1,recallAt5:top5,mrr:mrr/fixture.length,misses}));
 }
 }finally{await owner.user.delete({where:{id:u.id}});await Promise.all([owner.$disconnect(),worker.$disconnect(),prisma.$disconnect()]);}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Challenge failed');process.exitCode=1;});
