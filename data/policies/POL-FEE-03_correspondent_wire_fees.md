---
policy_id: POL-FEE-03
title: Correspondent Wire Fee & Maker-Checker Write-Off Authority
owner: Financial Control & Accounts Payable
effective_date: 2026-01-01
---

# POL-FEE-03: Correspondent Wire Fee & Maker-Checker Write-Off Authority

## 1. Automated Nostro / Wire Fee Accrual
- Correspondent banks (`SWIFT_MT940`, `FEDWIRE`) deduct intermediary lifting charges directly from settled cash legs.
- A **`FEE_VARIANCE`** break may be **`AUTO_RECONCILED`** under rule `RULE_FEE_ACCRUAL_TOLERANCE_35USD` ONLY when `abs_amount_delta_usd <= $35.00` and ML confidence is `>= 0.92`.

## 2. Maker-Checker Write-Off Thresholds
- Fee variances between **`$35.01` and `$5,000.00` USD** route to **`HITL_REQUIRED`** and may be written off by `OPS_ANALYST` or `OPS_CHECKER` with documented justification.
- Any fee write-off or manual ledger post where `amount_delta_usd > $5,000.00` MUST be approved by an independent **`OPS_CHECKER`** role (`403 Forbidden` enforced for `OPS_ANALYST` and `AUDITOR`).
- `AUDITOR` role is strictly read-only across all operational endpoints.
