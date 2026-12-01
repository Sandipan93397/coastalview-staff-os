#!/usr/bin/env bash
# Instant Symlink Rollback Script for Coastal View OS
# Usage:
#   ./scripts/rollback.sh              # rolls back to the most recent previous release
#   ./scripts/rollback.sh <release-tag>

set -euo pipefail

APP_ROOT="/opt/coastalview"
RELEASES_DIR="${APP_ROOT}/releases"
CURRENT_LINK="${APP_ROOT}/current"
TARGET_TAG="${1:-}"

CURRENT_TARGET=""
if [[ -L "$CURRENT_LINK" ]]; then
  CURRENT_TARGET="$(readlink -f "$CURRENT_LINK")"
fi

if [[ -n "$TARGET_TAG" ]]; then
  TARGET_DIR="${RELEASES_DIR}/${TARGET_TAG}"
else
  # Pick the newest release directory that is NOT the current symlink target
  TARGET_DIR=""
  for dir in $(ls -1dt "${RELEASES_DIR}"/*/ 2>/dev/null); do
    dir="${dir%/}"
    if [[ "$dir" != "$CURRENT_TARGET" ]]; then
      TARGET_DIR="$dir"
      break
    fi
  done
fi

if [[ -z "$TARGET_DIR" || ! -d "$TARGET_DIR" ]]; then
  echo "Error: No valid rollback target release found." >&2
  exit 1
fi

echo "Current release: ${CURRENT_TARGET:-none}"
echo "Rolling back to: ${TARGET_DIR}"

ln -sfn "$TARGET_DIR" "$CURRENT_LINK"
sudo systemctl restart coastalview-api coastalview-worker

API_LOCAL_URL="http://127.0.0.1:${PORT:-4000}"
for _ in $(seq 1 15); do
  if curl -fsS --max-time 3 "${API_LOCAL_URL}/ready" >/dev/null 2>&1; then
    echo "Rollback succeeded! /ready is green on ${TARGET_DIR}."
    exit 0
  fi
  sleep 2
done

echo "WARNING: Rollback switched symlink to ${TARGET_DIR}, but /ready did not pass in 30s. Check journalctl -u coastalview-api." >&2
exit 1
