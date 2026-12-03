#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(basename "$PWD")" = genova-v3-staging
umask 077
db=genova_v3_restore_$(date +%s)
backup="private/restore-drill-$(date +%Y%m%d-%H%M%S).dump"
dc(){ docker compose -f docker-compose.v3.yml "$@"; }
cleanup(){ dc exec -T db dropdb -U genova_v3 --force "$db" >/dev/null 2>&1 || true; }
dc exec -T db pg_dump -U genova_v3 -d genova_v3 -Fc > "$backup"
test -s "$backup"
dc exec -T db createdb -U genova_v3 "$db"
trap cleanup EXIT
dc exec -T db pg_restore -U genova_v3 -d "$db" --exit-on-error < "$backup"
dc exec -T db psql -v ON_ERROR_STOP=1 -U genova_v3 -d "$db" <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM "User") < 3 THEN RAISE EXCEPTION 'Expected staging accounts'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE relname='V3Document' AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'RLS missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE relname='V3Job' AND relrowsecurity AND relforcerowsecurity) THEN RAISE EXCEPTION 'Job RLS missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='V3Request' AND column_name='llmAttempts') THEN RAISE EXCEPTION 'Execution budget missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE proname='genova_queue_summary') THEN RAISE EXCEPTION 'Admin summary missing'; END IF;
END $$;
SELECT count(*) AS restored_accounts FROM "User";
SELECT count(*) AS restored_sessions FROM "V3Session";
SELECT count(*) AS restored_documents FROM "V3Document";
SELECT count(*) AS restored_requests FROM "V3Request";
SQL
echo "RESTORE DRILL PASSED: isolated database $db; backup $backup"
