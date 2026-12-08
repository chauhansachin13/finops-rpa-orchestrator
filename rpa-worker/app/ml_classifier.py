from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from app.schemas import FeedItemInput

CATEGORIES: tuple[str, ...] = (
    "EXACT_MATCH",
    "FX_ROUNDING",
    "TIMING_LAG",
    "FEE_VARIANCE",
    "DUPLICATE_ENTRY",
    "CRITICAL_BREAK",
)

RAIL_MAP: dict[str, float] = {
    "SWIFT_MT940": 1.0,
    "FEDWIRE": 2.0,
    "ACH_NACHA": 3.0,
    "SEPA_ISO20022": 4.0,
    "CUSTODY_DTCC": 5.0,
    "ERP_AP_INVOICE": 6.0,
}

FEATURE_COLUMNS: list[str] = [
    "has_ledger_match",
    "amount_delta_pct",
    "bps_variance",
    "abs_amount_delta_usd",
    "date_lag_hours",
    "signed_date_lag_hours",
    "fuzzy_jaccard",
    "fuzzy_levenshtein",
    "is_duplicate_ref",
    "seen_duplicate_count",
    "fx_cross_currency",
    "counterparty_hist_break_rate",
    "rail_code",
]

FX_SPOT_FALLBACK: dict[str, float] = {
    "USD": 1.0,
    "EUR": 1.085,
    "GBP": 1.275,
    "JPY": 0.0067,
    "CHF": 1.14,
    "CAD": 0.73,
    "AUD": 0.65,
    "SGD": 0.745,
}


def token_jaccard(a: str, b: str) -> float:
    tokens_a = {t for t in a.upper().replace("&", " ").replace(".", " ").split() if t}
    tokens_b = {t for t in b.upper().replace("&", " ").replace(".", " ").split() if t}
    if not tokens_a or not tokens_b:
        return 0.0
    return len(tokens_a & tokens_b) / len(tokens_a | tokens_b)


def levenshtein_similarity(a: str, b: str) -> float:
    s1 = a.strip().upper()
    s2 = b.strip().upper()
    if s1 == s2:
        return 1.0
    if not s1 or not s2:
        return 0.0
    if len(s1) < len(s2):
        s1, s2 = s2, s1
    prev_row = list(range(len(s2) + 1))
    for i, c1 in enumerate(s1):
        curr_row = [i + 1]
        for j, c2 in enumerate(s2):
            insertions = prev_row[j + 1] + 1
            deletions = curr_row[j] + 1
            substitutions = prev_row[j] + (c1 != c2)
            curr_row.append(min(insertions, deletions, substitutions))
        prev_row = curr_row
    distance = prev_row[-1]
    return 1.0 - (distance / max(len(s1), len(s2)))


def compute_usd_equivalent(amount: float, currency: str, fx_rate_to_usd: float) -> float:
    rate = fx_rate_to_usd
    if currency.upper() != "USD" and (rate <= 0 or rate == 1.0):
        rate = FX_SPOT_FALLBACK.get(currency.upper(), 1.0)
    if currency.upper() == "USD":
        rate = 1.0
    return round(amount * rate, 4)


def extract_features_from_item(item: FeedItemInput) -> dict[str, float]:
    feed_usd = compute_usd_equivalent(item.amount, item.currency, item.fx_rate_to_usd)
    fx_cross = 1.0 if item.currency.upper() != "USD" else 0.0
    rail_code = RAIL_MAP.get(item.rail.upper(), 0.0)

    if item.ledger_match is None:
        return {
            "has_ledger_match": 0.0,
            "amount_delta_pct": 100.0,
            "bps_variance": 10000.0,
            "abs_amount_delta_usd": abs(feed_usd),
            "date_lag_hours": 48.0,
            "signed_date_lag_hours": 48.0,
            "fuzzy_jaccard": 0.0,
            "fuzzy_levenshtein": 0.0,
            "is_duplicate_ref": 1.0 if item.seen_duplicate_count > 1 else 0.0,
            "seen_duplicate_count": float(item.seen_duplicate_count),
            "fx_cross_currency": fx_cross,
            "counterparty_hist_break_rate": float(item.counterparty_hist_break_rate),
            "rail_code": rail_code,
        }

    ledger = item.ledger_match
    ledger_usd = max(abs(ledger.usd_equivalent), 1.0)
    abs_delta = abs(feed_usd - ledger.usd_equivalent)
    delta_pct = min((abs_delta / ledger_usd) * 100.0, 200.0)
    bps_var = min((abs_delta / ledger_usd) * 10000.0, 20000.0)

    feed_ts = item.feed_timestamp
    ledger_ts = ledger.value_date
    if isinstance(feed_ts, datetime) and isinstance(ledger_ts, datetime):
        signed_lag_h = (feed_ts.timestamp() - ledger_ts.timestamp()) / 3600.0
    else:
        signed_lag_h = 0.0

    return {
        "has_ledger_match": 1.0,
        "amount_delta_pct": float(delta_pct),
        "bps_variance": float(bps_var),
        "abs_amount_delta_usd": float(abs_delta),
        "date_lag_hours": float(abs(signed_lag_h)),
        "signed_date_lag_hours": float(signed_lag_h),
        "fuzzy_jaccard": float(token_jaccard(item.counterparty, ledger.counterparty)),
        "fuzzy_levenshtein": float(levenshtein_similarity(item.counterparty, ledger.counterparty)),
        "is_duplicate_ref": 1.0 if item.seen_duplicate_count > 1 else 0.0,
        "seen_duplicate_count": float(item.seen_duplicate_count),
        "fx_cross_currency": fx_cross,
        "counterparty_hist_break_rate": float(item.counterparty_hist_break_rate),
        "rail_code": rail_code,
    }


