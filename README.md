# FreshMart Supermarket Management System

FreshMart is a Kigali supermarket chain with **three branches**:
- **BR-KGL-01** — Nyarugenge Main (`KN 2 Ave, Kigali CBD`)
- **BR-KGL-02** — Kimironko Branch (`KG 11 Ave, Gasabo`)
- **BR-KGL-03** — Kicukiro Branch (`KK 15 Rd, Kicukiro`)

This repository delivers the full-stack FreshMart application **plus** all 9 DevOps / CI/CD / Kubernetes / Helm tasks.

## Architecture
- **Frontend**: React 18 + Vite served by unprivileged Nginx (`nginxinc/nginx-unprivileged:1.27-alpine`, port `8080`) with `/api/` reverse proxy and security headers.
- **Backend**: Node.js 20 LTS + Express REST API (port `3000`) with `helmet`, rate limiting, parameterized SQL, `/health` & `/ready` probes, and `SIGTERM` graceful shutdown.
- **Database**: PostgreSQL 16 (`postgres:16-alpine`) initialized via `database/init.sql`.

### Core Features
1. **Point of Sale (POS)** — branch-scoped product catalog, cart, MTN MoMo / Card / Cash payments, atomic checkout transaction, loyalty point earn/redeem, 18% Rwanda VAT.
2. **Inventory Control** — stock levels per branch, new product creation across all 3 branches, quick restock, low-stock alerts.
3. **Supplier Ordering** — approved suppliers, create purchase orders, receive POs (auto-increments branch inventory).
4. **Customer Loyalty** — register members, track points & tiers (`BRONZE`, `SILVER`, `GOLD`).
5. **Daily Sales Reporting** — revenue totals, transaction count, per-branch breakdown, top-selling products.

## Task-by-Task Guide (All 9 Tasks)

### Task 1 — Build and run FreshMart with Docker
```powershell
docker build -t freshmart-backend:1.0.0 ./backend
docker build -t freshmart-frontend:1.0.0 ./frontend
```

### Task 2 — Orchestrate multi-container app with Docker Compose
```powershell
docker compose up -d --build
docker compose ps
# Frontend: http://localhost:8085 (port 8080 is reserved for Jenkins)
# API:      http://localhost:3000/api
# Health:   http://localhost:3000/health
# Ready:    http://localhost:3000/ready
```

### Task 3 — Declarative Jenkins pipeline (Build stage)
See [`Jenkinsfile`](Jenkinsfile) — includes `Checkout`, `Install Dependencies`, `Build` (`node --check` + `npm run build`), cross-platform support (`isUnix()`).

### Task 4 — Automate unit and integration tests in the pipeline
```powershell
cd backend
npm install
npm run test:unit
npm run test:integration
```
Generates `backend/junit.xml` which Jenkins publishes automatically in the `post { always { junit ... } }` block.

### Task 5 — Integrate Static Application Security Testing (SAST)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\sast-scan.ps1
```
Runs `eslint-plugin-security` against `backend/src`, `npm audit --audit-level=high`, and Semgrep (automatically enforced in GitHub Actions `.github/workflows/ci.yml`). Reports are saved in `reports/`.

### Task 6 — Automate releases with GitHub Actions
Push a semantic version tag after connecting a GitHub remote:
```powershell
git tag v1.0.0
git push origin v1.0.0
```
[`.github/workflows/release.yml`](.github/workflows/release.yml) automatically runs tests & SAST, builds & pushes Docker images to `ghcr.io/<owner>/freshmart-{backend,frontend}`, packages the Helm chart, and creates a GitHub Release with the `.tgz` chart attached.

### Task 7 — Automate deployment with Jenkins
Create a **Pipeline** job in Jenkins pointing to this repository's `Jenkinsfile`. Run with `DEPLOY_TARGET`:
- `compose` — runs `scripts/deploy-local.ps1 -Target compose` and verifies `/ready`
- `minikube-helm` — loads images into Minikube and runs `helm upgrade --install`

### Task 8 — Deploy FreshMart to Minikube (Kubernetes)
```powershell
minikube start
minikube image load freshmart-backend:1.0.0
minikube image load freshmart-frontend:1.0.0
kubectl apply -f k8s/namespace.yaml
kubectl create configmap freshmart-db-init --from-file=init.sql=database/init.sql -n freshmart --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f k8s/
kubectl get pods,svc,ingress -n freshmart
minikube service freshmart-frontend -n freshmart --url
```
Zero-downtime updates are configured with `RollingUpdate` (`maxUnavailable: 0`, `maxSurge: 1`) + readiness probes.

### Task 9 — Package and deploy with Helm charts
```powershell
helm lint ./helm/freshmart
helm package ./helm/freshmart --destination ./helm
helm upgrade --install freshmart ./helm/freshmart `
  --namespace freshmart --create-namespace `
  -f ./helm/freshmart/values-minikube.yaml --wait --timeout 5m
kubectl get pods,svc -n freshmart
```
