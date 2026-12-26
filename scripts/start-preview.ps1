# 启动本地预览服务（静态目录 out/，端口 8080）
# 用法： powershell -ExecutionPolicy Bypass -File scripts\start-preview.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'out'
$node = 'C:\Users\ybysn\AppData\Roaming\xiaoyiwork\runtime\node-win\node.exe'
if (-not (Test-Path $node)) { $node = 'node' }

if (-not (Test-Path $outDir)) {
  Write-Host '未找到 out/ 目录，先执行构建： npm run build' -ForegroundColor Yellow
  exit 1
}

Write-Host '启动静态服务： http://localhost:8080/' -ForegroundColor Green
& $node (Join-Path $PSScriptRoot 'serve-static.mjs') $outDir 8080 0.0.0.0
