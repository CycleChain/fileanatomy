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
rsync -az --delete -e "${SSH[*]}" dist/ "$DEPLOY_HOST:$DIR/dist/"
rsync -az -e "${SSH[*]}" .deploy/server.js deploy/fileanatomy.service "$DEPLOY_HOST:$DIR/"
"${SSH[@]}" "$DEPLOY_HOST" "chown -R www-data:www-data '$DIR/dist' '$DIR/server.js' && systemctl restart fileanatomy && sleep 1 && systemctl is-active fileanatomy"
