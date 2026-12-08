# RPA Workflow, Policy-RAG & MLOps Specification (v2.0)

## 1. Six-Stage RPA + Data Governance Pipeline

Every batch submitted via JSON, simulated generator, or multipart CSV (`POST /api/v1/batches/upload-csv`) traverses six stages:

1. **`INGEST_FEED`**
   - Computes composite intra-batch fingerprints `(expected_ledger_ref | feed_ref, rounded_amount, currency)` to detect duplicate transmissions (`seen_duplicate_count > 1`).
2. **`SCHEMA_VALIDATE` (DQ Contracts + PII/PCI Governance)**
   - Enforces declarative contracts (`DQ_NOT_NULL`, `DQ_VALID_ISO_CURRENCY`, `DQ_POSITIVE_BOUNDED_AMOUNT`, `DQ_POSITIVE_FX_RATE`) and scans unstructured counterparty text with Luhn mod-10 PAN detection and SSN/Email masking (salted SHA-256). Invalid rows quarantine directly to `DEAD_LETTER`.
3. **`FX_NORMALIZE`**
   - Normalizes native transaction amounts to USD using provided `fx_rate_to_usd` or fallback spot schedules (`EUR`, `GBP`, `JPY`, `CHF`, `CAD`, `AUD`, `SGD`).
4. **`DETERMINISTIC_RULE_MATCH`**
   - Extracts 13 engineered reconciliation features (`bps_variance`, `abs_amount_delta_usd`, `date_lag_hours`, `token_jaccard`, `fuzzy_levenshtein`, `counterparty_hist_break_rate`, `seen_duplicate_count`, rail code) and routes clean 3-way matches (`<= 0.01 bps`, `<= 6h`, `>= 0.85` Levenshtein, `dup == 1`) directly to `AUTO_SETTLED`.
5. **`ML_EXCEPTION_CLASSIFY`**
   - Vectorized `StandardScaler + CalibratedClassifierCV(HistGradientBoostingClassifier)` predicts six exception classes (`EXACT_MATCH`, `FX_ROUNDING`, `TIMING_LAG`, `FEE_VARIANCE`, `DUPLICATE_ENTRY`, `CRITICAL_BREAK`) plus calibrated confidence scores.
6. **`AUTO_SETTLE_OR_ESCALATE`**
   - Deterministic & confidence-gated routing:
     - `FX_ROUNDING`: `bps <= 5.0`, `delta <= $50`, `conf >= 0.85` -> `AUTO_RECONCILED`
     - `TIMING_LAG`: `bps <= 0.5`, `lag <= 24h`, `conf >= 0.90` -> `AUTO_RECONCILED`
     - `FEE_VARIANCE`: `delta <= $35`, `conf >= 0.92` -> `AUTO_RECONCILED`
     - Unmapped high-value orphans (`>= $100,000`) or DQ failures -> `DEAD_LETTER`
     - Remaining breaks (`DUPLICATE_ENTRY`, `CRITICAL_BREAK`, large fees, extended T+N lags) -> `HITL_REQUIRED`

---

## 2. LangGraph Rule-Based Break Investigator & Policy RAG

Triggered from the Workbench or `POST /api/v1/exceptions/{id}/investigate`. Four fixed steps run in order; each is a rule-based Python function, and no LLM is called:
1. **`EvidenceCollectorAgent`**: Masks any PII in question/counterparty fields and runs a 5-pattern regex prompt-injection check (short-circuiting to `BLOCKED_BY_GUARDRAIL` on jailbreak/override attempts).
2. **`PolicyRagAgent`**: Queries 4 Custodian SOP policy docs (`POL-SETTLE-01`, `POL-FX-02`, `POL-FEE-03`, `POL-DUP-04`) using Hybrid `BM25Okapi` + `TfidfVectorizer` cosine Reciprocal Rank Fusion (RRF).
3. **`CriticGuardrailAgent`**: Validates Maker-Checker escalation (`amountDeltaUsd > $5,000` or `CRITICAL_BREAK`) and blocks auto-posting of duplicates (`NO_AUTO_POST_DUPLICATE`).
4. **`SynthesisVerifierAgent`**: Fills a root-cause summary template from the evidence and retrieved policy text (no LLM call), scores lexical faithfulness against retrieved SOP excerpts, and persists trace/citations to PostgreSQL `agent_investigations`.

---

## 3. PyTorch Autoencoder & Drift Promotion Gate

- **PyTorch Recon Autoencoder (`mlops_drift.py`)**: Unsupervised `Linear(13->24->6->24->13) + LayerNorm + SiLU` reconstructs normal matching pairs (`EXACT_MATCH`) and flags anomalous breaks by reconstruction MSE.
- **Drift & Champion/Challenger Gate**: Compares the training data with a simulated stressed batch using Population Stability Index (`PSI > 0.20`) and two-sample Kolmogorov-Smirnov (`KS`), retrains a Challenger `HistGradientBoostingClassifier` when drift fires, and promotes only if Challenger holdout accuracy beats Champion on drifted data.
