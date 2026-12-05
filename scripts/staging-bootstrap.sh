#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(basename "$PWD")" = "genova-v3-staging" || { echo "Wrong deployment directory"; exit 1; }
umask 077
mkdir -p private
python3 - <<'PY'
import os,secrets,json,base64
from pathlib import Path
p=Path('.env')
if not p.exists():
    owner, runtime, worker=(secrets.token_hex(32) for _ in range(3))
    values={'DB_OWNER_PASSWORD':owner,
      'MIGRATION_DATABASE_URL':f'postgresql://genova_v3:{owner}@db:5432/genova_v3',
      'V3_RUNTIME_DATABASE_URL':f'postgresql://genova_v3_runtime:{runtime}@db:5432/genova_v3',
      'V3_WORKER_DATABASE_URL':f'postgresql://genova_v3_worker:{worker}@db:5432/genova_v3',
      'JWT_SECRET':secrets.token_hex(48),'REFRESH_SECRET':secrets.token_hex(48),
      'CUSTOMER_CREDENTIAL_ENCRYPTION_KEY':base64.b64encode(secrets.token_bytes(32)).decode()}
    p.write_text(''.join(f'{k}={v}\n' for k,v in values.items()))
    p.chmod(0o600)
a=Path('private/accounts.json')
if not a.exists():
    a.write_text(json.dumps([{'email':'superadmin@genova.genfity.my.id','name':'Staging Super Admin','role':'super_admin','password':secrets.token_urlsafe(28)},
      {'email':'uat-a@example.invalid','name':'UAT User A','role':'customer','password':secrets.token_urlsafe(28)},
      {'email':'uat-b@example.invalid','name':'UAT User B','role':'customer','password':secrets.token_urlsafe(28)}],indent=2))
    a.chmod(0o600)
PY
dc() { docker compose -f docker-compose.v3.yml "$@"; }
dc config -q
dc up -d --wait db
dc run --rm --no-deps setup
python3 - <<'PY' | dc exec -T db psql -v ON_ERROR_STOP=1 -U genova_v3 -d genova_v3
from pathlib import Path
from urllib.parse import urlsplit
v=dict(line.split('=',1) for line in Path('.env').read_text().splitlines() if '=' in line)
r=urlsplit(v['V3_RUNTIME_DATABASE_URL']).password
w=urlsplit(v['V3_WORKER_DATABASE_URL']).password
print("""DO $$ BEGIN
IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_runtime') THEN CREATE ROLE genova_v3_runtime LOGIN; END IF;
IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_worker') THEN CREATE ROLE genova_v3_worker LOGIN; END IF;
END $$;""")
for role,p in [('genova_v3_runtime',r),('genova_v3_worker',w)]:
    assert p and p.isalnum()
    print(f"ALTER ROLE {role} PASSWORD '{p}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;")
print("""GRANT CONNECT ON DATABASE genova_v3 TO genova_v3_runtime,genova_v3_worker;
GRANT USAGE ON SCHEMA public TO genova_v3_runtime,genova_v3_worker;
GRANT SELECT,INSERT,UPDATE,DELETE ON "User","UserSession","V3Provider","V3Session","V3Document","V3Section","V3Skill","V3Request","V3Job","V3RateLimit" TO genova_v3_runtime;
GRANT SELECT,INSERT ON "V3AdminEvent" TO genova_v3_runtime;
GRANT EXECUTE ON FUNCTION public.genova_queue_summary(), public.genova_execution_summary() TO genova_v3_runtime;
GRANT EXECUTE ON FUNCTION public.genova_admin_user_page(text,text,text,text,integer,integer),public.genova_delete_customer(text,text),public.genova_admin_monitor(text,text,integer,integer) TO genova_v3_runtime;
GRANT EXECUTE ON FUNCTION public.genova_cleanup_operational() TO genova_v3_worker;
GRANT SELECT("id","isActive","role") ON "User" TO genova_v3_worker;
GRANT SELECT,INSERT,UPDATE,DELETE ON "V3Provider","V3Session","V3Document","V3Section","V3Skill","V3Request","V3Job","V3RateLimit" TO genova_v3_worker;""")
PY
dc run --rm --no-deps setup npx tsx scripts/staging-seed.ts
dc up -d --wait web agent document
dc ps
curl --fail --silent http://127.0.0.1:18090/api/health
printf '\nStaging bootstrap completed. Credential file is private/accounts.json (0600).\n'
