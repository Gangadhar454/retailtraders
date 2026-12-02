param(
    [string]$ServerIp = "15.206.64.83",
    [string]$KeyPath = "C:\Users\HARITHA\Documents\netpl-keys\aws\netpnl-aws.pem",
    [string]$ApiUrl = "https://retailtraders.in",
    [switch]$DeployBackend
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
$FrontendDir = Join-Path $RootDir "frontend"
$TarPath = Join-Path $env:TEMP "netpnl-frontend-dist.tar.gz"

Write-Host "1. Building Next.js production bundle locally (NEXT_PUBLIC_API_URL=$ApiUrl)..." -ForegroundColor Cyan
Push-Location $FrontendDir
$env:NEXT_PUBLIC_API_URL = $ApiUrl
$env:NEXT_PUBLIC_GOOGLE_CLIENT_ID = "329472900840-e86f17v1scnkckhj35v91gufboir97f3.apps.googleusercontent.com"
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }

Write-Host "2. Packaging .next & public..." -ForegroundColor Cyan
tar --exclude=.next/cache -czf $TarPath .next public package.json next.config.ts
Pop-Location

Write-Host "3. Uploading bundle to AWS EC2 ($ServerIp)..." -ForegroundColor Cyan
scp -i $KeyPath -o StrictHostKeyChecking=no $TarPath "ubuntu@${ServerIp}:/tmp/frontend-dist.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "SCP upload failed" }

$BackendStep = ""
if ($DeployBackend) {
    $BackendStep = "docker compose -f docker-compose.prod.yml up -d --build migrate api &&"
}

Write-Host "4. Swapping containers on AWS EC2..." -ForegroundColor Cyan
$RemoteCmd = @"
set -e
cd /opt/netpnl
git pull origin main
rm -rf /tmp/frontend-stage && mkdir -p /tmp/frontend-stage
tar -xzf /tmp/frontend-dist.tar.gz -C /tmp/frontend-stage
printf 'FROM netpnl-aws-frontend:latest\nCOPY --chown=nextjs:nodejs .next ./.next\nCOPY --chown=nextjs:nodejs public ./public\nCOPY --chown=nextjs:nodejs package.json ./package.json\nCOPY --chown=nextjs:nodejs next.config.ts ./next.config.ts\n' > /tmp/frontend-stage/Dockerfile
docker build -t netpnl-aws-frontend:latest /tmp/frontend-stage
cd /opt/netpnl/infra/aws
$BackendStep docker compose -f docker-compose.prod.yml up -d --no-build frontend
rm -rf /tmp/frontend-stage /tmp/frontend-dist.tar.gz
curl -fsS http://127.0.0.1:8000/health
"@

$RemoteCmd | ssh -i $KeyPath -o StrictHostKeyChecking=no "ubuntu@${ServerIp}" "bash -s"
Write-Host "Deployment complete!" -ForegroundColor Green
