#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(basename "$PWD")" = genova-v3-staging
umask 077
stamp=$(date +%Y%m%d-%H%M%S)
dc(){ docker compose -f docker-compose.v3.yml "$@"; }
pending=$(dc exec -T db psql -X -U genova_v3 -d genova_v3 -Atc "SELECT count(*) FROM \"V3Job\" WHERE state IN ('queued','running')")
test "$pending" = 0 || { echo 'Pending staging jobs; patch deferred'; exit 2; }
old=$(dc ps -q db)
test -n "$old"
version=$(docker exec "$old" postgres --version)
case "$version" in *' 16.16') echo 'Already PostgreSQL 16.16'; exit 0;; *' 16.'*) ;; *) echo 'Unexpected database major';exit 1;; esac
docker image inspect postgres:16.16-alpine >/dev/null
test "$(docker run --rm --network none postgres:16.16-alpine postgres --version)" = 'postgres (PostgreSQL) 16.16'
cp docker-compose.v3.yml "private/compose-db-$stamp.yml"
oldImage=$(docker inspect --format '{{.Image}}' "$old")
docker tag "$oldImage" "genova-postgres:rollback-$stamp"
rollback(){
 echo 'Database patch failed; restoring prior Compose and same-major image'
 cp "private/compose-db-$stamp.yml" docker-compose.v3.yml
 docker tag "genova-postgres:rollback-$stamp" postgres:16-alpine
 dc up -d --force-recreate --wait db
 dc up -d --wait web agent document
}
dc stop web agent document
trap rollback ERR
backup="private/backup-db-patch-$stamp.dump"
dc exec -T db pg_dump -U genova_v3 -d genova_v3 -Fc > "$backup"
test -s "$backup"
dc exec -T db pg_restore -l < "$backup" >/dev/null
before=$(dc exec -T db psql -X -U genova_v3 -d genova_v3 -Atc 'SELECT count(*) FROM "User"')
sed -i 's/image: postgres:16-alpine/image: postgres:16.16-alpine/' docker-compose.v3.yml
grep -q 'image: postgres:16.16-alpine' docker-compose.v3.yml
dc config -q
dc up -d --force-recreate --wait db
test "$(dc exec -T db postgres --version)" = 'postgres (PostgreSQL) 16.16'
after=$(dc exec -T db psql -X -U genova_v3 -d genova_v3 -Atc 'SELECT count(*) FROM "User"')
test "$before" = "$after"
dc up -d --wait web agent document
curl --fail --silent --max-time 15 http://127.0.0.1:18090/api/health
echo
trap - ERR
echo 'POSTGRES PATCH PASSED; backup verified; account count preserved'
