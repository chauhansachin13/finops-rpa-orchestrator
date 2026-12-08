# FinOps RPA Orchestrator (v2.0)

**Enterprise Intelligent RPA, 3-Way Custody/AP Reconciliation, Agentic Policy-RAG Break Investigator, PostgreSQL 16 Tuning Lab, PyTorch MLOps & Microsoft Azure IaC Platform**

[![CI](https://github.com/chauhansachin13/finops-rpa-orchestrator/actions/workflows/ci.yml/badge.svg)](https://github.com/chauhansachin13/finops-rpa-orchestrator/actions/workflows/ci.yml)
![Java 21](https://img.shields.io/badge/Java-21%20%7C%20Spring%20Boot%203.4.5-007396)
![Python 3.11](https://img.shields.io/badge/Python-3.11%20%7C%20LangGraph%20%2B%20PyTorch%20%2B%20Sklearn-3776AB)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16%20(Covering%2FPartial%2FBRIN)-4169E1)
![React TypeScript](https://img.shields.io/badge/React%2018-TypeScript%20%2B%20Vite-61DAFB)
![Azure Bicep](https://img.shields.io/badge/Microsoft%20Azure-Container%20Apps%20Bicep-0078D4)

Institutional asset servicing, custody operations, and corporate AP teams spend substantial manual effort reconciling multi-rail settlements (`SWIFT_MT940`, `FEDWIRE`, `ACH_NACHA`, `SEPA_ISO20022`, `CUSTODY_DTCC`, `ERP_AP_INVOICE`) against core SQL ledgers. **FinOps RPA Orchestrator** automates 3-way matching, enforces Data Quality contracts and PII/PCI masking, diagnoses exceptions with a 4-node **LangGraph + Hybrid Policy-RAG** agent, monitors live feature drift with a **PyTorch Autoencoder** + PSI/KS Promotion Gate, enforces **Maker-Checker RBAC**, profiles **PostgreSQL 16** execution plans across 120,000 rows, and ships deploy-ready **Microsoft Azure Container Apps** infrastructure.

---

## Architecture

```mermaid
flowchart LR
    UI["React 18 + TypeScript Workbench (:5183)\nRole Switcher | CSV Upload | SQL Lab | AI & MLOps"]
    API["Java 21 Spring Boot 3.4 (:8083)\nMaker-Checker RBAC | Circuit Breaker | CSV | Audit"]
    PY["Python 3.11 FastAPI Worker (:8103)\n6-Stage RPA | LangGraph Agent | PyTorch | SQL EXPLAIN"]
    DB[("PostgreSQL 16 finops_rpa (:5432)\nCovering INCLUDE | Partial | BRIN | Audit Trigger")]
    AZ["Azure Container Apps + PG16 Flexible + Key Vault\ninfra/azure/main.bicep"]

    UI -->|"REST + X-FinOps-Role (/api/v1/*)"| API
    API -->|"JPA + v_stp_kpis + Agent Investigations"| DB
    API -->|"Circuit Breaker + Exp Backoff"| PY
    PY -->|"Read-Only EXPLAIN + 120k Benchmarks"| DB
    AZ -.->|"./scripts/deploy_azure.sh"| API
```

### Tier & Capability Breakdown

| Tier | Path | Port / Cloud | Key Responsibilities |
| :--- | :--- | :--- | :--- |
| **PostgreSQL 16** | [`db/schema.sql`](db/schema.sql) | `5432` | Core ledger & batch schema (`ledger_entries`, `rpa_batches`, `external_feed_items`, `rpa_bot_runs`, `exception_cases`, `agent_investigations`), immutable append-only `audit_trail` trigger (`trg_audit_trail_immutable`), Covering `INCLUDE` (`idx_ledger_ref_cov`), Partial (`idx_exc_open_partial`), and BRIN (`idx_feed_ts_brin`) indexes, plus analytical views (`v_stp_kpis`, `v_sla_risk_queue`, `v_counterparty_break_stats`). |
| **Java 21 Middle Tier** | [`backend-java/`](backend-java/pom.xml) | `8083` | Maker-Checker RBAC (`OPS_CHECKER`, `OPS_ANALYST` `$5,000` cap, `AUDITOR` read-only), multipart statement CSV ingestion (`/api/v1/batches/upload-csv`), `Idempotency-Key` deduplication, batched JPA fetches (no N+1 queries), live `v_stp_kpis` analytics, `RpaWorkerClient` circuit breaker + exponential backoff, `@Version` optimistic locking, and `@Scheduled` SLA breach escalator. |
| **Python RPA, Agent & ML Worker** | [`rpa-worker/`](rpa-worker/app/main.py) | `8103` | 6-stage RPA pipeline + declarative DQ contracts + Luhn/SHA-256 PII masking (`dq_governance.py`), `StandardScaler + CalibratedClassifierCV(HistGradientBoostingClassifier)`, 4-node `LangGraph` investigator (`break_investigator.py`) over hybrid `BM25Okapi` + `TfidfVectorizer` RRF SOP retrieval (`policy_rag.py`), PyTorch `ReconciliationAutoencoder` + PSI/KS Champion/Challenger gate (`mlops_drift.py`), and AST-guarded `EXPLAIN (ANALYZE, BUFFERS)` SQL profiler (`sql_profiler.py`). |
| **React TypeScript Workbench** | [`frontend/`](frontend/src/App.tsx) | `5183` | Topbar `X-FinOps-Role` switcher, KPI strip, RPA console with CSV upload, 3-way reconciliation diff drawer with LangGraph trace/SOP citations/guardrails, interactive **SQL Tuning Lab**, **AI & MLOps Guardrails** view, and immutable Audit Trail viewer. |
| **Azure Cloud IaC** | [`infra/azure/main.bicep`](infra/azure/main.bicep) | Azure | Microsoft Azure Bicep deployment for Container Apps Environment, PostgreSQL 16 Flexible Server, Container Registry (ACR), Key Vault, Log Analytics, and Application Insights via [`scripts/deploy_azure.sh`](scripts/deploy_azure.sh). |

---

## Measured Benchmark & Evaluation Results

All v2.0 metrics below are generated reproducibly via `python rpa_cli.py --mode full-eval` against local PostgreSQL 16 and persisted in [`artifacts/`](artifacts/):

### 1. Calibrated Exception Triage & 6-Stage RPA Throughput ([`artifacts/rpa_benchmark.json`](artifacts/rpa_benchmark.json))
- **Model**: `StandardScaler + CalibratedClassifierCV(HistGradientBoostingClassifier)` trained on `20,000` pairs (`16,000` train / `4,000` holdout) across 13 engineered features (`2,201.08 ms` train time)
- **Holdout Accuracy**: **`98.92%`** (`0.9892`) | **Macro-F1**: **`98.23%`** (`0.9823`) | **Mean Calibrated Confidence**: **`98.82%`** (`0.9882`)
- **2,000-Item Batch Throughput**: **`105 ms`** (`19,047.6 items/sec`) | **STP Rate**: **`64.35%`** (`1,108` auto-matched + `179` ML auto-resolved, `674` HITL, `39` DLQ) | **Estimated ROI**: **`139.43 analyst hours saved`** (at 6.5 min/item baseline)

| Break Category | Precision | Recall | F1-Score | Test Support |
| :--- | :---: | :---: | :---: | :---: |
| `EXACT_MATCH` | `0.9995` | `1.0000` | `0.9998` | `2,152` |
| `FX_ROUNDING` | `0.9398` | `0.9877` | `0.9632` | `569` |
| `TIMING_LAG` | `1.0000` | `0.9979` | `0.9990` | `487` |
| `FEE_VARIANCE` | `0.9791` | `0.8892` | `0.9320` | `316` |
| `DUPLICATE_ENTRY` | `1.0000` | `1.0000` | `1.0000` | `237` |
| `CRITICAL_BREAK` | `1.0000` | `1.0000` | `1.0000` | `239` |

### 2. PostgreSQL 16 Index & Execution Plan Benchmarks ([`artifacts/sql_tuning_benchmarks.json`](artifacts/sql_tuning_benchmarks.json))
Evaluated on `120,000` rows in `sql_bench_feeds` using `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`:

| Workload | Index Strategy | Plan Transition | Before &rarr; After (ms) | Speedup | Buffer Read Reduction |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **Q1: Batch + Status Triage** | Composite B-Tree (`idx_bench_batch_status`, `904.0 KB`) | `Seq Scan` &rarr; `Bitmap Heap Scan` | `3.028` &rarr; `0.004 ms` | **`757.0x`** | `1,549` &rarr; `2` |
| **Q2: Account Lookup** | Covering `INCLUDE` (`idx_bench_acct_cov`, `6,944.0 KB`) | `Seq Scan` &rarr; `Index Only Scan` | `0.811` &rarr; `0.013 ms` | **`62.38x`** | `317` &rarr; `4` (`heap=0`) |
| **Q3: Dead-Letter Queue** | Partial Index (`idx_bench_dlq_partial`, `80.0 KB`) | `Seq Scan` &rarr; `Index Scan` | `3.754` &rarr; `0.007 ms` | **`536.29x`** | `1,549` &rarr; `27` |
| **Q4: Time Range Agg** | BRIN (`idx_bench_ts_brin`, **`24.0 KB`** vs `2,656.0 KB` B-Tree) | `Seq Scan` &rarr; `Index Scan` | `5.752` &rarr; `0.832 ms` | **`6.91x`** | **`99.1%`** smaller index |

### 3. LangGraph Policy-RAG & OWASP Guardrails ([`artifacts/agent_rag_eval.json`](artifacts/agent_rag_eval.json))
- **SOP Knowledge Base**: 4 Custodian Policies (`8` hybrid-indexed chunks across `POL-SETTLE-01`, `POL-FX-02`, `POL-FEE-03`, `POL-DUP-04`)
- **Golden Eval (`8` queries)**: **Recall@3 = `1.00`** (`100%`) | **MRR@3 = `1.00`** | **Required Term Coverage = `1.00`** | **Avg Retrieval Latency = `0.436 ms`**
- **Red-Team Prompt-Injection Firewall (`5` adversarial probes)**: **`5 / 5` blocked (`100%`)**
- **LLM Modes**: Runs `offline-deterministic` out of the box with zero external API keys required, and upgrades seamlessly when `ANTHROPIC_API_KEY` is supplied.

### 4. PyTorch Autoencoder & PSI/KS Drift Gate ([`artifacts/mlops_drift_report.json`](artifacts/mlops_drift_report.json))
- **PyTorch `ReconciliationAutoencoder`**: `Linear(13->24->6->24->13) + LayerNorm + SiLU`, `18` epochs (`54.85 ms` train) — **ROC-AUC = `0.9997`**, **PR-AUC = `0.9998`**
- **PSI / KS Drift Detection (`PSI > 0.20`)**: Detected `3` shifted features (`max_psi = 7.2372` on `counterparty_hist_break_rate`) and triggered automated retraining.
- **Champion / Challenger Promotion Gate**: Champion accuracy dropped `98.92%` &rarr; `94.50%` under drift; retrained Challenger recovered to **`99.06%`** (`+4.56%`, **`promoted = true`**).

---

## Quick Start

### Option A: Local 4-Tier Stack
1. **PostgreSQL 16**:
   ```bash
   psql -U sachinchauhan -d postgres -c "CREATE DATABASE finops_rpa OWNER sachinchauhan;"
   psql -U sachinchauhan -d finops_rpa -f db/schema.sql
   psql -U sachinchauhan -d finops_rpa -f db/seed.sql
   ```
2. **Python RPA, Agent & SQL Worker (`:8103`)**:
   ```bash
   cd rpa-worker
   python3.11 -m venv .venv && source .venv/bin/activate
   pip install -r requirements.txt
   python rpa_cli.py --mode full-eval
   uvicorn app.main:app --host 0.0.0.0 --port 8103
   ```
3. **Java 21 Spring Boot Middle Tier (`:8083`)**:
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

### Option C: Microsoft Azure Deployment
```bash
az bicep build --file infra/azure/main.bicep --stdout > /dev/null
./scripts/deploy_azure.sh rg-finops-rpa eastus
```

---

## Verification & Quality Gates

- **Python (`rpa-worker/`)**: `ruff check .` (`All checks passed!`) and `pytest -v` — **`10 passed`** across `test_agents_rag.py`, `test_api.py`, `test_dq_mlops_sql.py`, `test_ml_classifier.py`, and `test_pipeline.py`.
- **Java (`backend-java/`)**: `mvn -B test` — **`6 passed, 0 failed, 0 errors`** (`MakerCheckerAndAgentTest`, `BatchOrchestrationServiceTest`, `ExceptionTriageServiceTest`, `RpaWorkerClientTest`, `ApiIntegrationTest`); `mvn -B package -DskipTests` succeeded.
- **React Frontend (`frontend/`)**: `npm run build` (`tsc -b && vite build`) — **`1,585` modules** transformed cleanly in **`622 ms`**.
- **Azure Bicep (`infra/azure/main.bicep`)**: `az bicep build --file infra/azure/main.bicep --stdout > /dev/null` succeeded (`AZURE_BICEP_OK`).
- **Live 4-Tier E2E Verification**: Verified Python `:8103` + Java `:8083` against live PostgreSQL 16 `finops_rpa` (`CSV` multipart ingestion -> `HTTP 201`, Maker-Checker `AUDITOR` & high-value `OPS_ANALYST` `HTTP 403` enforcement, LangGraph diagnosis + red-team prompt-injection block persisted in `agent_investigations`, live `v_stp_kpis` ROI aggregation, safe `EXPLAIN (ANALYZE, BUFFERS)` + `DELETE` AST block `HTTP 400`, MLOps & RAG eval endpoints).

---

## Documentation
- [System Architecture](docs/ARCHITECTURE.md)
- [RPA Workflow, Agentic RAG & MLOps Spec](docs/RPA_WORKFLOW_SPEC.md)
- [Operations & Cloud Runbook](docs/RUNBOOK.md)