class ExceptionTriageModel:
    """Calibrated HistGradientBoostingClassifier for financial reconciliation triage."""

    def __init__(self) -> None:
        self.model: CalibratedClassifierCV | None = None
        self.classes_: list[str] = list(CATEGORIES)
        self.training_metrics: dict[str, Any] = {}

    def train(self, df: pd.DataFrame, random_state: int = 42) -> dict[str, Any]:
        X = df[FEATURE_COLUMNS].astype(np.float64)
        y = df["label"].astype(str)

        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=0.20, random_state=random_state, stratify=y
        )

        base_estimator = make_pipeline(
            StandardScaler(),
            HistGradientBoostingClassifier(
                max_iter=140,
                learning_rate=0.08,
                max_depth=6,
                min_samples_leaf=20,
                l2_regularization=0.1,
                random_state=random_state,
            ),
        )
        calibrated = CalibratedClassifierCV(
            estimator=base_estimator,
            method="sigmoid",
            cv=3,
        )
        calibrated.fit(X_train, y_train)
        self.model = calibrated
        self.classes_ = list(calibrated.classes_)

        y_pred = calibrated.predict(X_test)
        y_prob = calibrated.predict_proba(X_test)

        acc = float(accuracy_score(y_test, y_pred))
        macro_f1 = float(f1_score(y_test, y_pred, average="macro"))
        report = classification_report(y_test, y_pred, output_dict=True, zero_division=0)
        mean_conf = float(np.mean(np.max(y_prob, axis=1)))

        per_class = {
            cls: {
                "precision": round(float(report[cls]["precision"]), 4),
                "recall": round(float(report[cls]["recall"]), 4),
                "f1": round(float(report[cls]["f1-score"]), 4),
                "support": int(report[cls]["support"]),
            }
            for cls in self.classes_
            if cls in report
        }

        self.training_metrics = {
            "model_type": "CalibratedClassifierCV(HistGradientBoostingClassifier)",
            "train_samples": int(len(X_train)),
            "test_samples": int(len(X_test)),
            "accuracy": round(acc, 4),
            "macro_f1": round(macro_f1, 4),
            "mean_predicted_confidence": round(mean_conf, 4),
            "per_class_metrics": per_class,
        }
        return self.training_metrics

    def predict_item(self, item: FeedItemInput) -> tuple[str, float, dict[str, float], dict[str, float]]:
        if self.model is None:
            raise RuntimeError("ExceptionTriageModel is not trained or loaded")
        feats = extract_features_from_item(item)
        X = pd.DataFrame([feats], columns=FEATURE_COLUMNS).astype(np.float64)
        probs = self.model.predict_proba(X)[0]
        prob_map = {
            cls: round(float(p), 4)
            for cls, p in zip(self.classes_, probs, strict=True)
        }
        best_idx = int(np.argmax(probs))
        best_cls = self.classes_[best_idx]
        best_conf = round(float(probs[best_idx]), 4)
        return best_cls, best_conf, prob_map, feats

    def predict_batch(
        self, items: list[FeedItemInput], precomputed_features: list[dict[str, float]] | None = None
    ) -> list[tuple[str, float, dict[str, float]]]:
        if self.model is None:
            raise RuntimeError("ExceptionTriageModel is not trained or loaded")
        if not items:
            return []
        feats_list = precomputed_features or [extract_features_from_item(item) for item in items]
        X = pd.DataFrame(feats_list, columns=FEATURE_COLUMNS).astype(np.float64)
        probs_matrix = self.model.predict_proba(X)
        outputs: list[tuple[str, float, dict[str, float]]] = []
        for probs in probs_matrix:
            prob_map = {
                cls: round(float(p), 4)
                for cls, p in zip(self.classes_, probs, strict=True)
            }
            best_idx = int(np.argmax(probs))
            outputs.append((self.classes_[best_idx], round(float(probs[best_idx]), 4), prob_map))
        return outputs

    def save(self, path: Path) -> None:
        if self.model is None:
            raise RuntimeError("Cannot save untrained model")
        path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(
            {
                "model": self.model,
                "classes": self.classes_,
                "training_metrics": self.training_metrics,
            },
            path,
        )

    @classmethod
    def load(cls, path: Path) -> ExceptionTriageModel:
        payload = joblib.load(path)
        instance = cls()
        instance.model = payload["model"]
        instance.classes_ = payload["classes"]
        instance.training_metrics = payload.get("training_metrics", {})
        return instance
