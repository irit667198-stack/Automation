#!/usr/bin/env bash
set -euo pipefail

# Safe, strictly validated Nginx + Let's Encrypt SSL provisioning script
# Usage: sudo /usr/local/sbin/office-automation-ssl <domain> <email>

DOMAIN="${1:-}"
EMAIL="${2:-}"
APP_PORT="${APP_PORT:-3000}"
NGINX_SITE_NAME="office-automation"
SITE_AVAILABLE="/etc/nginx/sites-available/${NGINX_SITE_NAME}"
SITE_ENABLED="/etc/nginx/sites-enabled/${NGINX_SITE_NAME}"
ACME_ROOT="/var/www/html"
BACKUP_FILE=""

if [[ ! "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]]; then
  echo "ERROR: Invalid domain format: $DOMAIN" >&2
  exit 1
fi

if [[ ! "$EMAIL" =~ ^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$ ]]; then
  echo "ERROR: Invalid email format: $EMAIL" >&2
  exit 1
fi

if [[ "$EUID" -ne 0 ]]; then
  echo "ERROR: This script must be run with root/sudo privileges." >&2
  exit 1
fi

if ! command -v nginx >/dev/null 2>&1; then
  echo "ERROR: nginx is not installed on this server." >&2
  exit 1
fi

if ! command -v certbot >/dev/null 2>&1; then
  echo "ERROR: certbot is not installed. Run: sudo apt update && sudo apt install -y certbot python3-certbot-nginx" >&2
  exit 1
fi

if [[ ! "$APP_PORT" =~ ^[0-9]{2,5}$ ]]; then
  APP_PORT="3000"
fi

mkdir -p "${ACME_ROOT}/.well-known/acme-challenge"

# Backup previous config if present
if [[ -f "$SITE_AVAILABLE" ]]; then
  BACKUP_FILE="${SITE_AVAILABLE}.bak.$(date +%s)"
  cp "$SITE_AVAILABLE" "$BACKUP_FILE"
fi

cat > "$SITE_AVAILABLE" <<EOF
server {
    listen 80;
    server_name ${DOMAIN};

    client_max_body_size 25M;

    location ^~ /.well-known/acme-challenge/ {
        root ${ACME_ROOT};
        default_type "text/plain";
        allow all;
    }

    location / {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
    }
}
EOF

ln -sf "$SITE_AVAILABLE" "$SITE_ENABLED"

if ! nginx -t; then
  echo "ERROR: nginx config test failed; restoring previous config." >&2
  if [[ -n "$BACKUP_FILE" && -f "$BACKUP_FILE" ]]; then
    mv "$BACKUP_FILE" "$SITE_AVAILABLE"
  fi
  exit 1
fi

systemctl reload nginx

echo "[INFO] Requesting/updating Let's Encrypt certificate for ${DOMAIN}..."
certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --email "$EMAIL" --redirect

# Keep .env APP_BASE_URL synced if project exists on standard path
ENV_FILE="/var/www/office-automation/.env"
if [[ -f "$ENV_FILE" ]]; then
  if grep -q '^APP_BASE_URL=' "$ENV_FILE"; then
    sed -i "s|^APP_BASE_URL=.*|APP_BASE_URL=https://${DOMAIN}|" "$ENV_FILE"
  else
    printf '\nAPP_BASE_URL=https://%s\n' "$DOMAIN" >> "$ENV_FILE"
  fi
fi

nginx -t
systemctl reload nginx
systemctl enable --now certbot.timer >/dev/null 2>&1 || true

echo "OK: HTTPS and Nginx configured successfully for https://${DOMAIN}"
