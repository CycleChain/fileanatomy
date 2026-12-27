#!/usr/bin/env bash
# Pushes main, builds here (the server has no Rust), copies the site and a bundled server, restarts it.
# Needs DEPLOY_HOST (user@host) and optionally DEPLOY_KEY and DEPLOY_DIR, e.g. in an untracked .env.deploy.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env.deploy ] && . ./.env.deploy
: "${DEPLOY_HOST:?set DEPLOY_HOST (user@host), e.g. in .env.deploy}"
DIR="${DEPLOY_DIR:-/home/fileanatomy.com}"
SSH=(ssh -o BatchMode=yes ${DEPLOY_KEY:+-i "$DEPLOY_KEY"})

git diff --quiet && git diff --cached --quiet || { echo "Commit your changes first." >&2; exit 1; }
git push origin HEAD
bun run build
bun build src/server/main.ts --target=bun --outfile=.deploy/server.js
# Old hashed scripts stay 30 days: open tabs and Google's cached pages still ask for them.
rsync -az --delete --filter='P /assets/*-????????.*' -e "${SSH[*]}" dist/ "$DEPLOY_HOST:$DIR/dist/"
rsync -az -e "${SSH[*]}" .deploy/server.js "$DEPLOY_HOST:$DIR/"
"${SSH[@]}" "$DEPLOY_HOST" "find '$DIR/dist/assets' -maxdepth 1 -type f -name '*-????????.*' -mtime +30 -delete; chown -R www-data:www-data '$DIR/dist' '$DIR/server.js' && systemctl restart fileanatomy && sleep 1 && systemctl is-active fileanatomy"

# Cloudflare keeps pages up to EDGE_TTL seconds; clear it so this deploy shows at once.
# Needs CF_ZONE_ID and CF_API_TOKEN (a token with only Zone → Cache Purge) in .env.deploy.
if [ -n "${CF_ZONE_ID:-}" ] && [ -n "${CF_API_TOKEN:-}" ]; then
  curl -fsS -X POST "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/purge_cache" \
    -H "Authorization: Bearer $CF_API_TOKEN" -H 'Content-Type: application/json' \
    --data '{"purge_everything":true}' | grep -q '"success":true' && echo "Cloudflare cache purged"
else
  echo "Cloudflare cache not purged (set CF_ZONE_ID and CF_API_TOKEN in .env.deploy); pages refresh within EDGE_TTL"
fi

# Other search engines than Google learn about changed pages at once; a failure here does not undo the deploy.
bun scripts/indexnow.ts || echo "IndexNow not reached"
