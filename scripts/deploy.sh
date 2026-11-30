#!/usr/bin/env bash
# Release steps run on every push to main. Invoked by the untracked bootstrap
# /var/www/kart-nard/deploy.sh after it syncs the working tree to origin/main.
set -euo pipefail

APP=/var/www/kart-nard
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
log "pm2 reload…";    pm2 reload kart-nard --update-env
log "== Deploy OK =="
