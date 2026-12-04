# Deploy DANQUERE ke VPS

## Langkah-langkah

### 1. Set ENV di VPS
SSH ke VPS dulu:
```bash
ssh root@38.45.72.89
```

Set environment variable yang dibutuhkan:
```bash
# Di dalam VPS
export SESSION_SECRET="isi-dengan-secret-panjang-dan-random"

# Atau buat file .env di /var/www/danquere/.env:
echo 'SESSION_SECRET=isi-dengan-secret-panjang-dan-random' > /var/www/danquere/.env
```

### 2. Upload file dari lokal
```bash
# Dari komputer/Replit Shell
bash deploy/upload-and-deploy.sh
```

Atau manual via SCP:
```bash
scp -r ./* root@38.45.72.89:/var/www/danquere/
```

### 3. Jalankan setup di VPS
```bash
# Di dalam VPS
bash /var/www/danquere/deploy/setup-vps.sh
```

### 4. DNS
Pastikan DNS domain `danquere.cloud` sudah pointing ke `38.45.72.89`:
- Type: A
- Name: @
- Value: 38.45.72.89
- TTL: 300

- Type: A  
- Name: www
- Value: 38.45.72.89
- TTL: 300

### Perintah PM2 berguna
```bash
pm2 status           # cek status
pm2 logs danquere    # lihat log live
pm2 restart danquere # restart app
pm2 stop danquere    # stop app
```

### Nginx
```bash
nginx -t                  # test config
systemctl reload nginx    # reload nginx
cat /var/log/nginx/error.log   # lihat error
```
