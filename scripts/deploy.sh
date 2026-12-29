#!/usr/bin/env bash
# Builds both programs and the page, and puts them on the two Sprites.
# Usage: FLY_ORG=<your org> scripts/deploy.sh
set -euo pipefail
: "${FLY_ORG:?set FLY_ORG to your Fly.io organisation}"
KEEPER=${KEEPER:-blitzened-keeper}
STANDIN=${STANDIN:-blitzened-standin}
APP=/home/sprite/blitzened
# The folder in Box whose owner is asked. The public sample house has another, so that its question stays open.
OWNER_HOME=${OWNER_HOME:-Blitzened owner}
# Uploads arrive owned by root, so they are copied out of a new folder each time, not moved.
UP=/tmp/blitzened-$(date +%s)
cd "$(dirname "$0")/.."

npm run --silent build & build=$!
npm run --silent site
wait "$build"
COPYFILE_DISABLE=1 tar --no-xattrs -czf dist/page.tgz -C site assets fonts house pictures sound -C ../data public

build_of() { node -p "require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync('$1')).digest('hex').slice(0, 12)"; }
# A service made again with the same command isn't started again, and the old program answers its health check just as well.
# So each one is restarted, and has to say that it is the build that was sent.
RESTART='restarted() { # restarted <service> <port> <build>
  # A restart is only queued, and now and then one is lost, so it is asked for again every ten seconds.
  for n in $(seq 0 79); do [ $((n % 20)) = 0 ] && sprite-env services restart "$1" >/dev/null; curl -sf -m 2 "http://127.0.0.1:$2/health" | grep -q "\"build\":\"$3\"" && return 0; sleep 0.5; done
  echo "$1 is not running the build that was sent" >&2; sprite-env services logs "$1" --lines 20 >&2; return 1
}'

on() { # on <sprite> [--file src:dest]... -- <command> [args...]
  local sprite=$1; shift
  fly sprites exec -o "$FLY_ORG" -s "$sprite" --no-stdin --no-port-forward --timeout 90s "$@"
}

put_standin() {
  on "$STANDIN" --file "dist/standin.mjs:$UP/standin.mjs" -- bash -c "
    set -e
    mkdir -p $APP && cp $UP/standin.mjs $APP/
    sprite-env services create drill --cmd \$(command -v node) --args $APP/standin.mjs --http-port 8080 >/dev/null
    $RESTART
    restarted drill 8080 $(build_of dist/standin.mjs)"
}

put_keeper() {
  local files=(--file "dist/keeper.mjs:$UP/keeper.mjs" --file "data/sample-house/house.json:$UP/sample-house/house.json")
  for f in data/sample-house/papers/*; do files+=(--file "$f:$UP/sample-house/papers/$(basename "$f")"); done
  files+=(--file "dist/page.tgz:$UP/page.tgz")
  on "$KEEPER" "${files[@]}" -- bash -c "
    set -e
    mkdir -p $APP && rm -rf $APP/sample-house && cp -R $UP/. $APP/ && cd $APP
    rm -rf site.new && mkdir site.new && tar -xzf page.tgz -C site.new && rm -rf public && mv site.new/public public && rm -rf site && mv site.new site && rm page.tgz
    sprite-env services create page --cmd \$(command -v node) --args $APP/keeper.mjs,serve --http-port 8080 >/dev/null
    # The owner's page is a service of its own, so it has its own address. That address stays private: only the page is ever made public.
    sprite-env services create owner --cmd \$(command -v node) --args \"$APP/keeper.mjs,owner,--home,$OWNER_HOME\" --http-port 8081 >/dev/null
    $RESTART
    build=$(build_of dist/keeper.mjs)
    restarted page 8080 \$build
    restarted owner 8081 \$build"
}

put_keeper & keeper=$!
put_standin & standin=$!
wait "$keeper"; wait "$standin"

# A restore brings back the checkpoint's services as well as its files, so the clean state has to include the new program.
checkpoint=$(fly sprites checkpoint create -o "$FLY_ORG" -s "$STANDIN" --comment "clean stand-in" | sed -n 's/.*Checkpoint \(v[0-9]*\) created.*/\1/p')
[ -n "$checkpoint" ] || { echo "no checkpoint was made" >&2; exit 1; }
on "$KEEPER" -- bash -c "echo '{\"standin\":\"$STANDIN\",\"checkpoint\":\"$checkpoint\"}' > $APP/settings.json"
echo "deployed; the stand-in's clean checkpoint is $checkpoint"

# The nightly drill costs a few cents each time, so it is only switched on when asked for: NIGHTLY=on scripts/deploy.sh
if [ "${NIGHTLY:-}" = on ]; then
  fly sprites automations create -o "$FLY_ORG" "$KEEPER" night --cron '14 2 * * *' --exec --timeout 40m --after sleep_if_woken -- bash -lc "node $APP/keeper.mjs night --began scheduled"
fi
