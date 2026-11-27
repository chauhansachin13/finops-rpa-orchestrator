# FinOps RPA Orchestrator

**Enterprise Intelligent Robotic Process Automation (RPA), 3-Way Financial Reconciliation & ML Exception-Triage Platform**

[![CI](https://github.com/chauhansachin13/finops-rpa-orchestrator/actions/workflows/ci.yml/badge.svg)](https://github.com/chauhansachin13/finops-rpa-orchestrator/actions/workflows/ci.yml)
![Java 21](https://img.shields.io/badge/Java-21%20%7C%20Spring%20Boot%203.4.5-007396)
![Python 3.11](https://img.shields.io/badge/Python-3.11%20%7C%20FastAPI%20%2B%20Scikit--Learn-3776AB)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1)
![React TypeScript](https://img.shields.io/badge/React%2018-TypeScript%20%2B%20Vite-61DAFB)

Institutional asset servicing, custody operations, and corporate AP teams spend substantial manual effort reconciling multi-rail settlements (`SWIFT_MT940`, `FEDWIRE`, `ACH_NACHA`, `SEPA_ISO20022`, `CUSTODY_DTCC`, `ERP_AP_INVOICE`) against core SQL ledgers. Timing skews, FX rounding noise, correspondent wire fees, duplicate transmissions, and unmapped orphan breaks stall T+1 settlement and drive SLA breaches.

**FinOps RPA Orchestrator** combines a **React + TypeScript Operations Workbench**, a **Java 21 Spring Boot 3.4 orchestration middle tier**, a **PostgreSQL 16 compliance database**, and a **Python FastAPI + Scikit-learn Intelligent RPA Worker** to automate 3-way matching, triage breaks with calibrated ML probabilities, enforce idempotency and circuit-breaker DLQ recovery, and track Straight-Through Processing (STP%) and hours-saved ROI.

---

## Architecture

```mermaid
flowchart LR
    UI["React TypeScript Workbench (:5183)"]
    API["Java 21 Spring Boot 3.4 (:8083)"]
    PY["Python FastAPI + ML Worker (:8103)"]
    DB[("PostgreSQL 16 finops_rpa (:5432)")]

    UI -->|"REST + CORS (/api/v1/*)"| API
    API -->|"Spring Data JPA (ddl-auto=validate)"| DB
    API -->|"Circuit Breaker + Exp Backoff"| PY
    PY -.->|"rpa_cli.py Headless Bot"| DB
```

### Core Components

| Tier | Path | Port | Key Responsibilities |
| :--- | :--- | :--- | :--- |
| **PostgreSQL 16** | [`db/`](db/schema.sql) | `5432` | Normalized schema (`ledger_entries`, `rpa_batches`, `external_feed_items`, `rpa_bot_runs`, `exception_cases`, append-only `audit_trail` with `BEFORE UPDATE OR DELETE` trigger) and views (`v_stp_kpis`, `v_sla_risk_queue`). |
| **Java Spring Boot** | [`backend-java/`](backend-java/pom.xml) | `8083` | REST API (`/api/v1/batches`, `/exceptions`, `/ledger`, `/audit`, `/analytics/roi`), `Idempotency-Key` deduplication, `RpaWorkerClient` circuit breaker + exponential backoff, `DEAD_LETTER` routing/replay, `@Version` optimistic locking, `@Scheduled` SLA breach escalator. |
| **Python RPA Worker** | [`rpa-worker/`](rpa-worker/app/main.py) | `8103` | 6-stage RPA pipeline (`INGEST_FEED -> SCHEMA_VALIDATE -> FX_NORMALIZE -> DETERMINISTIC_RULE_MATCH -> ML_EXCEPTION_CLASSIFY -> AUTO_SETTLE_OR_ESCALATE`), calibrated `HistGradientBoostingClassifier`, and headless [`rpa_cli.py`](rpa-worker/rpa_cli.py). |
| **React Workbench** | [`frontend/`](frontend/src/App.tsx) | `5183` | Live STP% / ROI KPI header, RPA pipeline console, side-by-side Feed vs SQL Ledger diff drawer with one-click HITL approval / DLQ replay, and immutable audit trail viewer. |

---

## Measured ML & RPA Benchmark Results

Generated deterministically via `python rpa_cli.py --mode benchmark --dataset-size 20000 --batch-size 2000` and saved in [`artifacts/rpa_benchmark.json`](artifacts/rpa_benchmark.json):

### Calibrated Scikit-Learn Triage Model (`20,000` pairs: `16,000` train / `4,000` test)
- **Model**: `CalibratedClassifierCV(HistGradientBoostingClassifier)` across 13 engineered features (bps variance, USD delta, signed/absolute date lag hours, token Jaccard & Levenshtein counterparty similarity, duplicate ref count, cross-currency flag, counterparty historical break rate, rail encoding)
- **Training Duration**: `1,595.12 ms`
- **Holdout Accuracy**: **`98.90%`** (`0.989`)
- **Holdout Macro-F1**: **`98.19%`** (`0.9819`)
- **Mean Predicted Confidence**: **`98.81%`** (`0.9881`)

| Break Category | Precision | Recall | F1-Score | Test Support |
| :--- | :---: | :---: | :---: | :---: |
| `EXACT_MATCH` | `0.9995` | `1.0000` | `0.9998` | `2,152` |
| `FX_ROUNDING` | `0.9397` | `0.9859` | `0.9623` | `569` |
| `TIMING_LAG` | `1.0000` | `0.9979` | `0.9990` | `487` |
| `FEE_VARIANCE` | `0.9757` | `0.8892` | `0.9305` | `316` |
| `DUPLICATE_ENTRY` | `1.0000` | `1.0000` | `1.0000` | `237` |
| `CRITICAL_BREAK` | `1.0000` | `1.0000` | `1.0000` | `239` |

### 6-Stage RPA Pipeline Throughput (`2,000`-item batch)
- **End-to-End Execution Latency**: **`55 ms`** (`36,363.6 items/sec`)
- **Straight-Through Processing (STP %)**: **`64.35%`** (`1,108` exact auto-matched + `179` ML auto-resolved)
- **Escalated**: `674` `HITL_REQUIRED`, `39` `DEAD_LETTER`
- **Analyst Hours Saved ROI**: **`139.43 hours`** (6.5 min/item manual reconciliation baseline)

---

## Quick Start

### Option A: Local 4-Tier Run
1. **PostgreSQL 16**:
   ```bash
   psql -U sachinchauhan -d postgres -c "CREATE DATABASE finops_rpa OWNER sachinchauhan;"
   psql -U sachinchauhan -d finops_rpa -f db/schema.sql
   psql -U sachinchauhan -d finops_rpa -f db/seed.sql
   ```
2. **Python RPA Worker (`:8103`)**:
   ```bash
   cd rpa-worker
   python3.11 -m venv .venv && source .venv/bin/activate
   pip install -r requirements.txt
   python rpa_cli.py --mode benchmark --dataset-size 20000 --batch-size 2000
   uvicorn app.main:app --host 0.0.0.0 --port 8103
   ```
3. **Java Spring Boot Middle Tier (`:8083`)**:
   ```bash
   cd backend-java
   mvn -B test
   mvn -B spring-boot:run
   ```
4. **React Operations Workbench (`:5183`)**:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

### Option B: Docker Compose
```bash
docker compose up --build -d
```

---

## Verification & Quality Gates

- **Java Spring Boot (`backend-java/`)**: `mvn -B test` — `4` passed, `0` failed, `0` errors (`RpaWorkerClientTest`, `BatchOrchestrationServiceTest`, `ExceptionTriageServiceTest`, `ApiIntegrationTest`); `mvn -B package -DskipTests` succeeded.
- **Python RPA Worker (`rpa-worker/`)**: `ruff check .` — `All checks passed!`; `pytest -v` — `4` passed (`test_api.py`, `test_ml_classifier.py`, `test_pipeline.py`).
- **React Frontend (`frontend/`)**: `npm run build` (`tsc -b && vite build`) — `1,583` modules transformed, built cleanly in `540 ms`.
- **Live 4-Tier Integration**: Verified Hibernate `ddl-auto=validate` against PostgreSQL 16 `finops_rpa`, live `POST /api/v1/batches/simulate` -> Python `:8103` -> Postgres `v_stp_kpis`.

---

## Documentation
- [System Architecture](docs/ARCHITECTURE.md)
- [RPA Workflow & ML Specification](docs/RPA_WORKFLOW_SPEC.md)
- [Operations Runbook](docs/RUNBOOK.md)
