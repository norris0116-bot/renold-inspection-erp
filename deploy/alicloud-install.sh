#!/usr/bin/env bash
set -euo pipefail

APP_NAME="inspection-erp"
APP_USER="inspectionerp"
APP_DIR="/opt/${APP_NAME}"
DATA_DIR="/var/lib/${APP_NAME}"
PORT="${PORT:-4175}"
SERVER_NAME="${SERVER_NAME:-_}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Please run as root: sudo bash deploy/alicloud-install.sh"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "==> Installing system packages"
if command -v apt-get >/dev/null 2>&1; then
  apt-get update
  apt-get install -y curl ca-certificates nginx rsync unzip
  if ! command -v node >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
  fi
elif command -v yum >/dev/null 2>&1; then
  yum install -y curl ca-certificates nginx rsync unzip
  if ! command -v node >/dev/null 2>&1; then
    curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
    yum install -y nodejs
  fi
else
  echo "Unsupported Linux distribution. Install Node.js 20+ and nginx manually, then rerun."
  exit 1
fi

echo "==> Creating service user and directories"
id -u "${APP_USER}" >/dev/null 2>&1 || useradd --system --home "${APP_DIR}" --shell /usr/sbin/nologin "${APP_USER}" || true
mkdir -p "${APP_DIR}" "${DATA_DIR}" "${APP_DIR}/data"

echo "==> Copying application files"
rsync -a --delete \
  --exclude "data/database.json" \
  --exclude "server.log" \
  --exclude "deploy" \
  "${SRC_DIR}/" "${APP_DIR}/"

if [[ -f "${SRC_DIR}/data/database.json" && ! -f "${DATA_DIR}/database.json" ]]; then
  cp "${SRC_DIR}/data/database.json" "${DATA_DIR}/database.json"
fi
if [[ ! -f "${DATA_DIR}/database.json" ]]; then
  mkdir -p "${APP_DIR}/data"
  node "${APP_DIR}/server.mjs" >/tmp/${APP_NAME}-seed.log 2>&1 &
  seed_pid=$!
  sleep 2
  kill "${seed_pid}" >/dev/null 2>&1 || true
  if [[ -f "${APP_DIR}/data/database.json" ]]; then
    mv "${APP_DIR}/data/database.json" "${DATA_DIR}/database.json"
  fi
fi

rm -rf "${APP_DIR}/data"
ln -s "${DATA_DIR}" "${APP_DIR}/data"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}" "${DATA_DIR}"

echo "==> Writing systemd service"
cat > "/etc/systemd/system/${APP_NAME}.service" <<SERVICE
[Unit]
Description=RENOLD Third-Party Inspection ERP
After=network.target

[Service]
Type=simple
User=${APP_USER}
WorkingDirectory=${APP_DIR}
Environment=HOST=127.0.0.1
Environment=PORT=${PORT}
ExecStart=$(command -v node) ${APP_DIR}/server.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
SERVICE

systemctl daemon-reload
systemctl enable "${APP_NAME}"
systemctl restart "${APP_NAME}"

echo "==> Writing nginx reverse proxy"
cat > "/etc/nginx/conf.d/${APP_NAME}.conf" <<NGINX
server {
    listen 80;
    server_name ${SERVER_NAME};

    client_max_body_size 50m;

    location / {
        proxy_pass http://127.0.0.1:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX

nginx -t
systemctl enable nginx
systemctl restart nginx

echo "==> Deployment complete"
echo "Service: systemctl status ${APP_NAME}"
echo "Logs: journalctl -u ${APP_NAME} -f"
echo "Local health: curl http://127.0.0.1:${PORT}/api/health"
