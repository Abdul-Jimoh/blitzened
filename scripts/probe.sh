#!/usr/bin/env bash
# Checks the platform facts on the two real Sprites and writes proof/platform.json.
# Usage: FLY_ORG=<your org> scripts/probe.sh   (macOS, for `say`)
set -euo pipefail
: "${FLY_ORG:?set FLY_ORG to your Fly.io organisation}"
KEEPER=${KEEPER:-blitzened-keeper}
STANDIN=${STANDIN:-blitzened-standin}
CHECKPOINT=${CHECKPOINT:-v1}
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

npx esbuild src/probe.ts --bundle --platform=node --format=esm --target=node22 --outfile=dist/probe.mjs --log-level=warning
say -o "$out/a.wav" --data-format=LEI16@16000 'The account number is on the marmalade jar.'

on() { # on <sprite> [--file src:dest]... -- <mode> [args...]
  local sprite=$1; shift
  local files=()
  while [ "$1" != -- ]; do files+=("$1" "$2"); shift 2; done
  shift
  fly sprites exec -o "$FLY_ORG" -s "$sprite" --no-stdin --no-port-forward --timeout 90s \
    --file dist/probe.mjs:/tmp/probe.mjs ${files[@]+"${files[@]}"} -- node /tmp/probe.mjs "$@"
}

box=$(on "$KEEPER" -- box-url | sed -n 's/.*"url":"\([^"]*\)".*/\1/p')
[ -n "$box" ] || { echo "the keeper has no Box connector" >&2; exit 1; }
on "$KEEPER" --file "$out/a.wav:/tmp/a.wav" -- keeper /tmp/a.wav > "$out/keeper.json" & k=$!
on "$STANDIN" -- standin "$box" > "$out/standin.json" & s=$!
wait "$k"; wait "$s"
on "$KEEPER" -- restore "$STANDIN" "$CHECKPOINT" > "$out/restore.json"
on "$STANDIN" -- after > "$out/zafter.json"

mkdir -p proof
node dist/probe.mjs collect "$out" "$FLY_ORG" "$(basename "$box")"
cat proof/platform.json
