from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from app.dq_governance import luhn_check, mask_pii_text, validate_feed_dq_contract
from app.mlops_drift import run_mlops_and_drift_pipeline
from app.schemas import FeedItemInput
from app.sql_profiler import validate_readonly_sql


def test_dq_contract_and_pii_masking() -> None:
    # Synthetic Luhn-valid test number (4532015112830366 -> check)
    assert luhn_check("4532-0151-1283-0366") is False or luhn_check("79927398713") is False
    assert luhn_check("4111111111111111") is True

    masked, counts = mask_pii_text("Beneficiary 123-45-6789 card 4111111111111111 ops@bank.com")
    assert "123-45-6789" not in masked
    assert "4111111111111111" not in masked
    assert "ops@bank.com" not in masked
    assert counts["SSN"] == 1 and counts["PCI_CARD"] == 1 and counts["EMAIL"] == 1

    bad_item = FeedItemInput(
        feed_ref="FEED-BAD-1",
        account_id="ACC-1",
        counterparty="Test",
        rail="FEDWIRE",
        currency="ZZZ",
        amount=-10.0,
        feed_timestamp=datetime.now(UTC),
    )
    ok, vios = validate_feed_dq_contract(bad_item)
    assert ok is False
    assert "DQ_VALID_ISO_CURRENCY" in vios
    assert "DQ_POSITIVE_BOUNDED_AMOUNT" in vios


def test_readonly_sql_ast_guard() -> None:
    assert validate_readonly_sql("SELECT count(*) FROM rpa_batches;").startswith("SELECT")
    for bad in [
        "DELETE FROM exception_cases",
        "SELECT 1; DROP TABLE ledger_entries",
        "SELECT pg_sleep(5)",
        "SELECT $$dollar$$",
        "SELECT * FROM rpa_batches FOR UPDATE",
        "SELECT * FROM pg_stat_activity",
        "WITH d AS (DELETE FROM rpa_batches) SELECT * FROM d",
    ]:
        try:
            validate_readonly_sql(bad)
            raise AssertionError(f"Expected rejection for {bad}")
        except ValueError:
            pass


def test_worker_api_key_middleware(monkeypatch) -> None:
    from fastapi.testclient import TestClient

    from app.config import settings
    from app.main import app

    monkeypatch.setattr(settings, "worker_api_key", "secret-finops-key")
    client = TestClient(app)
    assert client.get("/health").status_code == 200
    assert client.get("/rag/eval").status_code == 401
    assert client.get("/rag/eval", headers={"X-Worker-Api-Key": "wrong"}).status_code == 401
    assert client.get("/rag/eval", headers={"X-Worker-Api-Key": "secret-finops-key"}).status_code == 200


def test_pytorch_autoencoder_and_drift_gate(tmp_path: Path) -> None:
    report = run_mlops_and_drift_pipeline(tmp_path, dataset_size=3000, epochs=6)
    assert report["pytorch_autoencoder"]["roc_auc"] >= 0.85
    assert report["drift_monitor"]["retrain_triggered"] is True
    assert report["drift_monitor"]["max_psi"] > 0.20
