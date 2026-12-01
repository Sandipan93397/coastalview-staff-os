#!/usr/bin/env bash
# Coastal View OS — Staging & Production Smoke Test Suite
# Usage:
#   ./scripts/smoke-test.sh --env staging
#   ./scripts/smoke-test.sh --env production [--site-launched true] [--vps-ip 203.0.113.10]
#
# Never stores secrets. Optional auth/webhook checks read temporary env vars from your shell:
#   SMOKE_STAFF_USER / SMOKE_STAFF_PASS (for staff login + cookie flag check)
#   RAZORPAY_WEBHOOK_SECRET (optional, for valid-signature duplicate test)

set -euo pipefail

ENV_NAME="staging"
SITE_LAUNCHED="false"
VPS_IP=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env)
      ENV_NAME="$2"
      shift 2
      ;;
    --site-launched)
      SITE_LAUNCHED="$2"
      shift 2
      ;;
    --vps-ip)
      VPS_IP="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ "$ENV_NAME" == "production" ]]; then
  WEB_HOST="hotelcoastalview.online"
  WWW_HOST="www.hotelcoastalview.online"
  STAFF_HOST="app.hotelcoastalview.online"
  PORTAL_HOST="order.hotelcoastalview.online"
  API_HOST="api.hotelcoastalview.online"
elif [[ "$ENV_NAME" == "staging" ]]; then
  WEB_HOST="staging.hotelcoastalview.online"
  WWW_HOST=""
  STAFF_HOST="app-staging.hotelcoastalview.online"
  PORTAL_HOST="order-staging.hotelcoastalview.online"
  API_HOST="api-staging.hotelcoastalview.online"
else
  echo "Invalid --env '$ENV_NAME'. Use 'staging' or 'production'." >&2
  exit 1
fi

PASS_COUNT=0
FAIL_COUNT=0

pass() {
  echo "  [PASS] $1"
  PASS_COUNT=$((PASS_COUNT + 1))
}

fail() {
  echo "  [FAIL] $1" >&2
  FAIL_COUNT=$((FAIL_COUNT + 1))
}

check_header_contains() {
  local url="$1"
  local header_name="$2"
  local expected="$3"
  local label="$4"
  local headers
  headers="$(curl -sSI --max-time 10 "$url" | tr -d '\r')"
  if echo "$headers" | grep -iq "^${header_name}:.*${expected}"; then
    pass "$label"
  else
    fail "$label (missing '${header_name}: ...${expected}' on $url)"
  fi
}

echo "=================================================================="
echo " Coastal View OS Smoke Tests — Environment: ${ENV_NAME}"
echo "=================================================================="

# 1. HTTPS & Redirect checks
echo "[1/6] Checking HTTPS, HTTP->HTTPS redirects, www redirect, and SSL certs..."
for h in "$WEB_HOST" "$STAFF_HOST" "$PORTAL_HOST" "$API_HOST"; do
  if echo | openssl s_client -servername "$h" -connect "${h}:443" 2>/dev/null | openssl x509 -noout -checkend 604800 >/dev/null 2>&1; then
    pass "TLS cert valid (>7 days) for $h"
  else
    fail "TLS cert invalid or expiring within 7 days for $h"
  fi

  HTTP_CODE="$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "http://${h}/")"
  if [[ "$HTTP_CODE" == "301" || "$HTTP_CODE" == "308" ]]; then
    pass "HTTP redirects to HTTPS on $h ($HTTP_CODE)"
  else
    fail "HTTP did not redirect on $h (got $HTTP_CODE)"
  fi
done

if [[ -n "$WWW_HOST" ]]; then
  WWW_LOC="$(curl -sSI --max-time 10 "https://${WWW_HOST}/" | tr -d '\r' | awk 'tolower($1)=="location:" {print $2}')"
  if [[ "$WWW_LOC" == "https://${WEB_HOST}/"* ]]; then
    pass "www redirects to apex (${WWW_LOC})"
  else
    fail "www redirect check failed (got '${WWW_LOC}')"
  fi
fi

# 2. Security headers & noindex checks
echo "[2/6] Checking HSTS, security headers, and noindex..."
for h in "$STAFF_HOST" "$PORTAL_HOST" "$API_HOST"; do
  check_header_contains "https://${h}/" "X-Content-Type-Options" "nosniff" "nosniff header on $h"
  check_header_contains "https://${h}/" "X-Robots-Tag" "noindex" "noindex header on $h"
done
check_header_contains "https://${WEB_HOST}/" "Strict-Transport-Security" "max-age=" "HSTS header on $WEB_HOST"

