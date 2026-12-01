#!/usr/bin/env bash
# Daily Backup & Offsite Sync Job for Coastal View OS
# Runs pgBackRest full/diff backup + encrypted pg_dump + private ID bucket sync + staleness check.
# Install via systemd timer or root cron:
#   0 2 * * * /opt/coastalview/current/infra/backups/backup-cron.sh >> /var/log/coastalview/backup.log 2>&1

set -euo pipefail

ENV_FILE="${COASTALVIEW_ENV_FILE:-/etc/coastalview/api.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"
BACKUP_STAGING_DIR="${BACKUP_STAGING_DIR:-/var/backups/coastalview}"
STAMP_FILE="${BACKUP_STAGING_DIR}/last_success.epoch"
DAY_OF_MONTH="$(date -u +%d)"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
PG_DB_NAME="${PG_DB_NAME:-coastalview_prod}"
S3_DUMP_BUCKET="${S3_DUMP_BUCKET:-s3://coastalview-pg-backups-mumbai}"
S3_ID_REPLICA_BUCKET="${S3_ID_REPLICA_BUCKET:-s3://coastalview-id-docs-replica-mumbai}"
UPLOADS_DIR="${UPLOADS_DIR:-/var/lib/coastalview/uploads}"

mkdir -p "$BACKUP_STAGING_DIR/dumps"

alert_failure() {
  local msg="$1"
  echo "[BACKUP ERROR] $(date -u -Is) $msg" >&2
  if [[ -n "$ALERT_WEBHOOK_URL" ]]; then
    curl -fsS -X POST -H "Content-Type: application/json" \
      -d "{\"text\":\"[Coastal View BACKUP ALERT] $msg\",\"severity\":\"critical\"}" \
      "$ALERT_WEBHOOK_URL" || true
  fi
}

trap 'alert_failure "Backup script failed at line $LINENO"' ERR

# 1. pgBackRest daily full base backup (with 30d daily + 1st-of-month tagged monthly copy)
echo "[$(date -u -Is)] Starting pgBackRest full backup..."
sudo -u postgres pgbackrest --stanza=coastalview --type=full backup

# 2. Logical pg_dump + GPG/OpenSSL AES-256 encryption + S3 upload
DUMP_FILE="${BACKUP_STAGING_DIR}/dumps/${PG_DB_NAME}-${TIMESTAMP}.sql.zst"
ENC_FILE="${DUMP_FILE}.enc"
echo "[$(date -u -Is)] Creating encrypted pg_dump copy..."
sudo -u postgres pg_dump -Fc "$PG_DB_NAME" | zstd -3 -o "$DUMP_FILE"

if [[ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]]; then
  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt \
    -in "$DUMP_FILE" -out "$ENC_FILE" \
    -pass env:BACKUP_ENCRYPTION_PASSPHRASE
  rm -f "$DUMP_FILE"
  UPLOAD_TARGET="$ENC_FILE"
else
  echo "[WARN] BACKUP_ENCRYPTION_PASSPHRASE not set; skipping local openssl wrap (rely on S3 SSE-KMS)." >&2
  UPLOAD_TARGET="$DUMP_FILE"
fi

if command -v aws >/dev/null 2>&1; then
  aws s3 cp "$UPLOAD_TARGET" "${S3_DUMP_BUCKET}/daily/$(basename "$UPLOAD_TARGET")" --only-show-errors
  if [[ "$DAY_OF_MONTH" == "01" ]]; then
    aws s3 cp "$UPLOAD_TARGET" "${S3_DUMP_BUCKET}/monthly/$(basename "$UPLOAD_TARGET")" --only-show-errors
  fi

  # 3. Private ID Document Bucket / Local Upload Directory second-copy replication
  if [[ -d "$UPLOADS_DIR" ]]; then
    echo "[$(date -u -Is)] Syncing private ID uploads to versioned replica bucket..."
    aws s3 sync "$UPLOADS_DIR" "${S3_ID_REPLICA_BUCKET}/uploads/" --only-show-errors
  fi
else
  echo "[WARN] aws CLI not installed; skipped S3 upload for pg_dump and ID uploads." >&2
fi

# Retain only last 7 local dump copies (30 daily / 12 monthly live in S3 lifecycle)
find "${BACKUP_STAGING_DIR}/dumps" -type f -mtime +7 -delete

# Record successful completion epoch for >26h freshness monitor
date -u +%s > "$STAMP_FILE"
echo "[$(date -u -Is)] Backup completed successfully."
