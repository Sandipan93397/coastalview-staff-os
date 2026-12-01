#!/usr/bin/env bash
# Idempotent Ubuntu 24.04 LTS Hostinger VPS Hardening & Base Setup for Coastal View OS
# Run as root on the fresh VPS:
#   sudo bash scripts/server-setup.sh [--ssh-pubkey "ssh-ed25519 AAAA..."] [--admin-cidr "1.2.3.4/32"]
#
# This script prints EVERY planned change and asks for confirmation before applying anything.
# It NEVER stores, prints, or asks for passwords or private keys.

set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Error: Run this script as root (sudo bash scripts/server-setup.sh)." >&2
  exit 1
fi

SSH_PUBKEY=""
ADMIN_CIDR=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --ssh-pubkey)
      SSH_PUBKEY="$2"
      shift 2
      ;;
    --admin-cidr)
      ADMIN_CIDR="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

echo "=================================================================="
echo " Coastal View OS — Ubuntu 24.04 VPS Setup Plan (Idempotent)"
echo "=================================================================="
echo "Planned changes:"
echo "  1. Create non-root 'deploy' user (sudo for service reloads/deploys) and 'coastalview' service user (nologin)."
echo "  2. Configure SSH key-only login for 'deploy' (copying root's authorized_keys or --ssh-pubkey)."
echo "  3. Harden /etc/ssh/sshd_config.d/99-coastalview.conf: disable root login & password authentication."
if [[ -n "$ADMIN_CIDR" ]]; then
  echo "  4. Configure UFW firewall: allow 22/tcp ONLY from ${ADMIN_CIDR}, allow 80/tcp, 443/tcp."
else
  echo "  4. Configure UFW firewall: allow 22/tcp (rate-limited), 80/tcp, 443/tcp."
fi
echo "  5. Enable fail2ban (sshd + nginx-http-auth jails) and unattended-upgrades."
echo "  6. Create 2G swapfile (/swapfile) if not already present."
echo "  7. Set system timezone to UTC and enable chrony time synchronization."
echo "  8. Create /opt/coastalview/{releases,shared}, /var/lib/coastalview/uploads, /etc/coastalview (0750), /var/log/coastalview."
echo "  9. Install logrotate rule /etc/logrotate.d/coastalview."
echo "=================================================================="
echo ""
read -r -p "Apply these changes to this server? [y/N] " CONFIRM
if [[ ! "$CONFIRM" =~ ^[Yy]$ ]]; then
  echo "No changes made. Exiting."
  exit 0
fi

export DEBIAN_FRONTEND=noninteractive

echo "[1/9] Updating apt cache and installing base security/ops packages..."
apt-get update -qq
apt-get install -y -qq ufw fail2ban unattended-upgrades apt-listchanges chrony logrotate curl jq zstd openssl

echo "[2/9] Creating 'deploy' and 'coastalview' users (idempotent)..."
if ! id -u deploy >/dev/null 2>&1; then
  useradd -m -s /bin/bash -G sudo deploy
fi
if ! id -u coastalview >/dev/null 2>&1; then
  useradd -r -s /usr/sbin/nologin -d /opt/coastalview coastalview
fi

echo "[3/9] Installing SSH authorized_keys for 'deploy'..."
DEPLOY_SSH_DIR="/home/deploy/.ssh"
mkdir -p "$DEPLOY_SSH_DIR"
chmod 700 "$DEPLOY_SSH_DIR"
if [[ -n "$SSH_PUBKEY" ]]; then
  grep -qxF "$SSH_PUBKEY" "${DEPLOY_SSH_DIR}/authorized_keys" 2>/dev/null || echo "$SSH_PUBKEY" >> "${DEPLOY_SSH_DIR}/authorized_keys"
elif [[ -f /root/.ssh/authorized_keys ]]; then
  cp -n /root/.ssh/authorized_keys "${DEPLOY_SSH_DIR}/authorized_keys" || true
fi
if [[ ! -s "${DEPLOY_SSH_DIR}/authorized_keys" ]]; then
  echo "ERROR: ${DEPLOY_SSH_DIR}/authorized_keys is empty! Refusing to disable root/password SSH login to prevent lockout." >&2
  exit 1
fi
chmod 600 "${DEPLOY_SSH_DIR}/authorized_keys"
chown -R deploy:deploy "$DEPLOY_SSH_DIR"

echo "[4/9] Hardening SSH (key-only, no root login, no password auth)..."
cat > /etc/ssh/sshd_config.d/99-coastalview.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
PermitEmptyPasswords no
X11Forwarding no
MaxAuthTries 4
EOF
sshd -t
systemctl reload ssh || systemctl reload sshd

echo "[5/9] Configuring UFW firewall..."
ufw --force reset
ufw default deny incoming
ufw default allow outgoing
if [[ -n "$ADMIN_CIDR" ]]; then
  ufw allow from "$ADMIN_CIDR" to any port 22 proto tcp
else
  ufw limit 22/tcp
fi
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "[6/9] Configuring fail2ban and unattended-upgrades..."
cat > /etc/fail2ban/jail.d/coastalview.local <<'EOF'
[sshd]
enabled = true
maxretry = 5
bantime = 1h
findtime = 10m
EOF
systemctl enable --now fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades || true

echo "[7/9] Ensuring 2G swapfile..."
if ! swapon --show | grep -q '/swapfile'; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "[8/9] Setting timezone to UTC and enabling chrony..."
timedatectl set-timezone UTC
systemctl enable --now chrony

echo "[9/9] Creating application directories and logrotate config..."
mkdir -p /opt/coastalview/releases /opt/coastalview/shared /var/lib/coastalview/uploads /var/log/coastalview /var/backups/coastalview
chown -R deploy:coastalview /opt/coastalview
chown -R coastalview:coastalview /var/lib/coastalview /var/log/coastalview
chmod 750 /var/lib/coastalview /var/lib/coastalview/uploads

mkdir -p /etc/coastalview
chown root:coastalview /etc/coastalview
chmod 750 /etc/coastalview

cat > /etc/logrotate.d/coastalview <<'EOF'
/var/log/coastalview/*.log {
  daily
  rotate 30
  compress
  delaycompress
  missingok
  notifempty
  create 0640 coastalview coastalview
}
EOF

echo ""
echo "Setup complete! Log out of root and reconnect as 'deploy@<VPS_IP>'."
