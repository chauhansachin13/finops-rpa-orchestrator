from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import numpy as np
import pandas as pd

from app.ml_classifier import (
    FEATURE_COLUMNS,
    FX_SPOT_FALLBACK,
    RAIL_MAP,
    levenshtein_similarity,
    token_jaccard,
)
from app.schemas import FeedItemInput, LedgerContext

COUNTERPARTIES: list[tuple[str, str, float]] = [
    ("State Street Bank & Trust", "CUSTODY_DTCC", 0.02),
    ("Euroclear Bank SA/NV", "SEPA_ISO20022", 0.03),
    ("BNY Mellon Custody", "SWIFT_MT940", 0.04),
    ("Nomura Trust & Banking", "SWIFT_MT940", 0.03),
    ("JPMorgan Chase Clearing", "FEDWIRE", 0.05),
    ("DTCC Institutional Clearing", "CUSTODY_DTCC", 0.015),
    ("Citibank N.A. London", "SWIFT_MT940", 0.045),
    ("RBC Investor Services", "SWIFT_MT940", 0.035),
    ("Bloomberg Finance L.P.", "ERP_AP_INVOICE", 0.06),
    ("Snowflake Computing Inc.", "ACH_NACHA", 0.055),
    ("UBS Switzerland AG", "SWIFT_MT940", 0.04),
    ("Refinitiv US LLC", "ERP_AP_INVOICE", 0.03),
]

CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD"]


def _mutate_counterparty(name: str, rng: np.random.Generator, mild: bool = True) -> str:
    if mild:
        choice = rng.integers(0, 3)
        if choice == 0:
            return name
        if choice == 1:
            return name.replace("&", "and").replace(".", "")
        return f"{name} OPS"
    return rng.choice(["UNKNOWN CLEARING AGENT", "UNVERIFIED SETTLEMENT DESK", "LEGACY VENDOR PROXY"])


