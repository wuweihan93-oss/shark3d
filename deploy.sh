#!/usr/bin/env bash
# Shark3D 一键部署（腾讯云 Ubuntu，前后端分离结构）
# 用法：先改下面三行，再 sudo bash deploy.sh
set -e

# ===== 改这里 =====
TRELLIS_URL="https://你的隧道地址"        # TRELLIS 服务地址，如 pinggy 隧道
TRELLIS_KEY="填你的API_KEY"              # TRELLIS 服务的 Key
OWNER_PASSWORD="填你自设的登录密码"       # 所有者登录密码，至少8位
# ==================

if [[ "$TRELLIS_URL" == *"你的"* || "$TRELLIS_KEY" == 填* || "$OWNER_PASSWORD" == 填* ]]; then
  echo "请先编辑 deploy.sh 顶部三行：TRELLIS_URL / TRELLIS_KEY / OWNER_PASSWORD"
  exit 1
fi

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR=/opt/shark3d
mkdir -p "$APP_DIR"
rm -rf "$APP_DIR/frontend" "$APP_DIR/backend"
cp -r "$SRC_DIR/frontend" "$SRC_DIR/backend" "$APP_DIR/"

apt-get update -qq
apt-get install -y -qq python3 python3-pip >/dev/null
pip3 install -q --break-system-packages -r "$APP_DIR/backend/requirements.txt" || \
pip3 install -q -r "$APP_DIR/backend/requirements.txt"

cat > /etc/systemd/system/shark3d.service <<EOF
[Unit]
Description=Shark3D
After=network.target

[Service]
WorkingDirectory=$APP_DIR
Environment=TRELLIS_URL=$TRELLIS_URL
Environment=TRELLIS_KEY=$TRELLIS_KEY
Environment=OWNER_PASSWORD=$OWNER_PASSWORD
Environment=PORT=8899
ExecStart=/usr/bin/python3 $APP_DIR/backend/main.py
Restart=always
User=root

[Install]
WantedBy=multi-user.target
EOF
chmod 600 /etc/systemd/system/shark3d.service

systemctl daemon-reload
systemctl enable --now shark3d
sleep 2
systemctl --no-pager status shark3d | head -5

IP=$(curl -s --max-time 5 ifconfig.me || hostname -I | awk '{print $1}')
echo ""
echo "部署完成！浏览器打开: http://$IP:8899"
echo "记得在腾讯云控制台安全组放行 8899 端口（入站 TCP）。"
echo "改配置后重跑本脚本即可；看日志: journalctl -u shark3d -f"
