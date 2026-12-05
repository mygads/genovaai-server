// Isolated synthetic PostgreSQL instance. Does not use staging or production credentials.
const {spawnSync,execFileSync}=require('child_process'),crypto=require('crypto'),fs=require('fs');
const name='genova-v3-audit-'+Date.now(),owner=crypto.randomBytes(24).toString('hex'),runtime=crypto.randomBytes(24).toString('hex'),worker=crypto.randomBytes(24).toString('hex');
const env={...process.env,POSTGRES_PASSWORD:owner,GENOVA_V3_ENABLED:'1',GENOVA_MOCK_PROVIDER:'1',GENOVA_SOAK_LOCAL:'1',NODE_ENV:'test',JWT_SECRET:crypto.randomBytes(48).toString('hex'),REFRESH_SECRET:crypto.randomBytes(48).toString('hex'),CUSTOMER_CREDENTIAL_ENCRYPTION_KEY:crypto.randomBytes(32).toString('base64'),GENOVA_WEB_ORIGIN:'http://localhost:8090'};
delete env.GENOVA_LIVE_TEST_KEY;
function docker(args,opt={}){return execFileSync('docker',args,{encoding:'utf8',env,stdio:['pipe','pipe','pipe'],...opt}).trim()}
function run(cmd,override={}){const r=spawnSync('cmd.exe',['/d','/s','/c',cmd],{env:{...env,...override},stdio:'inherit'});if(r.status!==0)throw Error('Command failed: '+cmd+' exit '+r.status);}
function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
async function main(){
 let created=false;
 try{
  docker(['run','-d','--name',name,'--label','genova.fixture=disposable','--cpus=0.55','--memory=1024m','--memory-swap=1024m','--pids-limit=150','-e','POSTGRES_DB=genova_v3','-e','POSTGRES_USER=genova_v3','-e','POSTGRES_PASSWORD','-p','127.0.0.1::5432','postgres:16-alpine','postgres','-c','shared_buffers=192MB','-c','max_connections=50','-c','work_mem=4MB']);
  created=true;console.log('Disposable database started: '+name);
  let ready=false;for(let i=0;i<60;i++){try{docker(['exec',name,'pg_isready','-h','127.0.0.1','-U','genova_v3','-d','genova_v3']);ready=true;break}catch{await sleep(1000)}}if(!ready)throw Error('DB not ready');
  const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1];if(!port)throw Error('Expected loopback database only');
  const url=(user,p)=>'postgresql://'+user+':'+p+'@127.0.0.1:'+port+'/genova_v3?connection_limit=4&pool_timeout=5';
  env.MIGRATION_DATABASE_URL=url('genova_v3',owner);env.DATABASE_URL=url('genova_v3_runtime',runtime);env.V3_WORKER_DATABASE_URL=url('genova_v3_worker',worker);
  function sql(input){docker(['exec','-i',name,'psql','-X','-v','ON_ERROR_STOP=1','-U','genova_v3','-d','genova_v3'],{input})}
  sql("CREATE ROLE genova_v3_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+runtime+"';CREATE ROLE genova_v3_worker LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+worker+"';");
  run('npm.cmd run prisma:migrate:deploy',{DATABASE_URL:env.MIGRATION_DATABASE_URL});
  sql('GRANT USAGE ON SCHEMA public TO genova_v3_runtime,genova_v3_worker;GRANT SELECT,INSERT,UPDATE,DELETE ON "User","UserSession","V3Provider","V3Session","V3Document","V3Section","V3Skill","V3Request","V3Job","V3RateLimit" TO genova_v3_runtime;GRANT SELECT,INSERT ON "V3AdminEvent" TO genova_v3_runtime;GRANT SELECT("id","isActive","role") ON "User" TO genova_v3_worker;GRANT SELECT,INSERT,UPDATE,DELETE ON "V3Provider","V3Session","V3Document","V3Section","V3Skill","V3Request","V3Job","V3RateLimit" TO genova_v3_worker;GRANT EXECUTE ON FUNCTION public.genova_queue_summary(), public.genova_execution_summary() TO genova_v3_runtime;GRANT EXECUTE ON FUNCTION public.genova_cleanup_operational() TO genova_v3_worker;');
  if(process.argv.includes('--admin-browser')){
   const port=8093,origin='http://127.0.0.1:'+port;
   const uiEnv={...env,NODE_ENV:'development',GENOVA_LOCAL_UI_FIXTURE:'1',GENOVA_WEB_ORIGIN:origin,GENOVA_UI_TEST_URL:origin};
   const probe=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(1500)}).then(()=>true).catch(()=>false);if(probe)throw Error('UI fixture port already in use');
   const {spawn}=require('child_process');const log=fs.openSync('.genova-v3/admin-route-dev.log','w');
   const fixtureConfig='tsconfig.admin-fixture.json';if(fs.existsSync(fixtureConfig))throw Error('Fixture tsconfig already exists');const config=JSON.parse(fs.readFileSync('tsconfig.json','utf8'));config.include=config.include.filter(x=>!x.startsWith('.next'));config.exclude=[...config.exclude,'.next','.next-admin-fixture'];fs.writeFileSync(fixtureConfig,JSON.stringify(config,null,2));
   const server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--port',String(port),'--hostname','127.0.0.1'],{env:uiEnv,stdio:['ignore',log,log],windowsHide:true});
   try{let ready=false;for(let i=0;i<80;i++){try{const r=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(2500)});const j=await r.json();if(r.ok&&j.version==='3.0.5'){ready=true;break}}catch{}if(server.exitCode!==null)throw Error('UI fixture web exited');await sleep(1000)}if(!ready)throw Error('UI fixture web did not start');run('npx.cmd tsx tests/admin-routing-browser.ts',uiEnv);run('npx.cmd tsx tests/admin-guide-browser.ts',uiEnv);}
   finally{if(server.pid&&server.exitCode===null)spawnSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore'});fs.closeSync(log);fs.rmSync(fixtureConfig,{force:true});}
  }
  run('npm.cmd run test:v3');
  run('npx.cmd tsx tests/retrieval-challenge.ts');
  // Keep soak independent of the actual user account and provider. Windows
  // test process is not CPU-capped; the database is. Report this distinction.
  run('npx.cmd tsx tests/soak-local.ts',{GENOVA_SOAK_SECONDS:process.env.GENOVA_SOAK_SECONDS||'300'});
  console.log('DISPOSABLE_REGRESSION_AND_SOAK_COMPLETE');
 }finally{
  if(created){try{console.log('Fixture container status: '+docker(['inspect',name,'--format','{{.State.Status}}/{{.State.OOMKilled}}/{{.RestartCount}}']));}catch{console.log('Fixture container unavailable');}
  try{docker(['rm','-f','-v',name]);console.log('Disposable database removed');}catch{console.log('Fixture cleanup requires review: '+name);}}
 }
}
main().catch(e=>{console.error('DISPOSABLE_FIXTURE_FAILED '+e.message.replace(/postgresql:\/\/[^\s]+/g,'[redacted]'));process.exitCode=1});
