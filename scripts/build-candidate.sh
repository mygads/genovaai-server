#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker build --target worker -f Dockerfile.v3 -t genova-v3:candidate .
docker build --target runtime-web -f Dockerfile.v3 -t genova-v3-web:candidate .
docker build --target runtime-worker -f Dockerfile.v3 -t genova-v3-worker:candidate .
echo "ALL CANDIDATE IMAGES BUILT"