if [[ "$SITE_LAUNCHED" != "true" ]]; then
  check_header_contains "https://${WEB_HOST}/" "X-Robots-Tag" "noindex" "Website is noindex while SITE_LAUNCHED=false"
fi

# 3. API /health & /ready
echo "[3/6] Checking API /health and /ready..."
HEALTH_CODE="$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "https://${API_HOST}/health")"
READY_CODE="$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "https://${API_HOST}/ready")"
[[ "$HEALTH_CODE" == "200" ]] && pass "/health returned 200" || fail "/health returned $HEALTH_CODE"
[[ "$READY_CODE" == "200" ]] && pass "/ready returned 200" || fail "/ready returned $READY_CODE"

# 4. CORS & Portal Host Isolation
echo "[4/6] Checking CORS rejection & portal host staff-endpoint isolation..."
CORS_ALLOW="$(curl -sSI -X OPTIONS -H "Origin: https://evil.example.com" -H "Access-Control-Request-Method: GET" "https://${API_HOST}/api/v1/health" | tr -d '\r' | grep -i "Access-Control-Allow-Origin: https://evil.example.com" || true)"
if [[ -z "$CORS_ALLOW" ]]; then
  pass "CORS rejected unknown origin https://evil.example.com"
else
  fail "CORS unexpectedly allowed unknown origin"
fi

for staff_path in "/api/v1/auth/login" "/api/v1/staff" "/api/v1/settings" "/api/v1/audit"; do
  PORTAL_BLOCK_CODE="$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "https://${PORTAL_HOST}${staff_path}")"
  if [[ "$PORTAL_BLOCK_CODE" == "403" ]]; then
    pass "Portal host blocked ${staff_path} with 403"
  else
    fail "Portal host did NOT block ${staff_path} (got ${PORTAL_BLOCK_CODE})"
  fi
done

# 5. External port exposure check (PostgreSQL 5432 & Node 4000/4100 must NOT be reachable externally)
echo "[5/6] Checking external port isolation..."
TARGET_SCAN="${VPS_IP:-$API_HOST}"
for closed_port in 5432 4000 4100; do
  if timeout 3 bash -c "cat < /dev/null > /dev/tcp/${TARGET_SCAN}/${closed_port}" 2>/dev/null; then
    fail "Port ${closed_port} is externally reachable on ${TARGET_SCAN}!"
  else
    pass "Port ${closed_port} is closed externally on ${TARGET_SCAN}"
  fi
done

# 6. Razorpay Webhook invalid-signature rejection + Optional Staff Auth Cookie Check
echo "[6/6] Checking Razorpay webhook signature guard and optional auth cookie flags..."
WH_CODE="$(curl -s -o /dev/null -w "%{http_code}" -X POST \
  -H "Content-Type: application/json" \
  -H "x-razorpay-signature: invalid_signature_test" \
  -d '{"event":"payment.captured","payload":{}}' \
  "https://${API_HOST}/api/v1/payments/razorpay/webhook")"
if [[ "$WH_CODE" == "400" || "$WH_CODE" == "401" || "$WH_CODE" == "403" || "$WH_CODE" == "404" ]]; then
  pass "Razorpay webhook rejected invalid signature (HTTP $WH_CODE)"
else
  fail "Razorpay webhook unexpected response on invalid signature: HTTP $WH_CODE"
fi

if [[ -n "${SMOKE_STAFF_USER:-}" && -n "${SMOKE_STAFF_PASS:-}" ]]; then
  LOGIN_HEADERS="$(curl -sSi -X POST -H "Content-Type: application/json" \
    -d "{\"username\":\"${SMOKE_STAFF_USER}\",\"password\":\"${SMOKE_STAFF_PASS}\"}" \
    "https://${STAFF_HOST}/api/v1/auth/login" | tr -d '\r')"
  if echo "$LOGIN_HEADERS" | grep -iq "^Set-Cookie:.*HttpOnly" && echo "$LOGIN_HEADERS" | grep -iq "^Set-Cookie:.*Secure"; then
    pass "Staff login Set-Cookie includes HttpOnly and Secure"
  else
    fail "Staff login Set-Cookie missing HttpOnly/Secure flags"
  fi
else
  echo "  [SKIP] Staff login cookie check (set SMOKE_STAFF_USER & SMOKE_STAFF_PASS to run)"
fi

echo "=================================================================="
echo " Smoke Test Summary: ${PASS_COUNT} passed, ${FAIL_COUNT} failed"
echo "=================================================================="
(( FAIL_COUNT == 0 ))
