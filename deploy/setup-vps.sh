#!/bin/bash
# ============================================================
# DANQUERE — VPS Setup Script
# Ubuntu 20.04 / 22.04 | PM2 + Nginx + SSL
# Usage: bash setup-vps.sh
# ============================================================

set -e

DOMAIN="danquere.cloud"
APP_DIR="/var/www/danquere"
APP_PORT=5000
NODE_VERSION=20

echo "=============================="
echo "  DANQUERE VPS Setup"
echo "  Domain: $DOMAIN"
echo "=============================="

# --- 1. Update system ---
echo "[1/9] Update system..."
apt-get update -y && apt-get upgrade -y

# --- 2. Install Node.js ---
echo "[2/9] Install Node.js $NODE_VERSION..."
curl -fsSL https://deb.nodesource.com/setup_${NODE_VERSION}.x | bash -
apt-get install -y nodejs

# --- 3. Install PM2 ---
echo "[3/9] Install PM2..."
npm install -g pm2

# --- 4. Install Nginx ---
echo "[4/9] Install Nginx..."
apt-get install -y nginx

# --- 5. Install Certbot (SSL) ---
echo "[5/9] Install Certbot..."
apt-get install -y certbot python3-certbot-nginx

# --- 6. Clone / copy app ---
echo "[6/9] Setup app directory..."
mkdir -p $APP_DIR

# Jika pakai Git:
# git clone https://github.com/YOURUSER/danquere.git $APP_DIR
# Jika upload manual via scp, pastikan file sudah ada di $APP_DIR

echo ">>> Pastikan file app sudah ada di $APP_DIR sebelum lanjut."
echo "    (Upload manual: scp -r ./* root@38.45.72.89:$APP_DIR)"
read -p "    Sudah upload? [y/N]: " confirm
[[ "$confirm" != "y" && "$confirm" != "Y" ]] && echo "Upload dulu, lalu jalankan ulang." && exit 1

cd $APP_DIR

# --- 7. Install dependencies ---
echo "[7/9] npm install..."
npm install --production

# --- 8. PM2 start ---
echo "[8/9] Start app dengan PM2..."
pm2 stop danquere 2>/dev/null || true
pm2 delete danquere 2>/dev/null || true
pm2 start server.js --name danquere --env production
pm2 save
pm2 startup systemd -u root --hp /root | tail -1 | bash

# --- 9. Nginx config ---
echo "[9/9] Setup Nginx..."
cat > /etc/nginx/sites-available/danquere <<EOF
server {
    listen 80;
    server_name $DOMAIN www.$DOMAIN;

    # Redirect www ke non-www
    if (\$host = www.$DOMAIN) {
        return 301 https://$DOMAIN\$request_uri;
    }

    location / {
        proxy_pass http://127.0.0.1:$APP_PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
        proxy_read_timeout 86400;
    }
}
EOF

ln -sf /etc/nginx/sites-available/danquere /etc/nginx/sites-enabled/danquere
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

# --- SSL ---
echo "=============================="
echo "  Setup SSL (Let's Encrypt)"
echo "=============================="
certbot --nginx -d $DOMAIN -d www.$DOMAIN --non-interactive --agree-tos -m admin@$DOMAIN
systemctl reload nginx

# --- Firewall ---
echo "Setup UFW firewall..."
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

echo ""
echo "=============================="
echo "  SELESAI!"
echo "  https://$DOMAIN"
echo "=============================="
pm2 status
