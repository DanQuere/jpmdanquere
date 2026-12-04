#!/bin/bash
# ============================================================
# Upload file ke VPS lalu deploy
# Jalankan dari komputer lokal (bukan dari VPS)
# Usage: bash upload-and-deploy.sh
# ============================================================

VPS_IP="38.45.72.89"
VPS_USER="root"
APP_DIR="/var/www/danquere"
LOCAL_DIR="."   # folder project lokal kamu

echo "Upload file ke VPS..."
# Upload semua file kecuali node_modules dan sessions
rsync -avz --progress \
  --exclude='node_modules' \
  --exclude='sessions_store' \
  --exclude='.git' \
  --exclude='deploy' \
  --exclude='attached_assets' \
  "$LOCAL_DIR/" "$VPS_USER@$VPS_IP:$APP_DIR/"

echo "npm install di VPS..."
ssh $VPS_USER@$VPS_IP "cd $APP_DIR && npm install --production"

echo "Restart PM2..."
ssh $VPS_USER@$VPS_IP "pm2 restart danquere || pm2 start $APP_DIR/server.js --name danquere && pm2 save"

echo "Done! Cek: https://danquere.cloud"
