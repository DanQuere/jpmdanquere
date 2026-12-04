#!/bin/bash
# ============================================================
# DANQUERE — Deploy / SSH ke VPS
# Usage:
#   bash deploy.sh          → upload + restart app
#   bash deploy.sh ssh      → masuk terminal VPS
#   bash deploy.sh logs     → lihat log live
#   bash deploy.sh status   → cek status PM2
# ============================================================

VPS="38.45.72.89"
USER="root"
APP_DIR="/var/www/danquere"
KEY="$HOME/.ssh/danquere_vps"
KEY_SRC="$(dirname "$0")/.danquere_vps_key"

# ── Auto-setup SSH key ──────────────────────────────────────
setup_key() {
  if [ ! -f "$KEY" ] || [ ! -s "$KEY" ]; then
    echo "🔑 Setup SSH key..."
    mkdir -p "$HOME/.ssh"
    cp "$KEY_SRC" "$KEY"
    chmod 600 "$KEY"
    echo "✅ Key siap"
  fi
}

# ── Commands ────────────────────────────────────────────────
CMD="${1:-deploy}"

setup_key

case "$CMD" in
  deploy)
    echo "🚀 Upload file ke VPS..."
    rsync -az --progress \
      -e "ssh -i $KEY -o StrictHostKeyChecking=no" \
      --exclude='node_modules' \
      --exclude='sessions_store' \
      --exclude='DanquereSesi/' \
      --exclude='data/' \
      --exclude='.git' \
      --exclude='.local' \
      --exclude='.cache' \
      --exclude='.agents' \
      --exclude='attached_assets' \
      --exclude='*.log' \
      --exclude='.danquere_vps_key' \
      ./ $USER@$VPS:$APP_DIR/

    echo "♻️  Restart app..."
    ssh -i "$KEY" -o StrictHostKeyChecking=no $USER@$VPS "pm2 restart danquere && pm2 status"
    echo ""
    echo "✅ Deploy selesai → https://danquere.cloud"
    ;;

  ssh)
    echo "🔗 Connecting ke VPS..."
    ssh -i "$KEY" -o StrictHostKeyChecking=no $USER@$VPS
    ;;

  logs)
    echo "📋 Live logs (Ctrl+C untuk keluar)..."
    ssh -i "$KEY" -o StrictHostKeyChecking=no $USER@$VPS "pm2 logs danquere"
    ;;

  status)
    ssh -i "$KEY" -o StrictHostKeyChecking=no $USER@$VPS "pm2 status && echo '' && df -h / | tail -1 && free -h | grep Mem"
    ;;

  restart)
    ssh -i "$KEY" -o StrictHostKeyChecking=no $USER@$VPS "pm2 restart danquere && pm2 status"
    ;;

  *)
    echo "Perintah tidak dikenal: $CMD"
    echo "Gunakan: deploy | ssh | logs | status | restart"
    exit 1
    ;;
esac
