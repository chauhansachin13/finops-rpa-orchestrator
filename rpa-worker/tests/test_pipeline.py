from datetime import UTC, datetime, timedelta

from app.data_generator import generate_training_dataset
from app.ml_classifier import ExceptionTriageModel
from app.pipeline import execute_rpa_pipeline
from app.schemas import FeedItemInput, LedgerContext, ProcessBatchRequest


def _trained_model() -> ExceptionTriageModel:
    df = generate_training_dataset(n_samples=2000, seed=11)
    model = ExceptionTriageModel()
    model.train(df, random_state=11)
    return model


def test_six_stage_pipeline_executes_and_routes_correctly() -> None:
    model = _trained_model()
    now = datetime.now(UTC)
    ledger = LedgerContext(
        ledger_ref="LDG-P-01",
        account_id="CUST-US-101",
        counterparty="State Street Bank & Trust",
        rail="SWIFT_MT940",
        currency="USD",
        amount=100000.0,
        usd_equivalent=100000.0,
        value_date=now - timedelta(hours=1),
    )

    exact = FeedItemInput(
        feed_ref="FEED-EXACT",
        expected_ledger_ref="LDG-P-01",
        account_id="CUST-US-101",
        counterparty="State Street Bank & Trust",
        rail="SWIFT_MT940",
        currency="USD",
        amount=100000.0,
        fx_rate_to_usd=1.0,
        feed_timestamp=now,
        ledger_match=ledger,
    )
    orphan_high = FeedItemInput(
        feed_ref="FEED-ORPHAN",
        expected_ledger_ref=None,
        account_id="CUST-US-999",
        counterparty="UNVERIFIED AGENT",
        rail="SWIFT_MT940",
        currency="USD",
        amount=250000.0,
        fx_rate_to_usd=1.0,
        feed_timestamp=now,
        ledger_match=None,
    )
    dup_a = exact.model_copy(update={"feed_ref": "FEED-DUP-1", "expected_ledger_ref": "LDG-DUP"})
    dup_b = exact.model_copy(update={"feed_ref": "FEED-DUP-2", "expected_ledger_ref": "LDG-DUP"})

    resp = execute_rpa_pipeline(
        ProcessBatchRequest(
            batch_code="TEST-BATCH-01",
            idempotency_key="idem-test-01",
            source_system="UNIT_TEST",
            items=[exact, orphan_high, dup_a, dup_b],
        ),
        model,
    )

    assert len(resp.pipeline_steps) == 6
    assert [s.step for s in resp.pipeline_steps] == [
        "INGEST_FEED",
        "SCHEMA_VALIDATE",
        "FX_NORMALIZE",
        "DETERMINISTIC_RULE_MATCH",
        "ML_EXCEPTION_CLASSIFY",
        "AUTO_SETTLE_OR_ESCALATE",
    ]
    assert resp.results[0].resolution_mode == "AUTO_SETTLED"
    assert resp.results[1].resolution_mode == "DEAD_LETTER"
    assert resp.results[2].predicted_category == "DUPLICATE_ENTRY"
    assert resp.results[2].resolution_mode == "HITL_REQUIRED"
    assert resp.summary.total_items == 4
    assert resp.summary.auto_matched_count == 1
    assert resp.summary.dlq_count == 1
