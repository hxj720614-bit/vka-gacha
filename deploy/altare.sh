#!/usr/bin/env bash
#
# altare.sh —— Altare 沙盒专用部署（没有 systemd，不能走 systemctl）
#
# 用法（在沙盒里，root）：
#   bash altare.sh              # 用 8080 端口起 nginx
#   bash altare.sh 9000         # 换端口
#
# 起来之后要在 Altare 控制台把 8080 加进 Network 并绑一个 HTTPS 名字。
#
set -euo pipefail

PORT="${1:-8080}"
ROOT=/root/vka
CONF=/root/vka/nginx.conf
PIDF=/tmp/vka-nginx.pid

say() { printf '\n\033[1;36m▸ %s\033[0m\n' "$1"; }

# ── 1. 装 nginx ──────────────────────────────────────────────
say "安装 nginx"
if ! command -v nginx >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq nginx-light 2>/dev/null || apt-get install -y -qq nginx
fi
nginx -v 2>&1

# ── 2. 站点目录 ──────────────────────────────────────────────
mkdir -p "$ROOT/data"
if [ ! -f "$ROOT/index.html" ]; then
  cat > "$ROOT/index.html" <<'HTML'
<!doctype html><meta charset="utf-8"><title>vka</title>
<body style="font-family:system-ui;padding:40px">
<h1>目录就绪</h1>
<p>把 index.html 和 data/songs.js 传进 /root/vka/ 即可。</p>
HTML
fi

# ── 3. 独立配置（不碰系统默认配置，因为压根没有 systemd 管它）──
say "写 nginx 配置（监听 0.0.0.0:$PORT）"
cat > "$CONF" <<NGINX
worker_processes 1;
pid $PIDF;
error_log /tmp/vka-nginx-error.log warn;

events { worker_connections 512; }

http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    access_log /tmp/vka-nginx-access.log;

    sendfile on;
    gzip on;
    gzip_comp_level 6;
    gzip_min_length 1024;
    gzip_types text/html text/css text/javascript application/javascript application/json image/svg+xml;

    server {
        listen ${PORT};
        server_name _;
        root $ROOT;
        index index.html;

        location = /index.html {
            add_header Cache-Control "public, max-age=0, must-revalidate";
            try_files \$uri =404;
        }
        location /data/ {
            add_header Cache-Control "public, max-age=300, must-revalidate";
            try_files \$uri =404;
        }
        location / {
            try_files \$uri \$uri/ =404;
        }
        add_header X-Content-Type-Options "nosniff" always;
    }
}
NGINX

nginx -t -c "$CONF"

# ── 4. 起服务（沙盒里只能这样，重启沙盒后要重跑一遍）──────────
if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then
  say "已有实例在跑，平滑重载"
  nginx -s reload -c "$CONF"
else
  say "启动 nginx"
  nginx -c "$CONF"
fi

sleep 1
if curl -fsS --max-time 4 "http://127.0.0.1:$PORT/" >/dev/null 2>&1; then
  echo "✅ 本机自测通过"
else
  echo "⚠️ 本机 curl 没通，看 /tmp/vka-nginx-error.log"
fi

# ── 5. 说明 ─────────────────────────────────────────────────
say "下一步（Altare 控制台里操作）"
cat <<TXT
1. 打开这个沙盒的 Network 页，加端口 $PORT
   （Always Free 只有 1 个端口名额，SSH 占着主端口，加端口要花 11.25 bolts；
    不想花就走 Cloudflare 隧道，见下面第 3 条）
2. 在同一个页面给它绑一个 HTTPS 名字，形如 vka.xxx.go.altare.global
3. 不想开端口 / 不想花 bolts → 用隧道，完全不出网也行：
     curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /usr/local/bin/cloudflared
     chmod +x /usr/local/bin/cloudflared
     cloudflared tunnel login
   然后 nginx 只监听 127.0.0.1:$PORT，隧道指到它。

注意：这个沙盒没有 systemd，**每次重启沙盒后要重跑本脚本**。
TXT
