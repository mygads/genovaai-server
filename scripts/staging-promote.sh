#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(basename "$PWD")" = genova-v3-staging
umask 077
candidate="${1:-genova-v3:candidate}"
stamp=$(date +%Y%m%d-%H%M%S)
backup="private/backup-$stamp.dump"
old="genova-v3:rollback-$stamp"
dc(){ docker compose -f docker-compose.v3.yml "$@"; }
mkdir -p private
docker image inspect "$candidate" >/dev/null
docker tag genova-v3:staging "$old"
cp docker-compose.v3.yml "private/compose-$stamp.yml"
dc stop web agent document
if ! dc exec -T db pg_dump -U genova_v3 -d genova_v3 -Fc > "$backup"; then
 dc up -d --wait web agent document; exit 1
fi
if ! test -s "$backup" || ! dc exec -T db pg_restore -l < "$backup" >/dev/null; then
 dc up -d --wait web agent document; exit 1
fi
echo "Backup verified: $backup; previous image: $old"
rollback(){
 echo "Candidate failed; restoring previous image and Compose file (additive DB migrations preserved)."
 cp "private/compose-$stamp.yml" docker-compose.v3.yml
 docker tag "$old" genova-v3:staging
 dc up -d --force-recreate --wait web agent document
}
trap rollback ERR
cp "$HOME/genova-v3-candidate/docker-compose.v3.yml" docker-compose.v3.yml
dc config -q
docker tag "$candidate" genova-v3:staging
dc run --rm --no-deps setup
dc up -d --force-recreate --wait web agent document
curl --fail --silent --max-time 15 http://127.0.0.1:18090/api/health
echo
dc ps
trap - ERR
echo "STAGING PROMOTION SUCCEEDED"
