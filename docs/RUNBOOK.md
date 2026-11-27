# Operations Runbook — FinOps RPA Orchestrator

## 1. Local Development Startup (4-Tier Stack)

### Step 1: PostgreSQL 16 Database
Ensure PostgreSQL 16 is running on `localhost:5432` and initialize `finops_rpa`:
```bash
psql -U sachinchauhan -d postgres -c "CREATE DATABASE finops_rpa OWNER sachinchauhan;"
psql -U sachinchauhan -d finops_rpa -f db/schema.sql
psql -U sachinchauhan -d finops_rpa -f db/seed.sql
```

### Step 2: Python RPA & ML Worker (`:8103`)
```bash
cd rpa-worker
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python rpa_cli.py --mode benchmark --dataset-size 20000 --batch-size 2000
uvicorn app.main:app --host 0.0.0.0 --port 8103
```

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
Open `http://localhost:5183` in your browser.

## 2. Docker Compose Full-Stack Startup
```bash
docker compose up --build -d
```

## 3. Incident Playbooks

### Circuit Breaker `OPEN` / `DEAD_LETTER` Surge
1. Check Python RPA worker health: `curl http://localhost:8103/health`.
2. Restart worker if needed and verify model artifact loaded (`model_loaded: true`).
3. Reset circuit breaker from UI KPI header or `POST /api/v1/analytics/circuit-breaker/reset`.
4. Replay queued `DEAD_LETTER` batches (`POST /api/v1/batches/{id}/replay-dlq`) or cases (`POST /api/v1/exceptions/{id}/replay`).

### SLA Breach Escalations
- The Java `@Scheduled` escalator (`SlaEscalationScheduler`) scans every 30s (`finops.sla.scan-interval-ms`).
- Trigger manually anytime via `POST /api/v1/analytics/sla-scan` or the **Run SLA Breach Scan** button in the Compliance Audit Trail tab.
- Query live Postgres risk view: `psql -U sachinchauhan -d finops_rpa -c "SELECT * FROM v_sla_risk_queue;"`.
