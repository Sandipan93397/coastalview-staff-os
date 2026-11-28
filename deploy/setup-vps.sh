#!/usr/bin/env bash
# ==============================================================================
# Coastal View OS — Hostinger Ubuntu VPS Automated Bootstrap Script
# Tested on Ubuntu 22.04 LTS / 24.04 LTS
# ==============================================================================

set -euo pipefail

echo "🌊 Starting Coastal View OS VPS Provisioning..."

# 1. Update and Upgrade System
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl wget git ufw fail2ban nginx certbot python3-certbot-nginx htop unzip

# 2. Configure 2GB Swap Memory (Crucial for 2GB/4GB RAM VPS instances)
if [ ! -f /swapfile ]; then
    echo "Creating 2GB swap file..."
    sudo fallocate -l 2G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
    echo "vm.swappiness=10" | sudo tee -a /etc/sysctl.conf
    sudo sysctl -p
fi

# 3. Install Docker Engine and Docker Compose Plugin
if ! command -v docker &> /dev/null; then
    echo "Installing Docker Engine..."
    curl -fsSL https://get.docker.com -o get-docker.sh
    sudo sh get-docker.sh
    sudo usermod -aG docker "$USER"
    rm get-docker.sh
fi

# 4. Configure UFW Firewall
echo "Hardening UFW Firewall..."
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow ssh
sudo ufw allow http
sudo ufw allow https
sudo ufw --force enable

# 5. Enable and Start Fail2ban
sudo systemctl enable fail2ban
sudo systemctl start fail2ban

# 6. Configure Nginx Reverse Proxy
echo "Setting up Nginx configuration..."
sudo cp deploy/nginx.conf /etc/nginx/sites-available/coastalview.conf
sudo ln -sf /etc/nginx/sites-available/coastalview.conf /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

# 7. Configure Automated Nightly Backup Cron Job
echo "Installing automated nightly database backup cron job..."
CRON_JOB="0 2 * * * cd $(pwd) && npm run db:backup >> /var/log/coastal_backup.log 2>&1"
(crontab -l 2>/dev/null | grep -Fv "db:backup" ; echo "$CRON_JOB") | crontab -

echo "=============================================================================="
echo "✅ VPS Provisioning Complete!"
echo "Next Steps:"
echo " 1. Configure DNS A record pointing your domain to this VPS IP."
echo " 2. Obtain SSL: sudo certbot --nginx -d yourdomain.com"
echo " 3. Copy .env.production.example to .env.production and fill in secrets."
echo " 4. Run: ./deploy/deploy.sh"
echo "=============================================================================="
