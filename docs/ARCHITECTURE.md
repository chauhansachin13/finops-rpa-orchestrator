# System Architecture — FinOps RPA Orchestrator (v2.0)

## 1. Architectural Overview

**FinOps RPA Orchestrator** implements a 4-tier + Cloud Infrastructure institutional custody/AP reconciliation, Multi-Agent RAG diagnosis, PostgreSQL 16 Execution Plan Lab, and PyTorch MLOps platform:

```mermaid
flowchart LR
    UI["React 18 + TypeScript Workbench (:5183)"]
    API["Java 21 Spring Boot 3.4 Middle Tier (:8083)\nMaker-Checker RBAC | Circuit Breaker | CSV"]
    WORKER["Python 3.11 FastAPI Worker (:8103)\n6-Stage RPA | LangGraph Agent | PyTorch | EXPLAIN"]
    DB[("PostgreSQL 16 finops_rpa (:5432)\nCovering / Partial / BRIN Indexes")]
    AZ["Microsoft Azure Bicep\nContainer Apps + PG16 Flexible + Key Vault"]

    UI -->|"REST + X-FinOps-Role (/api/v1/*)"| API
    API -->|"JPA + v_stp_kpis + Agent Investigations"| DB
    API -->|"HTTP + Circuit Breaker + Exp Backoff"| WORKER
    WORKER -->|"Read-Only EXPLAIN + Benchmarks"| DB
    AZ -.->|"./scripts/deploy_azure.sh"| API
```

---

## 2. Layer Responsibilities

### 2.1 PostgreSQL 16 Data Tier (`db/schema.sql`)
- **`ledger_entries` & `external_feed_items`**: Core custody settlement & AP ledger vs inbound external feeds across `SWIFT_MT940`, `FEDWIRE`, `ACH_NACHA`, `SEPA_ISO20022`, `CUSTODY_DTCC`, and `ERP_AP_INVOICE`.
- **Advanced Indexing (`db/schema.sql`)**:
  - **Covering `INCLUDE` Index**: `idx_ledger_ref_cov (ledger_ref) INCLUDE (account_id, counterparty, currency, amount, usd_equivalent, settlement_status)` enables Index-Only Scans (`heap_fetches = 0`).
  - **Composite B-Tree**: `idx_feed_batch_status (batch_id, processing_status)` accelerates batch triage scans.
  - **Partial Index**: `idx_exc_open_partial ON exception_cases (sla_deadline ASC, amount_delta_usd DESC) WHERE resolution_mode IN ('HITL_REQUIRED', 'DEAD_LETTER')` keeps only actionable breaks indexed.
  - **BRIN Index**: `idx_feed_ts_brin USING brin (feed_timestamp)` compresses chronological range indexes by ~99% vs full B-Tree.
- **`agent_investigations` & Append-Only `audit_trail`**: Persists 4-agent LangGraph root-cause traces alongside an immutable compliance ledger enforced by `trg_audit_trail_immutable` (`BEFORE UPDATE OR DELETE`).
- **Analytical Views**: `v_stp_kpis`, `v_sla_risk_queue`, and `v_counterparty_break_stats` (live counterparty break rate history).

### 2.2 Java 21 + Spring Boot 3.4 Middle Tier (`backend-java/`, `:8083`)
- **Maker-Checker RBAC (`AccessControlService`)**: Enforces `X-FinOps-Role` (`OPS_CHECKER`, `OPS_ANALYST`, `AUDITOR`, `ADMIN`). Blocks `AUDITOR` on all writes (`403`), restricts `OPS_ANALYST` from approving breaks `> $5,000` or `CRITICAL_BREAK`, and requires `OPS_CHECKER` for DLQ replay and circuit-breaker reset.
- **CSV & JSON Idempotent Ingestion (`BatchOrchestrationService`)**: Supports `POST /api/v1/batches/upload-csv`, `Idempotency-Key` deduplication, batched `findByLedgerRefIn` + `toViews` (no N+1 queries), real counterparty historical break rates, and replay superseding (`SUPERSEDED_BY_REPLAY`).
- **Live SQL View Analytics (`AnalyticsService`)**: Reads `v_stp_kpis` directly on PostgreSQL (with automatic JPA fallback for isolated H2 test runs).
- **Resilient Worker Integration (`RpaWorkerClient`)**: Retries with exponential backoff, opens circuit breaker after consecutive failures, routes outages to `DEAD_LETTER`, and proxies LangGraph/MLOps/SQL endpoints.

### 2.3 Python 3.11 Intelligent RPA, Agentic RAG, PyTorch & SQL Worker (`rpa-worker/`, `:8103`)
- **6-Stage RPA & DQ Pipeline**: Enforces declarative Data Quality contracts + salted SHA-256 / Luhn mod-10 PII masking (`dq_governance.py`), normalized FX math, deterministic exact matching, and `StandardScaler + CalibratedClassifierCV(HistGradientBoostingClassifier)`.
- **LangGraph Policy-RAG Break Investigator (`app/agents/break_investigator.py`)**: 4-node `StateGraph` (`EvidenceCollectorAgent -> PolicyRagAgent -> CriticGuardrailAgent -> SynthesisVerifierAgent`) grounded in 4 Custodian SOP markdown policies via hybrid `BM25Okapi` + `TfidfVectorizer` Reciprocal Rank Fusion (`policy_rag.py`) with OWASP prompt-injection firewalls. Defaults safely to `offline-deterministic` with optional `ANTHROPIC_API_KEY` synthesis.
- **PyTorch Autoencoder & PSI/KS Drift Engine (`mlops_drift.py`)**: `Linear(13->24->6->24->13)+LayerNorm+SiLU` anomaly autoencoder plus automated PSI/KS drift checks and Champion/Challenger promotion gating.
- **SQL Profiler (`sql_profiler.py`)**: Single-statement `SELECT` AST validator + `SET TRANSACTION READ ONLY` `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` runner + 120k-row PostgreSQL benchmark suite.

### 2.4 React + TypeScript Workbench (`frontend/`, `:5183`) & Azure IaC (`infra/azure/`)
- **Workbench UI**: RBAC role switcher (`OPS_CHECKER` / `OPS_ANALYST` / `AUDITOR`), CSV statement uploader, LangGraph investigation panel inside the 3-way diff drawer, **SQL Tuning Lab**, and **AI & MLOps Guardrails** view.
- **Microsoft Azure Bicep (`infra/azure/main.bicep`)**: Deploys Container Apps, PostgreSQL 16 Flexible Server, ACR, Key Vault, Log Analytics, and Application Insights.
