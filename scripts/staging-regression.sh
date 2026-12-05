#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(basename "$PWD")" = "genova-v3-staging"
umask 077
source .env
db=genova_v3_test_$(date +%s)
file=private/regression.env
network=genova-v3-staging_private
dc(){ docker compose -f docker-compose.v3.yml "$@"; }
created=0
stopped=0
cleanup(){
  rm -f "$file"
  if [ "$created" = 1 ]; then dc exec -T db dropdb -U genova_v3 --force "$db" >/dev/null 2>&1 || true; fi
  if [ "$stopped" = 1 ]; then dc up -d agent >/dev/null; fi
}
trap cleanup EXIT
dc exec -T db createdb -U genova_v3 "$db"
created=1
cat > "$file" <<EOF
DATABASE_URL=${V3_RUNTIME_DATABASE_URL%/*}/$db
MIGRATION_DATABASE_URL=${MIGRATION_DATABASE_URL%/*}/$db
V3_WORKER_DATABASE_URL=${V3_WORKER_DATABASE_URL%/*}/$db
CUSTOMER_CREDENTIAL_ENCRYPTION_KEY=$CUSTOMER_CREDENTIAL_ENCRYPTION_KEY
JWT_SECRET=$JWT_SECRET
REFRESH_SECRET=$REFRESH_SECRET
GENOVA_V3_ENABLED=1
GENOVA_MOCK_PROVIDER=1
GENOVA_DISPOSABLE_DB=1
NODE_ENV=test
GOMAXPROCS=2
UV_THREADPOOL_SIZE=2
RAYON_NUM_THREADS=2
NODE_OPTIONS=--max-old-space-size=750
EOF
# The temporary test container replaces the agent resource allocation; web and document remain up.
dc stop agent
stopped=1
run(){ docker run --rm --cpus=0.85 --memory=1280m --memory-swap=1280m --pids-limit=240 --network "$network" --env-file "$file" -v "$PWD/tests:/app/tests:ro" "${GENOVA_TEST_IMAGE:-genova-v3:staging}" "$@"; }
run sh -c 'DATABASE_URL="$MIGRATION_DATABASE_URL" npm run prisma:migrate:deploy'
dc exec -T db psql -v ON_ERROR_STOP=1 -U genova_v3 -d "$db" <<'SQL'
GRANT USAGE ON SCHEMA public TO genova_v3_runtime,genova_v3_worker;
GRANT SELECT,INSERT,UPDATE,DELETE ON "User","UserSession","V3Provider","V3Session","V3Document","V3Section","V3Skill","V3Request","V3Job","V3RateLimit" TO genova_v3_runtime;
GRANT SELECT,INSERT ON "V3AdminEvent" TO genova_v3_runtime;
GRANT EXECUTE ON FUNCTION public.genova_queue_summary(), public.genova_execution_summary() TO genova_v3_runtime;
GRANT EXECUTE ON FUNCTION public.genova_cleanup_operational() TO genova_v3_worker;
GRANT SELECT("id","isActive","role") ON "User" TO genova_v3_worker;
GRANT SELECT,INSERT,UPDATE,DELETE ON "V3Provider","V3Session","V3Document","V3Section","V3Skill","V3Request","V3Job","V3RateLimit" TO genova_v3_worker;
SQL
run npm run test:v3
echo 'REGRESSION COMPLETE; disposable database will be removed and agent restarted.'
