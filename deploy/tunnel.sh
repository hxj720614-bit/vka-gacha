#!/usr/bin/env bash
#
# tunnel.sh —— 用 Cloudflare Tunnel 把本机上的站暴露出去
#
# 什么时候用它：
#   · 国内轻量服务器没备案，80/443 直接被拦
#   · 机器只有内网 IP，或者服务商 NAT 了端口
#   · 不想在防火墙上开任何入站端口
#   · 想要自动 HTTPS + 免费 CDN
#
# 前提：
#   · 一个域名，托管在 Cloudflare（NS 已经指过去）
#   · 机器能出网（能访问 443）
#
# 用法：
#   bash tunnel.sh ka.你的域名.com
#
# 它会：
#   1. 装 cloudflared
#   2. 交互式让你浏览器登录 Cloudflare（只需一次）
#   3. 建隧道、绑域名、装成系统服务
#   4. 让 nginx 只监听 127.0.0.1:8080，公网不暴露任何端口
#
set -euo pipefail

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  echo "用法: bash tunnel.sh 你的域名（例如 ka.example.com）"
  exit 1
fi

ROOT=/var/www/vka
TUNNEL=vka
PORT=8080

say() { printf '\n\033[1;36m▶ %s\033[0m\n' "$1"; }

# ── 1. 让 nginx 只在本机监听 ──────────────────────────────────
say "把站点挪到 127.0.0.1:$PORT（公网不再直连）"
if [ -d /etc/nginx/sites-available ]; then
  CONF=/etc/nginx/sites-available/vka
else
  CONF=/etc/nginx/conf.d/vka.conf
fi

if [ ! -f "$CONF" ]; then
  echo "没找到 nginx 配置（$CONF）。先跑 deploy.sh，或自己装好 nginx。"
  exit 1
fi

# 用 8080 监听本机，server_name 换成隧道域名
python3 - "$CONF" "$DOMAIN" "$PORT" <<'PY'
import re, sys
path, domain, port = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(path, encoding='utf-8').read()
s = re.sub(r'listen\s+\[::\]:80;', '', s)
s = re.sub(r'listen\s+80;', 'listen 127.0.0.1:%s;' % port, s)
s = re.sub(r'server_name\s+[^;]+;', 'server_name %s;' % domain, s)
open(path, 'w', encoding='utf-8').write(s)
print('已改：', path)
PY

nginx -t && systemctl reload nginx

# ── 2. 装 cloudflared ───────────────────────────────────────
say "安装 cloudflared"
ARCH=$(uname -m)
case "$ARCH" in
  x86_64|amd64) CF=cloudflared-linux-amd64 ;;
  aarch64|arm64) CF=cloudflared-linux-arm64 ;;
  armv7l) CF=cloudflared-linux-arm ;;
  *) echo "不支持的架构：$ARCH"; exit 1 ;;
esac

if ! command -v cloudflared >/dev/null 2>&1; then
  curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/$CF" -o /usr/local/bin/cloudflared
  chmod +x /usr/local/bin/cloudflared
fi
cloudflared --version

# ── 3. 登录 + 建隧道 ────────────────────────────────────────
if [ ! -f "$HOME/.cloudflared/cert.pem" ]; then
  say "浏览器登录 Cloudflare（会打印一个链接，复制到本地浏览器打开并选你的域名）"
  cloudflared tunnel login
fi

if ! cloudflared tunnel list 2>/dev/null | grep -q " $TUNNEL "; then
  say "创建隧道 $TUNNEL"
  cloudflared tunnel create "$TUNNEL"
fi

TUNNEL_ID=$(cloudflared tunnel list | awk -v n="$TUNNEL" '$2==n {print $1; exit}')
if [ -z "$TUNNEL_ID" ]; then
  echo "拿不到隧道 ID，手动看一眼：cloudflared tunnel list"
  exit 1
fi
echo "隧道 ID: $TUNNEL_ID"

say "把 $DOMAIN 接到隧道上"
cloudflared tunnel route dns "$TUNNEL" "$DOMAIN" || true

# ── 4. 配置 ─────────────────────────────────────────────────
mkdir -p /etc/cloudflared
cat > /etc/cloudflared/config.yml <<YML
tunnel: $TUNNEL_ID
credentials-file: /root/.cloudflared/$TUNNEL_ID.json
ingress:
  - hostname: $DOMAIN
    service: http://127.0.0.1:$PORT
  - service: http_status:404
YML

say "装成系统服务"
cloudflared service install
systemctl enable --now cloudflared
sleep 2
systemctl --no-pager --lines=5 status cloudflared || true

say "完成"
echo "  访问地址 : https://$DOMAIN/"
echo "  站点目录 : $ROOT"
echo ""
echo "特点：不用备案、不开任何入站端口、证书由 Cloudflare 自动签。"
echo "注意：Cloudflare 免费版单文件上限 25MB，我们的 songs.js 只有 709KB，没问题。"
