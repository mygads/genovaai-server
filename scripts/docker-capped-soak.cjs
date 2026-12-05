// 30-60 min capped Linux load fixture. Uses synthetic database roles and a mock
// provider. Runs application handlers + four logical workers in one Linux
// container; not an external HTTP or live-model benchmark.
const {execFileSync,spawnSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
if(process.env.GENOVA_DISPOSABLE_DOCKER_SOAK!=='1')throw Error('Explicit disposable Docker soak opt-in required');
const seconds=Number(process.env.GENOVA_SOAK_SECONDS||1800);
if(!Number.isInteger(seconds)||seconds<30||seconds>3600)throw Error('Duration must be 30-3600 seconds');
const image=process.env.GENOVA_SOAK_IMAGE||'genova-v3:soak-candidate';
if(!/^genova-v3:[a-z0-9._-]+$/.test(image))throw Error('Expected local Genova test image');
const id=Date.now(),name='genova-soak-'+id,network=name+'-net',dbname='genova_v3_test_'+id;
const [dbPassword,runtimePassword,workerPassword,jwt,refresh]=Array.from({length:5},()=>randomBytes(32).toString('hex'));
const url=(role,p)=>'postgresql://'+role+':'+p+'@db:5432/'+dbname+'?connection_limit=4&pool_timeout=5';
const env={...process.env,POSTGRES_PASSWORD:dbPassword,DATABASE_URL:url('genova_v3_runtime',runtimePassword),MIGRATION_DATABASE_URL:url('genova_v3',dbPassword),V3_WORKER_DATABASE_URL:url('genova_v3_worker',workerPassword),JWT_SECRET:jwt,REFRESH_SECRET:refresh,CUSTOMER_CREDENTIAL_ENCRYPTION_KEY:randomBytes(32).toString('base64'),GENOVA_V3_ENABLED:'1',GENOVA_MOCK_PROVIDER:'1',GENOVA_DISPOSABLE_DB:'1',GENOVA_SOAK_LOCAL:'1',GENOVA_SOAK_SECONDS:String(seconds),NODE_ENV:'test',NODE_OPTIONS:'--max-old-space-size=1500',UV_THREADPOOL_SIZE:'2',GENOVA_WEB_ORIGIN:'http://localhost:8090'};
const envNames=['DATABASE_URL','MIGRATION_DATABASE_URL','V3_WORKER_DATABASE_URL','JWT_SECRET','REFRESH_SECRET','CUSTOMER_CREDENTIAL_ENCRYPTION_KEY','GENOVA_V3_ENABLED','GENOVA_MOCK_PROVIDER','GENOVA_DISPOSABLE_DB','GENOVA_SOAK_LOCAL','GENOVA_SOAK_SECONDS','NODE_ENV','NODE_OPTIONS','UV_THREADPOOL_SIZE','GENOVA_WEB_ORIGIN'];
const docker=(args,opts={})=>execFileSync('docker',args,{encoding:'utf8',env,stdio:['pipe','pipe','pipe'],...opts}).trim();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 if(docker(['context','show'])!=='desktop-linux')throw Error('Use local Docker Desktop Linux context only');
 docker(['image','inspect',image,'--format','{{.Id}}']);
 const [cpus,ram]=docker(['info','--format','{{.NCPU}}/{{.MemTotal}}']).split('/').map(Number);
 if(cpus<3||ram<5*1024**3)throw Error('Docker Desktop needs at least 3 CPU and 5 GiB available to allocate');
 const out=path.resolve('test-results','docker-soak-'+id+'.json');fs.mkdirSync(path.dirname(out),{recursive:true});
 let net=false,db=false,runner=false,success=false;
 const common=['--network',network,'--cpus=2.45','--memory=4096m','--memory-swap=4096m','--pids-limit=240',...envNames.flatMap(k=>['-e',k])];
 try{
  docker(['network','create','--internal',network]);net=true;
  docker(['run','-d','--name',name+'-db','--network',network,'--network-alias','db','--cpus=0.55','--memory=1024m','--memory-swap=1024m','--pids-limit=150','-e','POSTGRES_USER=genova_v3','-e','POSTGRES_DB='+dbname,'-e','POSTGRES_PASSWORD','postgres:16-alpine','postgres','-c','shared_buffers=192MB','-c','max_connections=50','-c','work_mem=4MB']);db=true;
  let ready=false;for(let i=0;i<90;i++){try{docker(['exec',name+'-db','pg_isready','-h','127.0.0.1','-U','genova_v3','-d',dbname]);ready=true;break}catch{await delay(1000)}}if(!ready)throw Error('Database did not become ready');
  const sql=input=>docker(['exec','-i',name+'-db','psql','-X','-v','ON_ERROR_STOP=1','-U','genova_v3','-d',dbname],{input});
  sql("CREATE ROLE genova_v3_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+runtimePassword+"';CREATE ROLE genova_v3_worker LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+workerPassword+"';");
  const migration=spawnSync('docker',['run','--rm',...common,image,'sh','-c','DATABASE_URL="$MIGRATION_DATABASE_URL" npm run prisma:migrate:deploy'],{env,stdio:'inherit'});if(migration.status!==0)throw Error('Fixture migration failed');
  sql('GRANT USAGE ON SCHEMA public TO genova_v3_runtime,genova_v3_worker;GRANT SELECT,INSERT,UPDATE,DELETE ON "User","UserSession","V3Provider","V3Session","V3Document","V3Section","V3Skill","V3Request","V3Job","V3RateLimit" TO genova_v3_runtime;GRANT SELECT,INSERT ON "V3AdminEvent" TO genova_v3_runtime;GRANT SELECT("id","isActive","role") ON "User" TO genova_v3_worker;GRANT SELECT,INSERT,UPDATE,DELETE ON "V3Provider","V3Session","V3Document","V3Section","V3Skill","V3Request","V3Job","V3RateLimit" TO genova_v3_worker;GRANT EXECUTE ON FUNCTION public.genova_queue_summary(), public.genova_execution_summary() TO genova_v3_runtime;GRANT EXECUTE ON FUNCTION public.genova_cleanup_operational() TO genova_v3_worker;');
  docker(['run','-d','--name',name+'-runner',...common,image,'npx','--no-install','tsx','tests/soak-local.ts']);runner=true;
  console.log('Capped Linux soak started '+name+' seconds='+seconds+'; evidence='+out);
  let last='',start=Date.now(),state='running';
  const samples=[];
  while(state==='running'){
   await delay(5000);
   const log=docker(['logs','--tail','3',name+'-runner']);if(log!==last){console.log(log);last=log}
   state=docker(['inspect','--format','{{.State.Status}}',name+'-runner']);
   if(samples.length===0||Date.now()-samples.at(-1).t>=30000){
    const stats=docker(['stats','--no-stream','--format','{{json .}}',name+'-db',name+'-runner']).split('\n').filter(Boolean).map(s=>JSON.parse(s));
    samples.push({t:Date.now(),stats});fs.writeFileSync(out,JSON.stringify({status:state,durationSeconds:seconds,elapsedSeconds:Math.round((Date.now()-start)/1000),samples},null,2));
   }
   if(Date.now()-start>(seconds+180)*1000)throw Error('Fixture deadline exceeded');
  }
  const log=docker(['logs',name+'-runner']),exit=Number(docker(['inspect','--format','{{.State.ExitCode}}',name+'-runner']));
  const match=log.match(/^SOAK_RESULT (\{.*\})$/m),result=match?JSON.parse(match[1]):null;
  const states=[name+'-db',name+'-runner'].map(n=>({name:n,state:docker(['inspect','--format','{{.State.OOMKilled}}/{{.RestartCount}}',n])}));
  success=exit===0&&!!result&&result.seconds>=seconds&&result.submitted===result.completed&&result.failed===0&&states.every(s=>s.state==='false/0');
  const report={status:success?'passed':'failed',durationSeconds:seconds,result,exit,states,samples,scope:'Capped Linux in-process mock handlers/workers; not actual HTTPS or real provider'};
  fs.writeFileSync(out,JSON.stringify(report,null,2));console.log('CAPPED_SOAK_RESULT '+JSON.stringify({...report,samples:samples.length}));if(!success)throw Error('Soak acceptance criteria not met');
 }finally{
  if(runner)try{docker(['rm','-f','-v',name+'-runner'])}catch{}
  if(db)try{docker(['rm','-f','-v',name+'-db'])}catch{}
  if(net)try{docker(['network','rm',network])}catch{}
  console.log('Disposable soak cleanup completed for '+name);
 }
}
main().catch(e=>{console.error('CAPPED_SOAK_FAILED '+(e instanceof Error?e.message.replace(/postgresql:\/\/[^\s]+/g,'[redacted]'):'unknown'));process.exitCode=1});
