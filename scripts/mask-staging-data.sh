#!/usr/bin/env bash
# Wrapper to safely mask a staging PostgreSQL database after copying production data.
# Usage:
#   ./scripts/mask-staging-data.sh coastalview_staging

set -euo pipefail

TARGET_DB="${1:-coastalview_staging}"

if [[ "$TARGET_DB" == "coastalview_prod" || "$TARGET_DB" == "postgres" ]]; then
  echo "ERROR: Refusing to run data masking on '$TARGET_DB'!" >&2
  exit 1
fi

echo "This will IRREVERSIBLY anonymize guest & staff PII in database: $TARGET_DB"
read -r -p "Type the database name ($TARGET_DB) to confirm: " CONFIRM
if [[ "$CONFIRM" != "$TARGET_DB" ]]; then
  echo "Confirmation did not match. Aborted."
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$TARGET_DB" -f "${SCRIPT_DIR}/mask-staging-data.sql"
echo "Staging data masking complete on $TARGET_DB."
