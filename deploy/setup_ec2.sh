#!/usr/bin/env bash
# One-time setup of an Ubuntu 24.04 EC2 host for TaskOS (Docker Compose + Caddy HTTPS).
# Usage (on the server, from the taskos folder):  sudo DOMAIN=kuamar.shop bash deploy/setup_ec2.sh
set -euo pipefail
DOMAIN="${DOMAIN:?set DOMAIN, e.g. DOMAIN=kuamar.shop}"
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="${SUDO_USER:-ubuntu}"

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl gnupg git debian-keyring debian-archive-keyring apt-transport-https

# Docker Engine + Compose plugin (official apt repo)
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
usermod -aG docker "$APP_USER"

# Caddy (automatic Let's Encrypt HTTPS)
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

# Write-protect the public dashboard: browsing is open, anything that starts/changes work needs a login.
CRED_FILE=/etc/caddy/taskos_admin_password
if [ ! -f "$CRED_FILE" ]; then
  head -c 18 /dev/urandom | base64 | tr -d '/+=' > "$CRED_FILE"
  chmod 600 "$CRED_FILE"
fi
HASH="$(caddy hash-password --plaintext "$(cat "$CRED_FILE")")"
sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__HASH__|$HASH|g" "$APP_DIR/deploy/Caddyfile.tmpl" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl enable caddy
systemctl reload caddy || systemctl restart caddy

# App data lives next to the code; compose mounts it at the same absolute path.
mkdir -p "$APP_DIR/data"
[ -f "$APP_DIR/.env" ] || cp "$APP_DIR/.env.example" "$APP_DIR/.env"
grep -q "^TASKOS_HOST_DATA=" "$APP_DIR/.env" || echo "TASKOS_HOST_DATA=$APP_DIR/data" >> "$APP_DIR/.env"
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"
cd "$APP_DIR"
docker compose up -d --build
echo "TaskOS is starting on https://$DOMAIN  (admin user: admin, password in $CRED_FILE)"
