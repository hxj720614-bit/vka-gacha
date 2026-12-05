#!/usr/bin/env bash
#
# deploy.sh —— 在一台干净的 Debian / Ubuntu / CentOS / Alma 上把这个站跑起来
#
# 用法（在 VPS 上，root 或 sudo）：
#   bash deploy.sh                    # 只开 80，用 IP 访问
#   bash deploy.sh ka.example.com     # 顺带签 HTTPS 证书
#
# 做完之后把文件传到 /var/www/vka/ 就完事：
#   index.html
#   data/songs.js
#
set -euo pipefail

DOMAIN="${1:-}"
ROOT=/var/www/vka
SITE=vka

say() { printf '\n\033[1;36m▶ %s\033[0m\n' "$1"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$1"; }

# ── 1. 装 nginx ──────────────────────────────────────────────
say "安装 nginx + certbot"
if command -v apt-get >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq nginx certbot python3-certbot-nginx curl ca-certificates
elif command -v dnf >/dev/null 2>&1; then
  dnf install -y -q nginx certbot python3-certbot-nginx curl ca-certificates
  systemctl enable --now nginx
elif command -v yum >/dev/null 2>&1; then
  yum install -y -q epel-release || true
  yum install -y -q nginx certbot python3-certbot-nginx curl ca-certificates
  systemctl enable --now nginx
else
  warn "没识别出包管理器，请手动装 nginx 后重跑"
  exit 1
fi

# ── 2. 目录 ──────────────────────────────────────────────────
say "创建站点目录 $ROOT"
mkdir -p "$ROOT/data"

# 占位文件，避免 nginx 因为目录空而 403
if [ ! -f "$ROOT/index.html" ]; then
  cat > "$ROOT/index.html" <<'HTML'
<!doctype html><meta charset="utf-8"><title>vka</title>
<body style="font-family:system-ui;padding:40px">
<h1>目录已就绪</h1>
<p>把 index.html 和 data/songs.js 传上来就生效。</p>
<p>Windows 端：<code>powershell -File upload.ps1 -Host 你的IP</code></p>
HTML
fi

chown -R www-data:www-data "$ROOT" 2>/dev/null || chown -R nginx:nginx "$ROOT" 2>/dev/null || true
chmod -R a+rX "$ROOT"

# ── 3. nginx 配置 ────────────────────────────────────────────
say "写 nginx 配置"
if [ -d /etc/nginx/sites-available ]; then
  CONF=/etc/nginx/sites-available/$SITE
  LINK=/etc/nginx/sites-enabled/$SITE
else
  CONF=/etc/nginx/conf.d/$SITE.conf
  LINK=""
fi

cat > "$CONF" <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN:-_};

    root $ROOT;
    index index.html;

    # 静态站三件套：gzip / 缓存 / 安全头
    gzip on;
    gzip_comp_level 6;
    gzip_min_length 1024;
    gzip_types text/html text/css text/javascript application/javascript application/json image/svg+xml;

    # index.html 不缓存，保证改完立刻生效
    location = /index.html {
        add_header Cache-Control "public, max-age=0, must-revalidate";
        try_files \$uri =404;
    }

    # 曲库数据：缓存 5 分钟，别让访客啃旧数据
    location /data/ {
        add_header Cache-Control "public, max-age=300, must-revalidate";
        try_files \$uri =404;
    }

    location / {
        try_files \$uri \$uri/ =404;
    }

    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer-when-downgrade" always;
}
NGINX

if [ -n "$LINK" ]; then
  ln -sf "$CONF" "$LINK"
  if [ -e /etc/nginx/sites-enabled/default ]; then
    rm -f /etc/nginx/sites-enabled/default
  fi
fi

nginx -t
systemctl reload nginx 2>/dev/null || systemctl restart nginx

# ── 4. 防火墙（有就放行） ────────────────────────────────────
say "放行 80/443"
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
  echo "ufw 已放行"
elif command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  firewall-cmd --permanent --add-service=http >/dev/null 2>&1 || true
  firewall-cmd --permanent --add-service=https >/dev/null 2>&1 || true
  firewall-cmd --reload >/dev/null 2>&1 || true
  echo "firewalld 已放行"
else
  echo "没检测到活动防火墙，跳过"
fi

# ── 5. HTTPS ────────────────────────────────────────────────
if [ -n "$DOMAIN" ]; then
  say "给 $DOMAIN 签证书"
  if certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect; then
    echo "HTTPS 已开，自动续期由 certbot.timer 负责"
  else
    warn "证书没签成：域名必须已经解析到本机公网 IP，且 80 端口要能从外网访问"
  fi
else
  warn "没给域名，只跑 HTTP。有域名时重跑：bash deploy.sh ka.example.com"
fi

# ── 6. 收尾 ──────────────────────────────────────────────────
IP=$(curl -s --max-time 5 https://api.ipify.org || echo "本机IP")
say "完成"
echo "  站点目录 : $ROOT"
echo "  访问地址 : http://${DOMAIN:-$IP}/"
echo ""
echo "接下来在本地 Windows 跑："
echo "  powershell -ExecutionPolicy Bypass -File upload.ps1 -Host ${DOMAIN:-$IP}"
echo ""
echo "传完刷新页面就能看到站。改数据只传 data/songs.js 就行。"
