---
policy_id: POL-FX-02
title: Multi-Currency FX Rounding & Spot Tolerance Policy
owner: Treasury & Fund Accounting Control
effective_date: 2026-01-01
---

# POL-FX-02: Multi-Currency FX Rounding & Spot Tolerance Policy

## 1. Cross-Currency Rounding Tolerance
- Multi-currency settlements (`EUR`, `GBP`, `JPY`, `CHF`, `CAD`, `AUD`, `SGD`) converted into USD functional reporting exhibit minor spot-rate decimal truncation against custodian feeds.
- An **`FX_ROUNDING`** break is eligible for straight-through **`AUTO_RECONCILED`** posting ONLY when **all** conditions hold:
  1. `bps_variance <= 5.00 bps`
  2. `abs_amount_delta_usd <= $50.00`
  3. Calibrated ML confidence `>= 0.85`

## 2. High-Value FX Variance Controls
- Any cross-currency variance exceeding **`5.00 bps`** or **`$50.00`** MUST be routed to **`HITL_REQUIRED`** for Treasury FX rate verification (`spot_date` vs `value_date`).
- Variances exceeding **`$5,000.00` USD** require **Maker-Checker (`OPS_CHECKER`)** sign-off and cannot be approved by an `OPS_ANALYST`.
