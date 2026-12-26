#!/usr/bin/env bash
# Builds both programs and puts them on the two Sprites.
# Usage: FLY_ORG=<your org> scripts/deploy.sh
set -euo pipefail
: "${FLY_ORG:?set FLY_ORG to your Fly.io organisation}"
KEEPER=${KEEPER:-blitzened-keeper}
STANDIN=${STANDIN:-blitzened-standin}
APP=/home/sprite/blitzened
cd "$(dirname "$0")/.."

npm run --silent build

on() { # on <sprite> [--file src:dest]... -- <command> [args...]
  local sprite=$1; shift
  fly sprites exec -o "$FLY_ORG" -s "$sprite" --no-stdin --no-port-forward --timeout 90s "$@"
}

put_standin() {
  on "$STANDIN" --file dist/standin.mjs:/tmp/standin.mjs -- bash -c "
    set -e
    mkdir -p $APP && mv /tmp/standin.mjs $APP/
    sprite-env services delete drill >/dev/null 2>&1 || true
    sprite-env services create drill --cmd \$(command -v node) --args $APP/standin.mjs --http-port 8080 >/dev/null
    for _ in \$(seq 40); do curl -sf -m 2 http://127.0.0.1:8080/health && exit 0; sleep 0.5; done
    echo 'the drill service did not start' >&2; sprite-env services logs drill --lines 20 >&2; exit 1"
}

put_keeper() {
  local files=(--file dist/keeper.mjs:/tmp/bz/keeper.mjs --file data/sample-house/house.json:/tmp/bz/sample-house/house.json)
  for f in data/sample-house/papers/*; do files+=(--file "$f:/tmp/bz/sample-house/papers/$(basename "$f")"); done
  on "$KEEPER" "${files[@]}" -- bash -c "mkdir -p $APP && cp -R /tmp/bz/. $APP/ && rm -rf /tmp/bz && ls $APP"
}

put_keeper & keeper=$!
put_standin & standin=$!
wait "$keeper"; wait "$standin"

# A restore brings back the checkpoint's services as well as its files, so the clean state has to include the new program.
checkpoint=$(fly sprites checkpoint create -o "$FLY_ORG" -s "$STANDIN" --comment "clean stand-in" | sed -n 's/.*Checkpoint \(v[0-9]*\) created.*/\1/p')
[ -n "$checkpoint" ] || { echo "no checkpoint was made" >&2; exit 1; }
on "$KEEPER" -- bash -c "echo '{\"standin\":\"$STANDIN\",\"checkpoint\":\"$checkpoint\"}' > $APP/settings.json"
echo "deployed; the stand-in's clean checkpoint is $checkpoint"