def generate_training_dataset(n_samples: int = 20000, seed: int = 42) -> pd.DataFrame:
    """Generates a realistic institutional custody/AP reconciliation dataset with overlapping boundaries."""
    rng = np.random.default_rng(seed)
    probs = [0.54, 0.14, 0.12, 0.08, 0.06, 0.06]
    labels = rng.choice(
        ["EXACT_MATCH", "FX_ROUNDING", "TIMING_LAG", "FEE_VARIANCE", "DUPLICATE_ENTRY", "CRITICAL_BREAK"],
        size=n_samples,
        p=probs,
    )

    rows: list[dict[str, float | str]] = []
    for label in labels:
        cp_name, rail, base_break = COUNTERPARTIES[int(rng.integers(0, len(COUNTERPARTIES)))]
        rail_code = RAIL_MAP.get(rail, 1.0)
        currency = str(rng.choice(CURRENCIES, p=[0.48, 0.20, 0.12, 0.08, 0.06, 0.06]))
        fx_cross = 1.0 if currency != "USD" else 0.0
        principal_usd = float(np.exp(rng.uniform(np.log(15000.0), np.log(4500000.0))))

        has_ledger = 1.0
        seen_dup = 1.0
        hist_break = float(np.clip(base_break + rng.normal(0.0, 0.015), 0.005, 0.45))

        if label == "EXACT_MATCH":
            bps = float(rng.uniform(0.0, 0.015))
            signed_lag = float(rng.normal(0.5, 2.0))
            cp_feed = _mutate_counterparty(cp_name, rng, mild=True)
        elif label == "FX_ROUNDING":
            currency = str(rng.choice(["EUR", "GBP", "JPY", "CHF", "CAD"]))
            fx_cross = 1.0
            bps = float(np.clip(rng.gamma(1.6, 1.4), 0.02, 5.5))
            signed_lag = float(rng.normal(1.2, 3.0))
            cp_feed = _mutate_counterparty(cp_name, rng, mild=True)
        elif label == "TIMING_LAG":
            bps = float(rng.uniform(0.0, 0.8))
            direction = 1.0 if rng.random() > 0.25 else -1.0
            signed_lag = float(direction * rng.uniform(11.0, 72.0))
            cp_feed = _mutate_counterparty(cp_name, rng, mild=True)
        elif label == "FEE_VARIANCE":
            fee_usd = float(rng.uniform(18.0, 480.0))
            bps = float(np.clip((fee_usd / principal_usd) * 10000.0, 1.8, 75.0))
            signed_lag = float(rng.normal(2.5, 4.5))
            cp_feed = _mutate_counterparty(cp_name, rng, mild=True)
        elif label == "DUPLICATE_ENTRY":
            bps = float(rng.uniform(0.0, 0.2))
            signed_lag = float(rng.uniform(0.1, 8.0))
            seen_dup = float(rng.integers(2, 5))
            cp_feed = cp_name
            hist_break = float(np.clip(hist_break + 0.05, 0.01, 0.5))
        else:  # CRITICAL_BREAK
            orphan = rng.random() < 0.35
            if orphan:
                has_ledger = 0.0
                bps = 10000.0
                signed_lag = float(rng.uniform(24.0, 96.0))
                cp_feed = _mutate_counterparty(cp_name, rng, mild=False)
                hist_break = float(np.clip(rng.uniform(0.18, 0.55), 0.10, 0.80))
            else:
                bps = float(rng.uniform(65.0, 3500.0))
                signed_lag = float(rng.uniform(1.0, 40.0))
                cp_feed = _mutate_counterparty(cp_name, rng, mild=rng.random() > 0.5)
                hist_break = float(np.clip(rng.uniform(0.10, 0.45), 0.05, 0.80))

        abs_delta = principal_usd * (bps / 10000.0) if has_ledger > 0 else principal_usd
        delta_pct = (abs_delta / max(principal_usd, 1.0)) * 100.0

        row: dict[str, float | str] = {
            "has_ledger_match": has_ledger,
            "amount_delta_pct": float(min(delta_pct, 200.0)),
            "bps_variance": float(min(bps, 20000.0)),
            "abs_amount_delta_usd": float(abs_delta),
            "date_lag_hours": float(abs(signed_lag)),
            "signed_date_lag_hours": float(signed_lag),
            "fuzzy_jaccard": float(token_jaccard(cp_feed, cp_name)) if has_ledger > 0 else 0.0,
            "fuzzy_levenshtein": float(levenshtein_similarity(cp_feed, cp_name)) if has_ledger > 0 else 0.0,
            "is_duplicate_ref": 1.0 if seen_dup > 1.0 else 0.0,
            "seen_duplicate_count": seen_dup,
            "fx_cross_currency": fx_cross,
            "counterparty_hist_break_rate": hist_break,
            "rail_code": rail_code,
            "label": str(label),
        }
        rows.append(row)

    df = pd.DataFrame(rows, columns=[*FEATURE_COLUMNS, "label"])
    return df


