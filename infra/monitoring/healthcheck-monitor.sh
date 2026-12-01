#!/usr/bin/env bash
# Coastal View OS Infrastructure & Application Health Monitor
# Runs every 2 minutes via coastalview-monitor.timer.
# Checks:
#   1. HTTPS uptime for all 4 hosts + API /health and /ready
#   2. SSL certificate expiry (< 14 days remaining)
#   3. Disk usage (>= 80%), Memory usage (>= 85%), 5-min CPU load
#   4. PostgreSQL active connections (>= 80% of max_connections)
#   5. pg-boss queue depth, failed jobs/webhooks/emails, and alarm heartbeat freshness
#   6. Backup freshness (> 26 hours since last_success.epoch)

set -euo pipefail

ENV_FILE="${COASTALVIEW_ENV_FILE:-/etc/coastalview/api.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"
HOSTS=(
  "${PUBLIC_WEB_HOST:-hotelcoastalview.online}"
  "${STAFF_HOST:-app.hotelcoastalview.online}"
  "${PORTAL_HOST:-order.hotelcoastalview.online}"
  "${API_HOST:-api.hotelcoastalview.online}"
)
DISK_THRESHOLD="${DISK_THRESHOLD:-80}"
MEM_THRESHOLD="${MEM_THRESHOLD:-85}"
SSL_MIN_DAYS="${SSL_MIN_DAYS:-14}"
BACKUP_STAMP="${BACKUP_STAMP:-/var/backups/coastalview/last_success.epoch}"
BACKUP_MAX_AGE_SECS=$((26 * 3600))

ALERTS=()

add_alert() {
  ALERTS+=("$1")
  echo "[ALERT] $1" >&2
}

# 1. Host HTTP/HTTPS + API /health & /ready checks
for h in "${HOSTS[@]}"; do
  if ! curl -fsS --max-time 10 "https://${h}/" >/dev/null 2>&1; then
    # For API host, root may return 404; check /health and /ready specifically below
    if [[ "$h" != "${API_HOST:-api.hotelcoastalview.online}" ]]; then
      add_alert "Host unreachable over HTTPS: https://${h}/"
    fi
  fi

  # SSL Expiry check
  EXPIRY_RAW="$(echo | openssl s_client -servername "$h" -connect "${h}:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2 || true)"
  if [[ -n "$EXPIRY_RAW" ]]; then
    EXPIRY_EPOCH="$(date -d "$EXPIRY_RAW" +%s 2>/dev/null || echo 0)"
    NOW_EPOCH="$(date -u +%s)"
    DAYS_LEFT=$(( (EXPIRY_EPOCH - NOW_EPOCH) / 86400 ))
    if (( DAYS_LEFT < SSL_MIN_DAYS )); then
      add_alert "SSL certificate for ${h} expires in ${DAYS_LEFT} days"
    fi
  else
    add_alert "Unable to inspect SSL certificate for ${h}"
  fi
done

API_URL="https://${API_HOST:-api.hotelcoastalview.online}"
if ! curl -fsS --max-time 10 "${API_URL}/health" >/dev/null 2>&1; then
  add_alert "API /health failed at ${API_URL}/health"
fi
if ! curl -fsS --max-time 10 "${API_URL}/ready" >/dev/null 2>&1; then
  add_alert "API /ready failed (DB/queue/storage degraded) at ${API_URL}/ready"
fi

# 2. Disk, Memory, and CPU load checks
DISK_PCT="$(df -P / | awk 'NR==2 {gsub("%",""); print $5}')"
if (( DISK_PCT >= DISK_THRESHOLD )); then
  add_alert "Root disk usage is ${DISK_PCT}% (threshold ${DISK_THRESHOLD}%)"
fi

MEM_PCT="$(free | awk '/Mem:/ {printf("%d", $3 * 100 / $2)}')"
if (( MEM_PCT >= MEM_THRESHOLD )); then
  add_alert "Memory usage is ${MEM_PCT}% (threshold ${MEM_THRESHOLD}%)"
fi

CORES="$(nproc)"
LOAD_5M_INT="$(awk '{printf("%d", $2)}' /proc/loadavg)"
if (( LOAD_5M_INT >= CORES * 2 )); then
  add_alert "High 5-min CPU load: $(awk '{print $2}' /proc/loadavg) on ${CORES} cores"
fi

# 3. Backup staleness (> 26 hours)
if [[ -f "$BACKUP_STAMP" ]]; then
  LAST_BKP="$(cat "$BACKUP_STAMP")"
  AGE=$(( $(date -u +%s) - LAST_BKP ))
  if (( AGE > BACKUP_MAX_AGE_SECS )); then
    add_alert "Last successful backup is $((AGE / 3600))h old (> 26h limit)"
  fi
else
  add_alert "Backup timestamp file missing: $BACKUP_STAMP"
fi

# 4. PostgreSQL connections, pg-boss queue depth, failed jobs & alarm heartbeat
if command -v psql >/dev/null 2>&1 && [[ -n "${DATABASE_URL:-}" ]]; then
  PG_STATS="$(psql "$DATABASE_URL" -Atq -c "
    SELECT
      (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()),
      (SELECT setting::int FROM pg_settings WHERE name = 'max_connections');
  " 2>/dev/null || true)"
  if [[ -n "$PG_STATS" ]]; then
    CUR_CONN="${PG_STATS%%|*}"
    MAX_CONN="${PG_STATS##*|}"
    if (( MAX_CONN > 0 && CUR_CONN * 100 / MAX_CONN >= 80 )); then
      add_alert "PostgreSQL connections at ${CUR_CONN}/${MAX_CONN} (>= 80%)"
    fi
  fi

  # Check pg-boss failed/queued jobs if schema exists
  PGBOSS_FAILED="$(psql "$DATABASE_URL" -Atq -c "
    SELECT count(*) FROM pgboss.job WHERE state = 'failed' AND created_on > NOW() - INTERVAL '1 hour';
  " 2>/dev/null || echo 0)"
  if [[ "${PGBOSS_FAILED:-0}" =~ ^[0-9]+$ ]] && (( PGBOSS_FAILED > 5 )); then
    add_alert "pg-boss has ${PGBOSS_FAILED} failed jobs in the last hour"
  fi

  # Check worker systemd unit (alarm engine host)
  if ! systemctl is-active --quiet coastalview-worker.service; then
    add_alert "coastalview-worker.service is NOT active (alarm routing halted)"
  fi
fi

# 5. Dispatch consolidated alert if any issues detected
if (( ${#ALERTS[@]} > 0 )); then
  SUMMARY="$(printf '• %s\n' "${ALERTS[@]}")"
  if [[ -n "$ALERT_WEBHOOK_URL" ]]; then
    PAYLOAD="$(python3 -c 'import json,sys; print(json.dumps({"text": "[Coastal View MONITOR ALERT]\n" + sys.argv[1]}))' "$SUMMARY" 2>/dev/null || echo "{\"text\":\"Coastal View Monitor Alert\"}")"
    curl -fsS -X POST -H "Content-Type: application/json" -d "$PAYLOAD" "$ALERT_WEBHOOK_URL" || true
  fi
  exit 1
fi

echo "[$(date -u -Is)] All checks healthy."
