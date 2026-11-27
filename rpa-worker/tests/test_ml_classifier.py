from datetime import UTC, datetime, timedelta

from app.data_generator import generate_training_dataset
from app.ml_classifier import ExceptionTriageModel, levenshtein_similarity, token_jaccard
from app.schemas import FeedItemInput, LedgerContext


def test_similarity_helpers() -> None:
    assert token_jaccard("State Street Bank & Trust", "State Street Bank and Trust") > 0.5
    assert levenshtein_similarity("BNY Mellon Custody", "BNY Mellon Custody") == 1.0
    assert levenshtein_similarity("BNY Mellon", "Unknown Proxy") < 0.5


def test_model_trains_and_predicts_calibrated_probabilities() -> None:
    df = generate_training_dataset(n_samples=2500, seed=7)
    model = ExceptionTriageModel()
    metrics = model.train(df, random_state=7)

    assert metrics["accuracy"] > 0.90
    assert metrics["macro_f1"] > 0.88

    now = datetime.now(UTC)
    ledger = LedgerContext(
        ledger_ref="LDG-TEST-1",
        account_id="CUST-EU-01",
        counterparty="Euroclear Bank SA/NV",
        rail="SEPA_ISO20022",
        currency="EUR",
        amount=500000.0,
        usd_equivalent=542500.0,
        value_date=now - timedelta(hours=2),
    )
    fx_item = FeedItemInput(
        feed_ref="FEED-FX-1",
        expected_ledger_ref="LDG-TEST-1",
        account_id="CUST-EU-01",
        counterparty="Euroclear Bank SA/NV",
        rail="SEPA_ISO20022",
        currency="EUR",
        amount=500075.0,
        fx_rate_to_usd=1.085,
        feed_timestamp=now,
        ledger_match=ledger,
        seen_duplicate_count=1,
        counterparty_hist_break_rate=0.02,
    )
    pred_cat, conf, prob_map, _ = model.predict_item(fx_item)
    assert pred_cat == "FX_ROUNDING"
    assert conf > 0.80
    assert abs(sum(prob_map.values()) - 1.0) < 0.02
