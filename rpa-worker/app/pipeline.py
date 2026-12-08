from __future__ import annotations

import time
from collections import Counter

from app.config import settings
from app.dq_governance import mask_pii_text, validate_feed_dq_contract
from app.ml_classifier import (
    ExceptionTriageModel,
    compute_usd_equivalent,
    extract_features_from_item,
    levenshtein_similarity,
)
from app.schemas import (
    BatchSummary,
    FeedItemInput,
    ItemReconciliationResult,
    PipelineStepResult,
    ProcessBatchRequest,
    ProcessBatchResponse,
    ResolutionMode,
    SeverityLevel,
)

PIPELINE_STAGES: tuple[str, ...] = (
    "INGEST_FEED",
    "SCHEMA_VALIDATE",
    "FX_NORMALIZE",
    "DETERMINISTIC_RULE_MATCH",
    "ML_EXCEPTION_CLASSIFY",
    "AUTO_SETTLE_OR_ESCALATE",
)


def _severity_for(category: str, amount_delta_usd: float, resolution_mode: str) -> SeverityLevel:
    if resolution_mode == "DEAD_LETTER" or category == "CRITICAL_BREAK":
        return "CRITICAL"
    if category == "DUPLICATE_ENTRY" or amount_delta_usd >= 2500.0:
        return "HIGH"
    if category in {"FEE_VARIANCE", "TIMING_LAG"}:
        return "MEDIUM"
    return "LOW"


def determine_routing(
    item: FeedItemInput,
    predicted_category: str,
    ml_confidence: float,
    amount_delta_usd: float,
    bps_variance: float,
    date_lag_hours: float,
    schema_valid: bool,
) -> tuple[ResolutionMode, str, str]:
    if not schema_valid:
        return "DEAD_LETTER", "RULE_SCHEMA_VALIDATION_FAILED", "Invalid feed schema routed to Dead-Letter Queue"

    if item.seen_duplicate_count > 1:
        return (
            "HITL_REQUIRED",
            "RULE_DUPLICATE_INVOICE_OR_REF",
            f"Duplicate reference count={item.seen_duplicate_count}; escalated to ops review",
        )

    if item.ledger_match is None:
        if amount_delta_usd >= 100000.0:
            return (
                "DEAD_LETTER",
                "RULE_UNMAPPED_HIGH_VALUE_ORPHAN",
                "Unmapped high-value feed item (>= $100k) routed to DLQ for replay",
            )
        return (
            "HITL_REQUIRED",
            "RULE_UNMAPPED_ORPHAN_FEED",
            "No matching internal ledger entry found",
        )

    cp_sim = levenshtein_similarity(item.counterparty, item.ledger_match.counterparty)
    if bps_variance <= 0.01 and date_lag_hours <= 6.0 and cp_sim >= 0.85:
        return (
            "AUTO_SETTLED",
            "RULE_EXACT_3WAY_MATCH",
            "Deterministic exact 3-way match within 0.01 bps and 6h settlement window",
        )

    if predicted_category == "FX_ROUNDING" and bps_variance <= 5.0 and amount_delta_usd <= 50.0 and ml_confidence >= 0.85:
        return (
            "AUTO_RECONCILED",
            "RULE_FX_TOLERANCE_5BPS",
            f"ML-verified FX rounding variance ({bps_variance:.2f} bps) auto-posted",
        )

    if predicted_category == "TIMING_LAG" and bps_variance <= 0.5 and date_lag_hours <= 24.0 and ml_confidence >= 0.90:
        return (
            "AUTO_RECONCILED",
            "RULE_T1_TIMING_WINDOW_24H",
            f"ML-verified T+1 timing skew ({date_lag_hours:.1f}h) auto-reconciled",
        )

    if predicted_category == "FEE_VARIANCE" and amount_delta_usd <= 35.0 and ml_confidence >= 0.92:
        return (
            "AUTO_RECONCILED",
            "RULE_FEE_ACCRUAL_TOLERANCE_35USD",
            f"ML-verified custodian wire fee (${amount_delta_usd:.2f}) auto-accrued",
        )

    return (
        "HITL_REQUIRED",
        f"RULE_ESCALATE_{predicted_category}",
        f"Escalated to HITL queue ({predicted_category}, delta=${amount_delta_usd:.2f}, conf={ml_confidence:.2%})",
    )


