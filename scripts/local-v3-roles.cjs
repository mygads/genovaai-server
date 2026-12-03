// Local test container only. Never use against production.
const {execFileSync}=require('child_process');
const fs=require('fs'),crypto=require('crypto');
const env=fs.readFileSync('.env','utf8');
const owner=(env.match(/^MIGRATION_DATABASE_URL=(.*)$/m)||env.match(/^DATABASE_URL=(.*)$/m))[1].trim();
const parsed=new URL(owner);
if(parsed.hostname!=='127.0.0.1'||parsed.pathname!=='/genova_v3'||parsed.username!=='genova_v3')throw Error('Not local test database');
const runtime=crypto.randomBytes(24).toString('hex'),worker=crypto.randomBytes(24).toString('hex');
const sql=`DO $$ BEGIN
IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_runtime') THEN CREATE ROLE genova_v3_runtime LOGIN; END IF;
IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_worker') THEN CREATE ROLE genova_v3_worker LOGIN; END IF;
END $$;
ALTER ROLE genova_v3_runtime PASSWORD '${runtime}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
ALTER ROLE genova_v3_worker PASSWORD '${worker}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE genova_v3 TO genova_v3_runtime,genova_v3_worker;
GRANT USAGE ON SCHEMA public TO genova_v3_runtime,genova_v3_worker;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO genova_v3_runtime;
REVOKE ALL ON TABLE "_prisma_migrations" FROM genova_v3_runtime;
GRANT SELECT("id","isActive") ON "User" TO genova_v3_worker;
GRANT SELECT,INSERT,UPDATE,DELETE ON "V3Provider","V3Session","V3Document","V3Section","V3Skill","V3Request","V3Job","V3RateLimit" TO genova_v3_worker;`;
execFileSync('docker',['exec','-i','genova-v3-local-db','psql','-v','ON_ERROR_STOP=1','-U','genova_v3','-d','genova_v3'],{input:sql,stdio:['pipe','pipe','pipe']});
const url=(u,p)=>{const v=new URL(owner);v.username=u;v.password=p;return v.toString();};
const next=env.split(/\r?\n/).filter(x=>!/^DATABASE_URL=|^MIGRATION_DATABASE_URL=|^V3_WORKER_DATABASE_URL=/.test(x)).join('\n')+'\nDATABASE_URL='+url('genova_v3_runtime',runtime)+'\nV3_WORKER_DATABASE_URL='+url('genova_v3_worker',worker)+'\nMIGRATION_DATABASE_URL='+owner+'\n';
fs.writeFileSync('.env',next);
console.log('Restricted runtime and worker roles provisioned for local test only.');
