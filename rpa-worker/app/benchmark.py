from __future__ import annotations

import json
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import numpy as np

from app.config import settings
from app.data_generator import COUNTERPARTIES, CURRENCIES, generate_training_dataset
from app.ml_classifier import FX_SPOT_FALLBACK, ExceptionTriageModel
from app.pipeline import execute_rpa_pipeline
from app.schemas import FeedItemInput, LedgerContext, ProcessBatchRequest


def _build_benchmark_batch(n_pairs: int = 2000, seed: int = 101) -> ProcessBatchRequest:
    rng = np.random.default_rng(seed)
    now = datetime.now(UTC)
    profiles = ["EXACT_MATCH", "FX_ROUNDING", "TIMING_LAG", "FEE_VARIANCE", "DUPLICATE_ENTRY", "CRITICAL_BREAK"]
    probs = [0.54, 0.14, 0.12, 0.08, 0.06, 0.06]
    chosen = rng.choice(profiles, size=n_pairs, p=probs)

    items: list[FeedItemInput] = []
    for i, prof in enumerate(chosen):
        cp_name, rail, hist = COUNTERPARTIES[i % len(COUNTERPARTIES)]
        curr = CURRENCIES[i % len(CURRENCIES)]
        fx_rate = FX_SPOT_FALLBACK[curr]
        amount = round(float(rng.uniform(25000.0, 2000000.0)), 2)
        usd_eq = round(amount * fx_rate, 4)
        v_date = now - timedelta(hours=10)
        ledger = LedgerContext(
            ledger_ref=f"LDG-BM-{i:05d}",
            account_id=f"CUST-BM-{i % 40:03d}",
            counterparty=cp_name,
            rail=rail,
            currency=curr,
            amount=amount,
            usd_equivalent=usd_eq,
            value_date=v_date,
        )
        feed_ref = f"FEED-BM-{i:05d}"

        if prof == "EXACT_MATCH":
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=ledger.ledger_ref,
                    account_id=ledger.account_id,
                    counterparty=cp_name,
                    rail=rail,
                    currency=curr,
                    amount=amount,
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=v_date + timedelta(hours=1),
                    ledger_match=ledger,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=hist,
                )
            )
        elif prof == "FX_ROUNDING":
            curr_fx = curr if curr != "USD" else "EUR"
            rate_fx = FX_SPOT_FALLBACK[curr_fx]
            amt_fx = round(usd_eq / rate_fx, 2)
            ledger_fx = ledger.model_copy(update={"currency": curr_fx, "amount": amt_fx})
            jitter = round(amt_fx * float(rng.uniform(0.00005, 0.00025)), 2)
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=ledger.ledger_ref,
                    account_id=ledger.account_id,
                    counterparty=cp_name,
                    rail=rail,
                    currency=curr_fx,
                    amount=round(amt_fx + jitter, 2),
                    fx_rate_to_usd=rate_fx,
                    feed_timestamp=v_date + timedelta(hours=2),
                    ledger_match=ledger_fx,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=hist,
                )
            )
        elif prof == "TIMING_LAG":
            lag_h = float(rng.uniform(12.0, 48.0))
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=ledger.ledger_ref,
                    account_id=ledger.account_id,
                    counterparty=cp_name,
                    rail=rail,
                    currency=curr,
                    amount=amount,
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=v_date + timedelta(hours=lag_h),
                    ledger_match=ledger,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=hist,
                )
            )
        elif prof == "FEE_VARIANCE":
            fee_usd = float(rng.uniform(15.0, 320.0))
            fee_curr = round(fee_usd / fx_rate, 2)
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=ledger.ledger_ref,
                    account_id=ledger.account_id,
                    counterparty=cp_name,
                    rail=rail,
                    currency=curr,
                    amount=round(max(amount - fee_curr, 1.0), 2),
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=v_date + timedelta(hours=2),
                    ledger_match=ledger,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=hist,
                )
            )
        elif prof == "DUPLICATE_ENTRY":
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=ledger.ledger_ref,
                    account_id=ledger.account_id,
                    counterparty=cp_name,
                    rail=rail,
                    currency=curr,
                    amount=amount,
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=v_date + timedelta(hours=1),
                    ledger_match=ledger,
                    seen_duplicate_count=2,
                    counterparty_hist_break_rate=hist,
                )
            )
        else:
            orphan = rng.random() < 0.4
            items.append(
                FeedItemInput(
                    feed_ref=feed_ref,
                    expected_ledger_ref=None if orphan else ledger.ledger_ref,
                    account_id=ledger.account_id,
                    counterparty="UNVERIFIED DESK" if orphan else cp_name,
                    rail=rail,
                    currency=curr,
                    amount=round(amount * float(rng.uniform(1.10, 1.35)), 2),
                    fx_rate_to_usd=fx_rate,
                    feed_timestamp=now,
                    ledger_match=None if orphan else ledger,
                    seen_duplicate_count=1,
                    counterparty_hist_break_rate=0.28,
                )
            )

    return ProcessBatchRequest(
        batch_code="BENCHMARK-BATCH-2000",
        idempotency_key="idem-benchmark-2000",
        source_system="INSTITUTIONAL_BENCHMARK_HARNESS",
        items=items,
    )


def run_training_and_benchmark(
    n_dataset_pairs: int = 20000,
    n_pipeline_pairs: int = 2000,
    model_path: Path | None = None,
    benchmark_path: Path | None = None,
) -> dict[str, Any]:
    target_model_path = model_path or settings.model_path
    target_benchmark_path = benchmark_path or settings.benchmark_path

    df = generate_training_dataset(n_samples=n_dataset_pairs, seed=42)
    model = ExceptionTriageModel()
    t_train = time.perf_counter()
    ml_metrics = model.train(df, random_state=42)
    train_ms = round((time.perf_counter() - t_train) * 1000.0, 2)
    model.save(target_model_path)

    bench_req = _build_benchmark_batch(n_pairs=n_pipeline_pairs, seed=101)
    bench_resp = execute_rpa_pipeline(bench_req, model)

    throughput_items_per_sec = round(
        n_pipeline_pairs / max(bench_resp.processing_duration_ms / 1000.0, 0.001),
        1,
    )

    payload: dict[str, Any] = {
        "generated_at": datetime.now(UTC).isoformat(),
        "dataset_size": n_dataset_pairs,
        "training_duration_ms": train_ms,
        "ml_evaluation": ml_metrics,
        "rpa_pipeline_benchmark": {
            "batch_size": n_pipeline_pairs,
            "processing_duration_ms": bench_resp.processing_duration_ms,
            "throughput_items_per_sec": throughput_items_per_sec,
            "auto_matched_count": bench_resp.summary.auto_matched_count,
            "auto_resolved_count": bench_resp.summary.auto_resolved_count,
            "hitl_required_count": bench_resp.summary.hitl_required_count,
            "dlq_count": bench_resp.summary.dlq_count,
            "stp_rate_pct": bench_resp.summary.stp_rate_pct,
            "estimated_hours_saved": bench_resp.summary.estimated_hours_saved,
            "pipeline_steps": [s.model_dump() for s in bench_resp.pipeline_steps],
        },
    }

    target_benchmark_path.parent.mkdir(parents=True, exist_ok=True)
    target_benchmark_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return payload
