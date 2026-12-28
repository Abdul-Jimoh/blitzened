#!/usr/bin/env bash
# Builds the page and puts the small server in front of it on Fly.io: one machine, always on.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run --silent build & build=$!
npm run --silent site
wait "$build"
fly deploy --remote-only --ha=false --yes
want=$(node -p "require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync('dist/front.mjs')).digest('hex').slice(0, 12)")
for _ in $(seq 30); do curl -sf -m 5 https://blitzened.fly.dev/health | grep -q "\"build\":\"$want\"" && { echo "live: $want"; exit 0; }; sleep 1; done
echo "blitzened.fly.dev is not running the build that was sent" >&2; exit 1
