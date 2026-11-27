# Copilot & Engineering Conventions — FinOps RPA Orchestrator

## Architecture Boundaries
- **PostgreSQL 16 (`db/`)**: Canonical source of truth (`ledger_entries`, `rpa_batches`, `external_feed_items`, `rpa_bot_runs`, `exception_cases`, `audit_trail`). Never mutate `audit_trail` rows; database triggers reject `UPDATE`/`DELETE`.
- **Java 21 Spring Boot 3.4 Middle Tier (`backend-java/`, port `8083`)**: Owns REST API, idempotency-key enforcement, `@Version` optimistic locking, `@Scheduled` SLA breach escalation, circuit-breaker + exponential backoff retries to the Python worker, and Dead-Letter Queue (`DEAD_LETTER`) persistence.
- **Python Intelligent RPA Worker (`rpa-worker/`, port `8103`)**: Stateless execution & ML inference microservice (`INGEST_FEED -> SCHEMA_VALIDATE -> FX_NORMALIZE -> DETERMINISTIC_RULE_MATCH -> ML_EXCEPTION_CLASSIFY -> AUTO_SETTLE_OR_ESCALATE`).
- **React TypeScript Workbench (`frontend/`, port `5183`)**: Communicates strictly with the Java middle tier on `:8083` (never directly with Postgres or `:8103`).

## Coding & Verification Standards
- Java: Use Java 21 features (records, switch expressions), keep controllers thin, enforce `@Transactional` on state mutations, validate Hibernate mappings (`ddl-auto: validate`) against `db/schema.sql`. Run `mvn -B test`.
- Python: Type-annotate all modules, keep FastAPI Pydantic v2 schemas aligned with Java `WorkerDtos`, format/lint with `ruff check .`, and test with `pytest -v`.
- Frontend: Strict TypeScript (`tsc -b`), `tabular-nums` for all financial figures and percentages, zero mock-only screens. Run `npm run build`.
- Never fabricate test results, STP rates, or ML evaluation metrics in docs or PRs; cite only verified outputs.
