# upload.ps1 —— 从 Windows 把站点传到 VPS（只传运行时要的两个文件）
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File upload.ps1 -Host 1.2.3.4
#   powershell -ExecutionPolicy Bypass -File upload.ps1 -Host ka.example.com -User ubuntu -Key C:\Users\你\.ssh\id_ed25519
#   powershell -ExecutionPolicy Bypass -File upload.ps1 -Host 1.2.3.4 -All      # 连 songs.json / preview.png 一起传
#
param(
  [Parameter(Mandatory = $true)][string]$Host,
  [string]$User = 'root',
  [int]$Port = 22,
  [string]$Key = '',
  [string]$RemoteDir = '/var/www/vka',
  [switch]$All
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
Set-Location $root

if (-not (Get-Command scp -ErrorAction SilentlyContinue)) {
  throw "没找到 scp。Windows 10/11 自带 OpenSSH 客户端；没有就设置 → 应用 → 可选功能 → 添加「OpenSSH 客户端」。"
}

$files = @('index.html', 'data/songs.js')
if ($All) { $files += @('data/songs.json', 'preview.png') }

foreach ($f in $files) {
  if (-not (Test-Path $f)) { throw "缺文件：$f" }
}

$scpArgs = @('-P', "$Port", '-O')
if ($Key) { $scpArgs += @('-i', $Key) }

# 目录结构先建好，再逐个传（避免目标目录不存在）
Write-Host "`n▶ 建远程目录 $RemoteDir/data" -ForegroundColor Cyan
$sshArgs = @('-p', "$Port")
if ($Key) { $sshArgs += @('-i', $Key) }
& ssh @sshArgs "$User@$Host" "mkdir -p $RemoteDir/data"
if ($LASTEXITCODE -ne 0) { throw "SSH 连不上 $User@$Host:$Port —— 检查 IP、端口、密钥、以及服务商的防火墙规则。" }

foreach ($f in $files) {
  $size = [math]::Round((Get-Item $f).Length / 1KB, 1)
  Write-Host "▶ 上传 $f ($size KB)" -ForegroundColor Cyan
  & scp @scpArgs $f "${User}@${Host}:$RemoteDir/$f"
  if ($LASTEXITCODE -ne 0) { throw "传 $f 失败" }
}

Write-Host "`n✅ 传完：$($files -join ', ')" -ForegroundColor Green
Write-Host "   打开 http://$Host/ 看看" -ForegroundColor Green
Write-Host "   只改了曲库？单独重传： scp -P $Port data/songs.js ${User}@${Host}:$RemoteDir/data/songs.js`n" -ForegroundColor DarkGray
