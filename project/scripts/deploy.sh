#!/usr/bin/env bash
# Release steps run on every push to main. Invoked by the untracked bootstrap
# /var/www/kart-nard/deploy.sh after it syncs the working tree to origin/main.
# The app lives in project/ (this script's parent folder); the server's .env
# stays at the repository root and is linked into project/ by the bootstrap.
set -euo pipefail

APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP"

log() { echo "[$(date '+%F %T')] $*"; }

# --- RAM guard -------------------------------------------------------------
# This is a shared, memory-tight box (~3.7G RAM). Bring a temporary 2G swap
# online for the install/build so we never OOM the neighbours, and cap node's
# heap + nice the work. Remove the temp swap when we are done.
SWAP=/swapfile.build
created_swap=0
if ! swapon --show=NAME --noheadings | grep -qx "$SWAP"; then
  if [ ! -e "$SWAP" ]; then
    fallocate -l 2G "$SWAP"
    chmod 600 "$SWAP"
    mkswap "$SWAP" >/dev/null
  fi
  swapon "$SWAP"
  created_swap=1
fi
cleanup() {
  if [ "$created_swap" = 1 ]; then
    swapoff "$SWAP" 2>/dev/null || true
    rm -f "$SWAP"
  fi
}
trap cleanup EXIT

export NODE_OPTIONS="--max-old-space-size=1536"

log "npm ci…";        nice -n 15 npm ci --no-audit --no-fund
log "build…";         nice -n 15 npm run build
log "migrate…";       NODE_OPTIONS="--max-old-space-size=1024" nice -n 15 npm run migration:run

# --- Start the new build ---------------------------------------------------
PORT="$(grep -E '^PORT=' .env 2>/dev/null | tail -n1 | cut -d= -f2 | tr -d '\r"'"'"' ' || true)"
PORT="${PORT:-8015}"
healthy() {
  for _ in $(seq 1 30); do
    if [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/v1/games" || true)" = 200 ]; then
      return 0
    fi
    sleep 2
  done
  return 1
}
pm2_field() {
  pm2 jlist | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      let list = [];
      try { list = JSON.parse(s.slice(s.indexOf("["))); } catch {}
      const p = list.find((x) => x.name === "kart-nard");
      process.stdout.write(p ? String(p.pm2_env[process.argv[1]] || "") : "");
    });' "$1" || true
}

OLD_CWD="$(pm2_field pm_cwd)"
OLD_SCRIPT="$(pm2_field pm_exec_path)"
if [ "$OLD_CWD" = "$APP" ]; then
  log "pm2 reload…";    pm2 reload kart-nard --update-env
  healthy || { log "API did not answer 200 after reload"; exit 1; }
else
  # First deploy from this folder: pm2 still runs the build in "$OLD_CWD".
  log "pm2 switch: ${OLD_CWD:-none} -> $APP"
  pm2 delete kart-nard >/dev/null 2>&1 || true
  pm2 start "$APP/dist/main.js" --name kart-nard --cwd "$APP" --update-env || true
  if ! healthy; then
    log "new build did not answer 200: back to the previous build"
    pm2 delete kart-nard >/dev/null 2>&1 || true
    if [ -n "$OLD_SCRIPT" ] && [ -f "$OLD_SCRIPT" ]; then
      pm2 start "$OLD_SCRIPT" --name kart-nard --cwd "$OLD_CWD" --update-env || true
      healthy && log "previous build is serving again" || log "previous build did not answer either"
    fi
    pm2 save >/dev/null
    exit 1
  fi
fi
pm2 save >/dev/null
log "== Deploy OK =="
