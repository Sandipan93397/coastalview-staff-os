#!/usr/bin/env bash
# Zero-Surprise Tagged Release Deployment Script for Coastal View OS
# Usage:
#   ./scripts/deploy.sh <git-tag-or-commit>
#
# Steps:
#   1. Fetch and checkout tagged commit into /opt/coastalview/releases/<tag>
#   2. Install dependencies & run production build (npm ci && npm run build:prod)
#   3. Take pre-deploy pg_dump snapshot
#   4. Run forward-only PostgreSQL migrations
#   5. Atomically switch /opt/coastalview/current symlink -> new release
#   6. Reload coastalview-api and coastalview-worker systemd services
#   7. Verify /health and /ready; automatically roll back on failure
#   8. Prune old releases keeping the last 5

set -euo pipefail

TAG="${1:-}"
if [[ -z "$TAG" ]]; then
  echo "Usage: $0 <git-tag>" >&2
  exit 1
fi

APP_ROOT="/opt/coastalview"
REPO_DIR="${APP_ROOT}/repo"
RELEASES_DIR="${APP_ROOT}/releases"
RELEASE_DIR="${RELEASES_DIR}/${TAG}"
CURRENT_LINK="${APP_ROOT}/current"
ENV_FILE="/etc/coastalview/api.env"
BACKUP_DIR="/var/backups/coastalview/pre-deploy"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

PREV_RELEASE=""
if [[ -L "$CURRENT_LINK" ]]; then
  PREV_RELEASE="$(readlink -f "$CURRENT_LINK")"
fi

auto_rollback() {
  echo "[DEPLOY ERROR] Health check or deployment step failed! Initiating automatic rollback..." >&2
  if [[ -n "$PREV_RELEASE" && -d "$PREV_RELEASE" ]]; then
    ln -sfn "$PREV_RELEASE" "$CURRENT_LINK"
    sudo systemctl restart coastalview-api coastalview-worker
    echo "[ROLLBACK] Reverted symlink to $PREV_RELEASE and restarted services." >&2
  else
    echo "[ROLLBACK] No previous release found to roll back to." >&2
  fi
  exit 1
}

echo "[1/8] Preparing release directory ${RELEASE_DIR} from tag ${TAG}..."
if [[ ! -d "$REPO_DIR/.git" ]]; then
  echo "Error: Bare/mirror or git clone not found at $REPO_DIR" >&2
  exit 1
fi

git -C "$REPO_DIR" fetch --tags --force
if ! git -C "$REPO_DIR" rev-parse -q --verify "refs/tags/${TAG}" >/dev/null; then
  echo "Error: Git tag '${TAG}' not found in $REPO_DIR" >&2
  exit 1
fi

rm -rf "$RELEASE_DIR"
mkdir -p "$RELEASE_DIR"
git -C "$REPO_DIR" archive "$TAG" | tar -x -C "$RELEASE_DIR"

echo "[2/8] Installing production dependencies and building..."
cd "$RELEASE_DIR"
npm ci --no-audit --no-fund
APP_BUILD_VERSION="$TAG" npm run build:prod

echo "[3/8] Creating pre-deploy database backup..."
mkdir -p "$BACKUP_DIR"
PRE_DUMP="${BACKUP_DIR}/pre-deploy-${TAG}-$(date -u +%Y%m%dT%H%M%SZ).sql.zst"
if [[ -n "${DATABASE_URL:-}" ]]; then
  pg_dump "$DATABASE_URL" -Fc | zstd -3 -o "$PRE_DUMP"
  echo "Saved pre-deploy backup: $PRE_DUMP"
else
  echo "Error: DATABASE_URL is not set in $ENV_FILE" >&2
  exit 1
fi

echo "[4/8] Running forward-only PostgreSQL migrations..."
node "${RELEASE_DIR}/scripts/run-migrations.mjs"

echo "[5/8] Switching /opt/coastalview/current symlink atomically..."
ln -sfn "$RELEASE_DIR" "$CURRENT_LINK"

echo "[6/8] Reloading systemd services..."
sudo systemctl restart coastalview-api coastalview-worker
if systemctl list-unit-files | grep -q coastalview-website.service; then
  sudo systemctl restart coastalview-website || true
fi

echo "[7/8] Waiting for /health and /ready..."
READY_OK="false"
API_LOCAL_URL="http://127.0.0.1:${PORT:-4000}"
for _ in $(seq 1 20); do
  if curl -fsS --max-time 3 "${API_LOCAL_URL}/health" >/dev/null 2>&1 && \
     curl -fsS --max-time 3 "${API_LOCAL_URL}/ready" >/dev/null 2>&1; then
    READY_OK="true"
    break
  fi
  sleep 2
done

if [[ "$READY_OK" != "true" ]]; then
  auto_rollback
fi

echo "[8/8] Pruning old releases (keeping last 5)..."
cd "$RELEASES_DIR"
# shellcheck disable=SC2012
ls -1dt */ 2>/dev/null | tail -n +6 | xargs -r rm -rf

echo "Deployment of ${TAG} succeeded and passed /health + /ready!"
