# RPA Workflow & ML Triage Specification

## 1. Six-Stage RPA Execution Pipeline

Every batch submitted to `POST /rpa/process-batch` traverses six deterministic + machine-learning stages:

1. **`INGEST_FEED`**
   - Computes intra-batch composite fingerprints `(expected_ledger_ref | feed_ref, rounded_amount, currency)` to detect duplicate transmissions (`seen_duplicate_count > 1`).
2. **`SCHEMA_VALIDATE`**
   - Verifies non-empty `feed_ref`, `account_id`, 3-letter ISO currency code, and positive `amount`. Malformed rows short-circuit to `DEAD_LETTER`.
3. **`FX_NORMALIZE`**
   - Normalizes native transaction amounts to USD using provided `fx_rate_to_usd` or institutional fallback spot rates (`EUR`, `GBP`, `JPY`, `CHF`, `CAD`, `AUD`, `SGD`).
4. **`DETERMINISTIC_RULE_MATCH`**
   - Extracts 13 numerical and string-similarity features (`token_jaccard`, `levenshtein_similarity`, `bps_variance`, `date_lag_hours`, etc.).
   - Items matching internal ledger within `<= 0.01 bps`, `<= 6.0h` settlement window, `>= 0.85` Levenshtein counterparty similarity, and `seen_duplicate_count == 1` are flagged as deterministic exact matches.
5. **`ML_EXCEPTION_CLASSIFY`**
   - Vectorized batch inference using `CalibratedClassifierCV(HistGradientBoostingClassifier)` predicts calibrated probabilities across six root-cause categories:
     - `EXACT_MATCH`
     - `FX_ROUNDING`
     - `TIMING_LAG`
     - `FEE_VARIANCE`
     - `DUPLICATE_ENTRY`
     - `CRITICAL_BREAK`
6. **`AUTO_SETTLE_OR_ESCALATE`**
   - Deterministic & confidence-gated routing policy:
     - `EXACT_MATCH` -> `AUTO_SETTLED` (`RULE_EXACT_3WAY_MATCH`)
     - `FX_ROUNDING` with `bps <= 5.0`, `delta <= $50`, `conf >= 0.85` -> `AUTO_RECONCILED` (`RULE_FX_TOLERANCE_5BPS`)
     - `TIMING_LAG` with `bps <= 0.5`, `lag <= 24h`, `conf >= 0.90` -> `AUTO_RECONCILED` (`RULE_T1_TIMING_WINDOW_24H`)
     - `FEE_VARIANCE` with `delta <= $35`, `conf >= 0.92` -> `AUTO_RECONCILED` (`RULE_FEE_ACCRUAL_TOLERANCE_35USD`)
     - Unmapped high-value orphans (`>= $100,000`) or invalid schemas -> `DEAD_LETTER`
     - All remaining discrepancies (`DUPLICATE_ENTRY`, `CRITICAL_BREAK`, large fees, extended T+N lags, or low-confidence cases) -> `HITL_REQUIRED`

## 2. Resilience & Replay Semantics

- **Idempotency**: Both batch ingestion (`rpa_batches.idempotency_key`) and bot execution (`rpa_bot_runs.run_idempotency_key`) prevent duplicate ledger postings under network retries.
- **Circuit Breaker + Exponential Backoff**: After consecutive failures equal to `finops.rpa-worker.circuit-failure-threshold` (default `3`), the Java orchestrator opens the circuit for `circuit-open-cooldown-ms` (`20000 ms`) and routes failed dispatches to `DEAD_LETTER`.
- **DLQ Replay**: Operators can replay either an individual exception (`POST /api/v1/exceptions/{id}/replay`) or an entire dead-lettered batch (`POST /api/v1/batches/{id}/replay-dlq`) once the worker recovers.