def execute_rpa_pipeline(
    request: ProcessBatchRequest,
    model: ExceptionTriageModel,
) -> ProcessBatchResponse:
    total_start = time.perf_counter()
    steps: list[PipelineStepResult] = []
    items = request.items
    total_count = len(items)

    # 1. INGEST_FEED
    t0 = time.perf_counter()
    ref_counts = Counter(
        (item.expected_ledger_ref or item.feed_ref, round(item.amount, 2), item.currency.upper())
        for item in items
    )
    enriched_items: list[FeedItemInput] = []
    for item in items:
        key = (item.expected_ledger_ref or item.feed_ref, round(item.amount, 2), item.currency.upper())
        dup_count = max(item.seen_duplicate_count, ref_counts[key])
        enriched_items.append(item.model_copy(update={"seen_duplicate_count": dup_count}))
    steps.append(
        PipelineStepResult(
            step="INGEST_FEED",
            status="COMPLETED",
            duration_ms=max(1, int((time.perf_counter() - t0) * 1000)),
            records_in=total_count,
            records_out=len(enriched_items),
            notes=f"Ingested {total_count} feed records from {request.source_system}",
        )
    )

    # 2. SCHEMA_VALIDATE (Declarative DQ Contract + PII Governance Masking)
    t1 = time.perf_counter()
    validity_flags: list[bool] = []
    invalid_count = 0
    pii_masked_total = 0
    sanitized_items: list[FeedItemInput] = []
    for item in enriched_items:
        valid, _violations = validate_feed_dq_contract(item)
        masked_cp, cp_counts = mask_pii_text(item.counterparty)
        pii_masked_total += sum(cp_counts.values())
        sanitized_items.append(item.model_copy(update={"counterparty": masked_cp}))
        validity_flags.append(valid)
        if not valid:
            invalid_count += 1
    enriched_items = sanitized_items
    steps.append(
        PipelineStepResult(
            step="SCHEMA_VALIDATE",
            status="COMPLETED_WITH_WARNINGS" if invalid_count else "COMPLETED",
            duration_ms=max(1, int((time.perf_counter() - t1) * 1000)),
            records_in=total_count,
            records_out=total_count - invalid_count,
            notes=f"DQ validated ({total_count - invalid_count} valid, {invalid_count} quarantined, {pii_masked_total} PII masked)",
        )
    )

    # 3. FX_NORMALIZE
    t2 = time.perf_counter()
    usd_values = [
        compute_usd_equivalent(item.amount, item.currency, item.fx_rate_to_usd)
        for item in enriched_items
    ]
    steps.append(
        PipelineStepResult(
            step="FX_NORMALIZE",
            status="COMPLETED",
            duration_ms=max(1, int((time.perf_counter() - t2) * 1000)),
            records_in=total_count,
            records_out=total_count,
            notes="Normalized multi-currency amounts to USD equivalents",
        )
    )

    # 4. DETERMINISTIC_RULE_MATCH
    t3 = time.perf_counter()
    deterministic_matches = 0
    extracted_list: list[dict[str, float]] = []
    for item in enriched_items:
        feats = extract_features_from_item(item)
        extracted_list.append(feats)
        if (
            feats["has_ledger_match"] == 1.0
            and feats["bps_variance"] <= 0.01
            and feats["date_lag_hours"] <= 6.0
            and feats["is_duplicate_ref"] == 0.0
            and feats["fuzzy_levenshtein"] >= 0.85
        ):
            deterministic_matches += 1
    steps.append(
        PipelineStepResult(
            step="DETERMINISTIC_RULE_MATCH",
            status="COMPLETED",
            duration_ms=max(1, int((time.perf_counter() - t3) * 1000)),
            records_in=total_count,
            records_out=total_count,
            notes=f"Matched {deterministic_matches} exact 3-way items; forwarding {total_count - deterministic_matches} for ML triage",
        )
    )

    # 5. ML_EXCEPTION_CLASSIFY
    t4 = time.perf_counter()
    ml_predictions = model.predict_batch(enriched_items, precomputed_features=extracted_list)
    steps.append(
        PipelineStepResult(
            step="ML_EXCEPTION_CLASSIFY",
            status="COMPLETED",
            duration_ms=max(1, int((time.perf_counter() - t4) * 1000)),
            records_in=total_count,
            records_out=total_count,
            notes="Evaluated calibrated HistGradientBoostingClassifier probabilities across 6 break categories",
        )
    )

    # 6. AUTO_SETTLE_OR_ESCALATE
    t5 = time.perf_counter()
    results: list[ItemReconciliationResult] = []
    auto_matched = 0
    auto_resolved = 0
    hitl_required = 0
    dlq_count = 0

    for item, valid, usd_eq, feats, (pred_cat, conf, prob_map) in zip(
        enriched_items, validity_flags, usd_values, extracted_list, ml_predictions, strict=True
    ):
        # Deterministic exact match overrides category cleanly to EXACT_MATCH
        if (
            valid
            and feats["has_ledger_match"] == 1.0
            and feats["bps_variance"] <= 0.01
            and feats["date_lag_hours"] <= 6.0
            and feats["is_duplicate_ref"] == 0.0
            and feats["fuzzy_levenshtein"] >= 0.85
        ):
            final_cat = "EXACT_MATCH"
            final_conf = max(conf, 0.995)
        elif item.seen_duplicate_count > 1:
            final_cat = "DUPLICATE_ENTRY"
            final_conf = max(conf, prob_map.get("DUPLICATE_ENTRY", conf))
        elif item.ledger_match is None:
            final_cat = "CRITICAL_BREAK"
            final_conf = max(conf, prob_map.get("CRITICAL_BREAK", conf))
        else:
            final_cat = pred_cat
            final_conf = conf

        resolution_mode, rule_matched, notes = determine_routing(
            item=item,
            predicted_category=final_cat,
            ml_confidence=final_conf,
            amount_delta_usd=feats["abs_amount_delta_usd"],
            bps_variance=feats["bps_variance"],
            date_lag_hours=feats["date_lag_hours"],
            schema_valid=valid,
        )

        if resolution_mode == "AUTO_SETTLED":
            auto_matched += 1
        elif resolution_mode == "AUTO_RECONCILED":
            auto_resolved += 1
        elif resolution_mode == "DEAD_LETTER":
            dlq_count += 1
        else:
            hitl_required += 1

        results.append(
            ItemReconciliationResult(
                feed_ref=item.feed_ref,
                expected_ledger_ref=item.expected_ledger_ref,
                matched_ledger_ref=item.ledger_match.ledger_ref if item.ledger_match else None,
                discrepancy_profile=final_cat,
                predicted_category=final_cat,  # type: ignore[arg-type]
                ml_confidence=round(final_conf, 4),
                class_probabilities=prob_map,
                rule_matched=rule_matched,
                severity=_severity_for(final_cat, feats["abs_amount_delta_usd"], resolution_mode),
                resolution_mode=resolution_mode,
                usd_equivalent=usd_eq,
                amount_delta_usd=round(feats["abs_amount_delta_usd"], 4),
                bps_variance=round(feats["bps_variance"], 4),
                date_lag_hours=round(feats["date_lag_hours"], 2),
                notes=notes,
            )
        )

    steps.append(
        PipelineStepResult(
            step="AUTO_SETTLE_OR_ESCALATE",
            status="COMPLETED_WITH_WARNINGS" if dlq_count else "COMPLETED",
            duration_ms=max(1, int((time.perf_counter() - t5) * 1000)),
            records_in=total_count,
            records_out=total_count,
            notes=f"Auto-settled={auto_matched}, ML auto-reconciled={auto_resolved}, HITL={hitl_required}, DLQ={dlq_count}",
        )
    )

    stp_items = auto_matched + auto_resolved
    stp_pct = round((stp_items / total_count) * 100.0, 2) if total_count else 0.0
    hours_saved = round(stp_items * (settings.manual_minutes_per_item / 60.0), 2)
    total_ms = max(1, int((time.perf_counter() - total_start) * 1000))

    return ProcessBatchResponse(
        batch_code=request.batch_code,
        worker_node=settings.worker_node,
        pipeline_steps=steps,
        processing_duration_ms=total_ms,
        results=results,
        summary=BatchSummary(
            total_items=total_count,
            auto_matched_count=auto_matched,
            auto_resolved_count=auto_resolved,
            hitl_required_count=hitl_required,
            dlq_count=dlq_count,
            stp_rate_pct=stp_pct,
            estimated_hours_saved=hours_saved,
        ),
    )
