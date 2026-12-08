# Operations Runbook — FinOps RPA Orchestrator (v2.0)

## 1. Local Development Startup (4-Tier Stack)

### Step 1: PostgreSQL 16 Database
Ensure PostgreSQL 16 is running on `localhost:5432` and initialize `finops_rpa`:
```bash
psql -U sachinchauhan -d postgres -c "CREATE DATABASE finops_rpa OWNER sachinchauhan;"
psql -U sachinchauhan -d finops_rpa -f db/schema.sql
psql -U sachinchauhan -d finops_rpa -f db/seed.sql
```

### Step 2: Python RPA, Agent, MLOps & SQL Worker (`:8103`)
```bash
cd rpa-worker
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python rpa_cli.py --mode full-eval
uvicorn app.main:app --host 0.0.0.0 --port 8103
```
No LLM key is needed: the investigator never calls an LLM (an `ANTHROPIC_API_KEY` only changes the reported `llm_mode` label).

### Step 3: Java 21 Spring Boot Middle Tier (`:8083`)
```bash
cd backend-java
mvn -B test
mvn -B spring-boot:run
```
Verify Hibernate schema validation and health:
```bash
curl -s http://localhost:8083/actuator/health
```

### Step 4: React TypeScript Workbench (`:5183`)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5183`.

---

## 2. Docker Compose Full-Stack Startup
```bash
docker compose up --build -d
```

---

## 3. Microsoft Azure Container Apps Deployment (Optional)
Validate the Bicep template offline (zero cost):
```bash
az bicep build --file infra/azure/main.bicep --stdout > /dev/null
```
Deploy to Azure (using signed-in `az` subscription; builds `linux/amd64` images locally and pushes via ACR OAuth token so it also works on `Azure for Students` where cloud ACR Tasks are restricted):
```bash
./scripts/deploy_azure.sh rg-finops-rpa-ea eastasia
```
Tear down the resource group cleanly when finished:
```bash
./scripts/teardown_azure.sh rg-finops-rpa-ea
```

---

## 4. Incident & Control Playbooks

### Maker-Checker 403 Rejections (`FORBIDDEN_MAKER_CHECKER`)
- Verify the active `X-FinOps-Role` header in the UI topbar or curl request (there is no login: the header is trusted as sent, and a missing header counts as `OPS_CHECKER`):
  - `AUDITOR`: Read-only access; writes return HTTP `403`.
  - `OPS_ANALYST`: Allowed on low-value breaks (`<= $5,000`) and non-critical categories; blocked on `> $5,000` or `CRITICAL_BREAK`.
  - `OPS_CHECKER` / `ADMIN`: Authorized for high-value resolution, DLQ replays, and circuit-breaker resets.

### Circuit Breaker `OPEN` / `DEAD_LETTER` Surge
1. Check Python worker health: `curl http://localhost:8103/health`.
2. Reset circuit breaker from UI KPI header or `POST /api/v1/analytics/circuit-breaker/reset` (requires `OPS_CHECKER`).
3. Replay queued `DEAD_LETTER` batches (`POST /api/v1/batches/{id}/replay-dlq`) or cases (`POST /api/v1/exceptions/{id}/replay`).

### SQL Plan Regressions & Safe Profiling
- Inspect 120k-row PostgreSQL index benchmarks: `GET /api/v1/analytics/sql-benchmarks`.
- Execute ad-hoc read-only `EXPLAIN (ANALYZE, BUFFERS)` via **SQL Tuning Lab** or `POST /api/v1/analytics/sql-explain`.
