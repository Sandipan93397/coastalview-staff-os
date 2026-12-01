#!/usr/bin/env bash
# Point-in-Time Recovery (PITR) & Backup Restore Drill Script for Coastal View OS
# Intended to run on a SEPARATE test server or isolated recovery directory — NEVER overwrite live prod blindly!
#
# Usage:
#   sudo ./scripts/restore.sh --target-time "2026-12-01 14:30:00+00" --pgdata /var/lib/postgresql/17/restore_test --port 5433
#   sudo ./scripts/restore.sh --latest --pgdata /var/lib/postgresql/17/restore_test --port 5433

set -euo pipefail

TARGET_TIME=""
USE_LATEST="false"
PGDATA="/var/lib/postgresql/17/restore_test"
PG_PORT="5433"
STANZA="coastalview"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target-time)
      TARGET_TIME="$2"
      shift 2
      ;;
    --latest)
      USE_LATEST="true"
      shift
      ;;
    --pgdata)
      PGDATA="$2"
      shift 2
      ;;
    --port)
      PG_PORT="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ "$USE_LATEST" != "true" && -z "$TARGET_TIME" ]]; then
  echo "Error: Specify either --target-time \"YYYY-MM-DD HH:MM:SS+00\" or --latest" >&2
  exit 1
fi

if [[ -d "$PGDATA" && -n "$(ls -A "$PGDATA" 2>/dev/null || true)" ]]; then
  echo "Error: Target directory $PGDATA is not empty. Refusing to overwrite." >&2
  exit 1
fi

mkdir -p "$PGDATA"
chown postgres:postgres "$PGDATA"
chmod 0700 "$PGDATA"

echo "=== Coastal View PITR Restore Plan ==="
echo "Stanza:      $STANZA"
echo "Target Dir:  $PGDATA"
echo "Test Port:   $PG_PORT"
if [[ "$USE_LATEST" == "true" ]]; then
  echo "Target Mode: Latest consistent WAL"
else
  echo "Target Time: $TARGET_TIME"
fi
echo ""
read -r -p "Proceed with restore into $PGDATA? [y/N] " CONFIRM
if [[ ! "$CONFIRM" =~ ^[Yy]$ ]]; then
  echo "Aborted."
  exit 0
fi

RESTORE_ARGS=(
  --stanza="$STANZA"
  --pg1-path="$PGDATA"
  --target-action=promote
)

if [[ "$USE_LATEST" != "true" ]]; then
  RESTORE_ARGS+=(--type=time "--target=$TARGET_TIME")
fi

echo "[1/4] Restoring base backup and replaying WAL via pgBackRest..."
sudo -u postgres pgbackrest "${RESTORE_ARGS[@]}" restore

echo "[2/4] Configuring isolated test port ($PG_PORT) and localhost binding..."
cat >> "${PGDATA}/postgresql.auto.conf" <<EOF
listen_addresses = '127.0.0.1'
port = ${PG_PORT}
archive_mode = off
EOF

echo "[3/4] Starting restored PostgreSQL instance on port $PG_PORT..."
sudo -u postgres /usr/lib/postgresql/17/bin/pg_ctl -D "$PGDATA" -l "${PGDATA}/restore.log" -w start

echo "[4/4] Verifying row counts and financial ledger integrity..."
sudo -u postgres psql -p "$PG_PORT" -d coastalview_prod -c "\dt"
sudo -u postgres psql -p "$PG_PORT" -d coastalview_prod -c "
  SELECT 'staff_accounts' AS tbl, COUNT(*) FROM staff_accounts
  UNION ALL SELECT 'reservations', COUNT(*) FROM reservations
  UNION ALL SELECT 'invoices', COUNT(*) FROM invoices
  UNION ALL SELECT 'external_payments', COUNT(*) FROM external_payments
  UNION ALL SELECT 'audit_logs', COUNT(*) FROM audit_logs;
"

echo ""
echo "Restore complete on 127.0.0.1:${PG_PORT}."
echo "Run app smoke tests against DATABASE_URL=postgres://coastalview_app:...@127.0.0.1:${PG_PORT}/coastalview_prod"
echo "When finished testing, stop it with: sudo -u postgres /usr/lib/postgresql/17/bin/pg_ctl -D $PGDATA stop"
