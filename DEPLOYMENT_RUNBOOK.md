# Production Deployment Runbook — NetPnL (retailtraders.in)

> **Live Production URL**: [https://retailtraders.in](https://retailtraders.in)  
> **Repository**: `git@github.com:Gangadhar454/retailtraders.git` (`main` branch)  
> **Cloud Provider**: AWS (`ap-south-1` Mumbai)  
> **DNS / Edge**: Cloudflare (`A` record -> `15.206.64.83`, DNS-only / proxied per SSL setup)

---

## 1. Architecture Overview

```mermaid
flowchart TD
    User["End User Browser\n(HTTPS: retailtraders.in)"] -->|Port 443 / SSL| Nginx

    subgraph EC2["AWS EC2 t3.small (15.206.64.83, ap-south-1)"]
        Nginx["Host Nginx Reverse Proxy\n(Let's Encrypt / Certbot SSL)"]
        NextApp["Next.js 16 Frontend\n(netpnl-aws-frontend-1 :3000)"]
        FastAPI["FastAPI Backend + WS\n(netpnl-aws-api-1 :8000)"]
        Migrate["Alembic Migrations\n(netpnl-aws-migrate-1)"]
        MySQL[("MySQL 8.0\n(netpnl-aws-mysql-1 :3306)")]
        Redis[("Redis 7\n(netpnl-aws-redis-1 :6379)")]

        Nginx -->|Proxy /| NextApp
        Nginx -->|Proxy /api/ and /api/v1/ws/| FastAPI
        FastAPI -->|mysql+asyncmy| MySQL
        Migrate -->|alembic upgrade head| MySQL
        FastAPI -->|Pub/Sub + Presence + Cache| Redis
    end

    User -->|Presigned PUT / Media Read| CloudFront["CloudFront CDN\ndzilqpv3eqgvh.cloudfront.net"]
    CloudFront --> S3[("S3 Bucket\nretailtraders-media-prod-503601774734")]
```

---

## 2. Server Inventory & Key Paths

| Component | Details |
| :--- | :--- |
| **EC2 Instance** | `t3.small`, Ubuntu, Public IP `15.206.64.83` (`ap-south-1`) |
| **SSH Key (Local)** | `C:\Users\HARITHA\Documents\netpl-keys\aws\netpnl-aws.pem` |
| **SSH User** | `ubuntu` |
| **Remote Repo Path** | `/opt/netpnl` |
| **Compose File** | `/opt/netpnl/infra/aws/docker-compose.prod.yml` |
| **Env File (Remote)** | `/opt/netpnl/infra/aws/.env` (never commit secrets to git) |
| **Firebase Service Account (Remote)** | `/opt/netpnl/backend/firebase-service-account.json` (mounted read-only into `api` at `/app/firebase-service-account.json` via `FIREBASE_CREDENTIALS_FILE` for FCM push notifications; never commit to git) |
| **S3 Media Bucket** | `retailtraders-media-prod-503601774734` |
| **CloudFront Domain** | `dzilqpv3eqgvh.cloudfront.net` |
| **Daily DB Backup** | Host cron dumps MySQL daily to S3 |

---

## 3. Standard Deployment (`scripts/deploy_aws.ps1`)

The deployment script builds `frontend/.next` **locally** on Windows (fast, avoids EC2 memory pressure), uploads `.next` + `public` via `scp`, pulls `main` on EC2, and swaps containers cleanly.

### Step 1: Verify TypeScript & ESLint Locally
From the repo root (`c:\Users\HARITHA\Documents\Default Project`):

```powershell
cd frontend
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\eslint.cmd src/components src/app
cd ..
```

### Step 2: Commit & Push to `main`

```powershell
git add -A
git commit -m "feat/fix: <clear summary>"
git push origin main
```

### Step 3: Deploy to AWS EC2

- **Frontend-only changes:**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\deploy_aws.ps1
  ```
- **Backend + Alembic Migrations + Frontend changes:**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\deploy_aws.ps1 -DeployBackend
  ```

> [!NOTE]
> Next.js `16.4.2` may exit with code `1` on the **first** `npm run build` / `npm run dev` due to its security upgrade reminder (`SecurityFatalError`). Simply re-running the same `deploy_aws.ps1` command immediately proceeds and completes the build.

---

## 4. Local Development & Testing

### Backend (FastAPI + SQLite)
```powershell
cd backend
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```

### Frontend (Next.js 16)
```powershell
cd frontend
npm.cmd run dev
```
- Web app: <http://localhost:3000>
- API docs: <http://127.0.0.1:8000/docs>

---

## 5. Production Health Verification

```powershell
curl.exe -s -o NUL -w "home:%{http_code}\n" https://retailtraders.in/
curl.exe -s -o NUL -w "community:%{http_code}\n" https://retailtraders.in/community
curl.exe -s -o NUL -w "communities_api:%{http_code}\n" https://retailtraders.in/api/v1/communities
curl.exe -s -o NUL -w "dashboard:%{http_code}\n" https://retailtraders.in/api/v1/leaderboard/dashboard-summary
```

All endpoints should return `200`.

---

## 6. Common Operations & Troubleshooting

### Check Container Status & Logs on EC2
```powershell
ssh -i "C:\Users\HARITHA\Documents\netpl-keys\aws\netpnl-aws.pem" -o StrictHostKeyChecking=no ubuntu@15.206.64.83 "cd /opt/netpnl && docker compose -f infra/aws/docker-compose.prod.yml ps"
ssh -i "C:\Users\HARITHA\Documents\netpl-keys\aws\netpnl-aws.pem" -o StrictHostKeyChecking=no ubuntu@15.206.64.83 "cd /opt/netpnl && docker compose -f infra/aws/docker-compose.prod.yml logs --tail=80 api"
ssh -i "C:\Users\HARITHA\Documents\netpl-keys\aws\netpnl-aws.pem" -o StrictHostKeyChecking=no ubuntu@15.206.64.83 "cd /opt/netpnl && docker compose -f infra/aws/docker-compose.prod.yml logs --tail=80 frontend"
```

### Run Migrations Manually on EC2
```powershell
ssh -i "C:\Users\HARITHA\Documents\netpl-keys\aws\netpnl-aws.pem" -o StrictHostKeyChecking=no ubuntu@15.206.64.83 "cd /opt/netpnl && docker compose -f infra/aws/docker-compose.prod.yml run --rm migrate"
```

### Check Nginx & SSL Renewal
```powershell
ssh -i "C:\Users\HARITHA\Documents\netpl-keys\aws\netpnl-aws.pem" -o StrictHostKeyChecking=no ubuntu@15.206.64.83 "sudo nginx -t && sudo systemctl reload nginx && sudo certbot renew --dry-run"
```

### Check Memory / Disk on EC2
```powershell
ssh -i "C:\Users\HARITHA\Documents\netpl-keys\aws\netpnl-aws.pem" -o StrictHostKeyChecking=no ubuntu@15.206.64.83 "free -h && df -h"
```