def simulate_messy_feed_batch(
    count: int = 12,
    source_system: str = "CUSTODY_MT940_GATEWAY",
    seed: int | None = None,
    ledger_entries: list[LedgerContext] | None = None,
) -> tuple[str, list[FeedItemInput]]:
    """Generates a realistic messy external custodian/AP feed batch against real or synthetic ledger entries."""
    rng = np.random.default_rng(seed)
    now = datetime.now(UTC)
    batch_code = f"BATCH-{now.strftime('%Y%m%d-%H%M%S')}-{uuid4().hex[:4].upper()}"

    if not ledger_entries:
        ledger_entries = [
            LedgerContext(
                ledger_ref=f"LDG-SIM-{1000 + i}",
                account_id=f"CUST-GLOBAL-{100 + i}",
                counterparty=COUNTERPARTIES[i % len(COUNTERPARTIES)][0],
                rail=COUNTERPARTIES[i % len(COUNTERPARTIES)][1],
                currency=CURRENCIES[i % len(CURRENCIES)],
                amount=round(float(rng.uniform(45000, 1500000)), 2),
                usd_equivalent=0.0,
                value_date=now - timedelta(hours=int(rng.integers(4, 24))),
            )
            for i in range(max(count, 8))
        ]
        for entry in ledger_entries:
            rate = FX_SPOT_FALLBACK.get(entry.currency, 1.0)
            entry.usd_equivalent = round(entry.amount * rate, 4)

    profiles = ["EXACT_MATCH", "FX_ROUNDING", "TIMING_LAG", "FEE_VARIANCE", "DUPLICATE_ENTRY", "CRITICAL_BREAK"]
    profile_weights = [0.50, 0.16, 0.12, 0.10, 0.06, 0.06]
    chosen_profiles = rng.choice(profiles, size=count, p=profile_weights)

    items: list[FeedItemInput] = []
    for idx, prof in enumerate(chosen_profiles):
        base = ledger_entries[idx % len(ledger_entries)]
        fx_rate = FX_SPOT_FALLBACK.get(base.currency, 1.0)
        feed_ref = f"FEED-{now.strftime('%H%M%S')}-{idx + 1:03d}-{uuid4().hex[:4].upper()}"

        if prof == "EXACT_MATCH":
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=base.ledger_ref,
                    account_id=base.account_id,
                    counterparty=base.counterparty,
                    rail=base.rail,
                    currency=base.currency,
                    amount=base.amount,
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=base.value_date + timedelta(hours=1),
                    ledger_match=base,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=0.02,
                )
            )
        elif prof == "FX_ROUNDING":
            curr = base.currency if base.currency != "USD" else "EUR"
            rate = FX_SPOT_FALLBACK[curr]
            base_in_curr = round(base.usd_equivalent / rate, 2)
            jitter = round(base_in_curr * float(rng.uniform(0.00005, 0.00025)), 2)
            adj_ledger = base.model_copy(update={"currency": curr, "amount": base_in_curr})
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=base.ledger_ref,
                    account_id=base.account_id,
                    counterparty=base.counterparty,
                    rail=base.rail,
                    currency=curr,
                    amount=round(base_in_curr + jitter, 2),
                    fx_rate_to_usd=rate,
                    feed_timestamp=base.value_date + timedelta(hours=2),
                    ledger_match=adj_ledger,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=0.03,
                )
            )
        elif prof == "TIMING_LAG":
            lag_h = int(rng.integers(18, 42))
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=base.ledger_ref,
                    account_id=base.account_id,
                    counterparty=base.counterparty,
                    rail=base.rail,
                    currency=base.currency,
                    amount=base.amount,
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=base.value_date + timedelta(hours=lag_h),
                    ledger_match=base,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=0.04,
                )
            )
        elif prof == "FEE_VARIANCE":
            fee_in_curr = round(float(rng.uniform(65.0, 260.0)) / max(fx_rate, 0.005), 2)
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=base.ledger_ref,
                    account_id=base.account_id,
                    counterparty=base.counterparty,
                    rail=base.rail,
                    currency=base.currency,
                    amount=round(max(base.amount - fee_in_curr, 1.0), 2),
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=base.value_date + timedelta(hours=3),
                    ledger_match=base,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=0.06,
                )
            )
        elif prof == "DUPLICATE_ENTRY":
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=base.ledger_ref,
                    account_id=base.account_id,
                    counterparty=base.counterparty,
                    rail=base.rail,
                    currency=base.currency,
                    amount=base.amount,
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=base.value_date + timedelta(hours=1),
                    ledger_match=base,
                    seen_duplicate_count=2,
                    counterparty_hist_break_rate=0.08,
                )
            )
        else:  # CRITICAL_BREAK
            orphan = rng.random() < 0.45
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=None if orphan else base.ledger_ref,
                    account_id=base.account_id,
                    counterparty="UNVERIFIED CLEARING DESK" if orphan else base.counterparty,
                    rail=base.rail,
                    currency=base.currency,
                    amount=round(base.amount * float(rng.uniform(1.12, 1.35)), 2),
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=now,
                    ledger_match=None if orphan else base,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=0.25,
                )
            )

    return batch_code, items
