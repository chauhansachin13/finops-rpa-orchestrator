#!/usr/bin/env python3
"""Headless deterministic RPA Automation Bot & Full MLOps/RAG/SQL Benchmark CLI."""
from __future__ import annotations

import argparse
import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import psycopg

from app.benchmark import run_training_and_benchmark
from app.config import settings
from app.data_generator import simulate_messy_feed_batch
from app.ml_classifier import ExceptionTriageModel
from app.mlops_drift import run_mlops_and_drift_pipeline
from app.pipeline import execute_rpa_pipeline
from app.rag.evaluator import evaluate_policy_rag
from app.schemas import LedgerContext, ProcessBatchRequest
from app.sql_profiler import run_postgres_sql_benchmarks


def _load_or_train_model() -> ExceptionTriageModel:
    if settings.model_path.exists():
        return ExceptionTriageModel.load(settings.model_path)
    run_training_and_benchmark()
    return ExceptionTriageModel.load(settings.model_path)


def run_bot_against_postgres(count: int = 15, seed: int = 2026) -> dict[str, object]:
    model = _load_or_train_model()
    now = datetime.now(UTC)

    with psycopg.connect(settings.postgres_dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT ledger_ref, account_id, counterparty, rail, currency, amount, usd_equivalent, value_date
                FROM ledger_entries
                ORDER BY id ASC
                LIMIT 25
                """
            )
            rows = cur.fetchall()
            ledger_entries = [
                LedgerContext(
                    ledger_ref=r[0],
                    account_id=r[1],
                    counterparty=r[2],
                    rail=r[3],
                    currency=r[4],
                    amount=float(r[5]),
                    usd_equivalent=float(r[6]),
                    value_date=r[7],
                )
                for r in rows
            ]

            batch_code, items = simulate_messy_feed_batch(
                count=count,
                source_system="RPA_HEADLESS_CLI_BOT",
                seed=seed,
                ledger_entries=ledger_entries,
            )
            idem_key = f"idem-cli-{batch_code}"
            req = ProcessBatchRequest(
                batch_code=batch_code,
                idempotency_key=idem_key,
                source_system="RPA_HEADLESS_CLI_BOT",
                items=items,
            )
            resp = execute_rpa_pipeline(req, model)

            cur.execute(
                """
                INSERT INTO rpa_batches (
                    batch_code, idempotency_key, source_system, status,
                    total_items, auto_matched_count, auto_resolved_count, hitl_required_count,
                    dlq_count, stp_rate_pct, sla_deadline, created_by, completed_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (
                    batch_code,
                    idem_key,
                    req.source_system,
                    "COMPLETED" if resp.summary.hitl_required_count == 0 and resp.summary.dlq_count == 0 else "PARTIAL_EXCEPTION",
                    resp.summary.total_items,
                    resp.summary.auto_matched_count,
                    resp.summary.auto_resolved_count,
                    resp.summary.hitl_required_count,
                    resp.summary.dlq_count,
                    resp.summary.stp_rate_pct,
                    now + timedelta(hours=2),
                    "rpa-cli-bot",
                    now,
                ),
            )
            batch_id = cur.fetchone()[0]

            cur.execute(
                """
                INSERT INTO rpa_bot_runs (
                    batch_id, run_idempotency_key, worker_node, state, current_step,
                    attempt_count, records_processed, processing_duration_ms, pipeline_trace_json,
                    sla_deadline, started_at, finished_at
                ) VALUES (%s, %s, %s, 'SUCCEEDED', 'AUTO_SETTLE_OR_ESCALATE', 1, %s, %s, %s, %s, %s, %s)
                """,
                (
                    batch_id,
                    f"run-{idem_key}",
                    settings.worker_node,
                    resp.summary.total_items,
                    resp.processing_duration_ms,
                    json.dumps([s.model_dump() for s in resp.pipeline_steps]),
                    now + timedelta(hours=2),
                    now,
                    now,
                ),
            )

            ledger_id_map: dict[str, int] = {}
            cur.execute("SELECT ledger_ref, id FROM ledger_entries")
            for lref, lid in cur.fetchall():
                ledger_id_map[lref] = lid

            for item, res in zip(items, resp.results, strict=True):
                proc_status = (
                    "AUTO_SETTLED"
                    if res.resolution_mode in {"AUTO_SETTLED", "AUTO_RECONCILED"}
                    else ("DEAD_LETTER" if res.resolution_mode == "DEAD_LETTER" else "EXCEPTION_OPEN")
                )
                cur.execute(
                    """
                    INSERT INTO external_feed_items (
                        batch_id, feed_ref, expected_ledger_ref, account_id, counterparty, rail,
                        currency, amount, fx_rate_to_usd, usd_equivalent, feed_timestamp,
                        discrepancy_profile, processing_status
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING id
                    """,
                    (
                        batch_id,
                        item.feed_ref,
                        item.expected_ledger_ref,
                        item.account_id,
                        item.counterparty,
                        item.rail,
                        item.currency,
                        item.amount,
                        item.fx_rate_to_usd,
                        res.usd_equivalent,
                        item.feed_timestamp,
                        res.predicted_category,
                        proc_status,
                    ),
                )
                feed_id = cur.fetchone()[0]

                if res.resolution_mode != "AUTO_SETTLED":
                    case_code = f"EXC-{uuid4().hex[:8].upper()}"
                    exc_mode = "AUTO_RECONCILED" if res.resolution_mode == "AUTO_RECONCILED" else res.resolution_mode
                    cur.execute(
                        """
                        INSERT INTO exception_cases (
                            case_code, batch_id, external_feed_item_id, ledger_entry_id,
                            severity, predicted_category, ml_confidence, rule_matched,
                            amount_delta_usd, bps_variance, date_lag_hours,
                            resolution_mode, sla_breached, sla_deadline, resolution_notes
                        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, FALSE, %s, %s)
                        """,
                        (
                            case_code,
                            batch_id,
                            feed_id,
                            ledger_id_map.get(res.matched_ledger_ref or ""),
                            res.severity,
                            res.predicted_category,
                            res.ml_confidence,
                            res.rule_matched,
                            res.amount_delta_usd,
                            res.bps_variance,
                            res.date_lag_hours,
                            exc_mode,
                            now + timedelta(hours=2),
                            res.notes,
                        ),
                    )

            cur.execute(
                """
                INSERT INTO audit_trail (
                    event_uuid, entity_type, entity_id, action, actor, previous_state, new_state, details_json
                ) VALUES (%s, 'RPA_BATCH', %s, 'CLI_BOT_RECONCILIATION_COMPLETED', 'rpa-cli-bot', 'INGESTED', 'COMPLETED', %s)
                """,
                (
                    f"cli-evt-{uuid4().hex[:12]}",
                    batch_code,
                    json.dumps(resp.summary.model_dump()),
                ),
            )
        conn.commit()

    return {
        "batch_code": batch_code,
        "summary": resp.summary.model_dump(),
        "pipeline_steps": [s.model_dump() for s in resp.pipeline_steps],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="FinOps RPA Automation Bot, MLOps & SQL Benchmark CLI")
    parser.add_argument(
        "--mode",
        choices=["benchmark", "run-bot", "full-eval"],
        default="full-eval",
    )
    parser.add_argument("--dataset-size", type=int, default=20000)
    parser.add_argument("--batch-size", type=int, default=2000)
    parser.add_argument("--bot-items", type=int, default=16)
    parser.add_argument("--sql-rows", type=int, default=120000)
    args = parser.parse_args()

    if args.mode == "benchmark":
        result = run_training_and_benchmark(n_dataset_pairs=args.dataset_size, n_pipeline_pairs=args.batch_size)
        print(json.dumps(result, indent=2))
    elif args.mode == "run-bot":
        result = run_bot_against_postgres(count=args.bot_items)
        print(json.dumps(result, indent=2))
    else:
        rpa_res = run_training_and_benchmark(n_dataset_pairs=args.dataset_size, n_pipeline_pairs=args.batch_size)
        mlops_res = run_mlops_and_drift_pipeline(settings.artifacts_dir, dataset_size=args.dataset_size)
        rag_res = evaluate_policy_rag(settings.policies_dir, settings.rag_eval_path)
        sql_res = run_postgres_sql_benchmarks(settings.postgres_dsn, settings.sql_benchmark_path, row_count=args.sql_rows)
        print(
            json.dumps(
                {
                    "rpa_ml": rpa_res["ml_evaluation"],
                    "rpa_pipeline": rpa_res["rpa_pipeline_benchmark"],
                    "mlops_drift": mlops_res,
                    "rag_eval": rag_res,
                    "sql_benchmarks": sql_res,
                },
                indent=2,
            )
        )


if __name__ == "__main__":
    main()
