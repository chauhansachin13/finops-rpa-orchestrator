# System Architecture — FinOps RPA Orchestrator

## 1. Architectural Overview

FinOps RPA Orchestrator implements a four-tier institutional reconciliation and intelligent RPA architecture engineered for custody operations, multi-rail cash clearing, and corporate AP invoice matching:

```mermaid
flowchart LR
    UI["React 18 + TypeScript Workbench (:5183)"]
    API["Java 21 Spring Boot 3.4 Middle Tier (:8083)"]
    WORKER["Python 3.11 FastAPI RPA & ML Worker (:8103)"]
    DB[("PostgreSQL 16 finops_rpa (:5432)")]

    UI -->|"REST + CORS (/api/v1/*)"| API
    API -->|"JPA/Hibernate (ddl-auto=validate)"| DB
    API -->|"HTTP + Circuit Breaker + Exp Backoff"| WORKER
    WORKER -.->|"rpa_cli.py batch runner"| DB
```

## 2. Layer Responsibilities

### 2.1 PostgreSQL 16 Data Tier (`db/schema.sql`)
- **`ledger_entries`**: Internal system-of-record custody trades, cash wires, and AP invoices across `SWIFT_MT940`, `FEDWIRE`, `ACH_NACHA`, `SEPA_ISO20022`, `CUSTODY_DTCC`, and `ERP_AP_INVOICE`.
- **`rpa_batches` & `external_feed_items`**: Inbound statement/invoice batches enforced with unique `idempotency_key` constraints and normalized USD equivalents.
- **`rpa_bot_runs`**: Execution state machine (`QUEUED`, `RUNNING`, `SUCCEEDED`, `RETRYING`, `DEAD_LETTER`, `FAILED`), attempt counter, latency in ms, and serialized 6-stage pipeline trace.
- **`exception_cases`**: Breaks flagged for `AUTO_RECONCILED`, `HITL_REQUIRED`, `APPROVED_BY_OPS`, `REPLAYED_FROM_DLQ`, or `DEAD_LETTER`, protected by `@Version` optimistic locking (`version` column).
- **`audit_trail`**: Compliance ledger enforced as append-only at the database level via `trg_audit_trail_immutable` (`BEFORE UPDATE OR DELETE`).
- **Analytical Views**: `v_stp_kpis` (Straight-Through Processing %, hours saved at 6.5 min/item manual baseline) and `v_sla_risk_queue` (breach & countdown classification).

### 2.2 Java 21 + Spring Boot 3.4 Middle Tier (`backend-java/`, `:8083`)
- **Idempotent Ingestion & Dispatch**: Rejects duplicate submissions via `Idempotency-Key` header / body lookup (`200 OK` replay vs `201 Created`).
- **Resilient Worker Integration (`RpaWorkerClient`)**: Wraps `RestClient` calls to `:8103` with exponential backoff retries (`initialBackoffMs * 2^(attempt-1)`) and a stateful `CircuitBreakerState` (`CLOSED -> OPEN -> HALF_OPEN`).
- **Dead-Letter Queue Routing**: When retries exhaust or the circuit opens, the batch and bot run persist cleanly in `DEAD_LETTER` state with an operator-replayable `ExceptionCase`.
- **Scheduled SLA Breach Escalator (`SlaEscalationScheduler`)**: Periodically flags open `HITL_REQUIRED` and `DEAD_LETTER` cases past `sla_deadline`, elevates severity, and writes immutable audit events.
- **Optimistic Locking (`@Version`)**: Prevents concurrent operators from overwriting the same exception case (`409 Conflict`).

### 2.3 Python Intelligent RPA & ML Worker (`rpa-worker/`, `:8103`)
- Executes the 6-stage RPA pipeline (`INGEST_FEED -> SCHEMA_VALIDATE -> FX_NORMALIZE -> DETERMINISTIC_RULE_MATCH -> ML_EXCEPTION_CLASSIFY -> AUTO_SETTLE_OR_ESCALATE`).
- Scores break pairs with a calibrated `CalibratedClassifierCV(HistGradientBoostingClassifier)` trained on 13 engineered reconciliation features (basis-point variance, USD delta, signed/absolute date lag hours, token Jaccard & Levenshtein counterparty similarity, duplicate frequency, cross-currency flag, counterparty historical break rate, and settlement rail encoding).

### 2.4 React + TypeScript Operations Workbench (`frontend/`, `:5183`)
- Live KPI strip (STP %, Auto-Resolved count, Hours Saved ROI, SLA Compliance %, DLQ & Circuit Breaker status).
- RPA Pipeline Console (messy feed simulation, custom JSON batch ingestion, 6-stage execution telemetry, DLQ batch replay).
- 3-Way Reconciliation & HITL Queue with side-by-side Feed vs SQL Ledger diff drawer and one-click resolution / DLQ replay.
- Immutable Audit Trail Viewer and Core SQL Ledger explorer.
