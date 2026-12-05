import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import {PrismaClient} from '../src/generated/prisma/client';
import {planLegacy} from '../src/modules/v3/legacy-plan';
import {boundedDatabaseUrl} from '../src/lib/db-pool';
const value=process.env.MIGRATION_DATABASE_URL||'';
const url=new URL(value);
const disposable=process.env.GENOVA_DISPOSABLE_DB==='1'&&url.hostname==='db'&&/^\/genova_v3_test_\d+$/.test(url.pathname);
const local=process.env.GENOVA_LEGACY_REHEARSAL==='1'&&url.hostname==='127.0.0.1'&&url.pathname==='/genova_v3';
if(!disposable&&!local)throw Error('Restore into an explicitly designated disposable rehearsal database first');
const client=createPrismaClient(value,2);
const apply=process.argv.includes('--apply');
async function main(){
 const [sessions,files]=await Promise.all([client.extensionSession.findMany({select:{id:true,userId:true,sessionId:true,sessionName:true,knowledgeFileIds:true,knowledgeContext:true}}),client.knowledgeFile.findMany({select:{id:true,userId:true,sessionId:true,fileName:true,extractedText:true,isActive:true}})]);
 const plan=planLegacy(sessions,files);
 console.log(JSON.stringify({mode:apply?'apply-disposable':'dry-run',sessions:plan.sessions.length,extractCopies:plan.preservedExtractCopies,issues:plan.issues}));
 if(!apply)return;
 let imported=0,skipped=0;
 for(const s of plan.sessions){
  const result=await client.$transaction(async tx=>{
   const existing=await tx.v3Session.findUnique({where:{id:s.id}});
   if(existing&&existing.userId!==s.userId)throw Error('Legacy session mapping conflict');
   if(!existing)await tx.v3Session.create({data:{id:s.id,userId:s.userId,name:s.name}});
   let added=0,duplicates=0;
   for(const d of s.documents){
    if(await tx.v3Document.findUnique({where:{userId_sessionId_sha256:{userId:s.userId,sessionId:s.id,sha256:d.sha256}},select:{id:true}})){duplicates++;continue}
    const data=Buffer.from(d.text,'utf8');
    const quota=await tx.v3Document.aggregate({where:{userId:s.userId},_sum:{size:true},_count:{id:true}});
    if(quota._count.id>=100||(quota._sum.size||0)+data.length>100*1024*1024)throw Error('Legacy import exceeds quota; reconcile before migration');
    const doc=await tx.v3Document.create({data:{userId:s.userId,sessionId:s.id,name:d.name,mime:'txt',size:data.length,sha256:d.sha256,original:data,status:'queued'}});
    await tx.v3Job.create({data:{userId:s.userId,sessionId:s.id,kind:'document',resourceId:doc.id}});added++;
   }
   return {added,duplicates};
  },{timeout:30000,maxWait:5000});
  imported+=result.added;skipped+=result.duplicates;
 }
 console.log(JSON.stringify({importedExtractCopies:imported,alreadyPresent:skipped,legacyRowsRetained:true,providerKeysImported:false,financialRecordsModified:false}));
}
main().catch(e=>{console.error('LEGACY_REHEARSAL_FAILED '+(e instanceof Error?e.name:'unknown'));process.exitCode=1}).finally(()=>client.$disconnect());
