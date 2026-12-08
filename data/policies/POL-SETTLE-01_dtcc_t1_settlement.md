---
policy_id: POL-SETTLE-01
title: DTCC & Custody T+1 Settlement Timing Standard
owner: Global Custody Settlement Operations
effective_date: 2026-01-01
---

# POL-SETTLE-01: DTCC & Custody T+1 Settlement Timing Standard

## 1. T+1 Settlement Cutoffs & Timing Skew Window
- Under North American T+1 settlement (`CUSTODY_DTCC`, `FEDWIRE`, `ACH_NACHA`), custody feed confirmations frequently arrive between **6 hours and 24 hours** after trade-date ledger booking due to custodian batch cutoffs and time-zone handoffs (APAC/EMEA/AMER).
- A **TIMING_LAG** discrepancy with basis-point variance `<= 0.50 bps` and `date_lag_hours <= 24.0` may be auto-reconciled when calibrated ML confidence is `>= 0.90` and counterparty similarity is `>= 0.85`.

## 2. Escalation Beyond 24 Hours
- Timing skews exceeding **24.0 hours** (or T+2 CSDR penalty window for `SEPA_ISO20022`) MUST escalate to **`HITL_REQUIRED`** so settlement analysts verify pending fail-settlement exposure before market close.
- SLA breach threshold for open timing exceptions is **120 minutes** from batch ingestion.
