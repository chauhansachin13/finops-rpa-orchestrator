"""PyTorch Anomaly Autoencoder + PSI/KS Drift Monitor + Champion-Challenger Retraining Gate."""

from __future__ import annotations

import json
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from scipy.stats import ks_2samp
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.preprocessing import StandardScaler

from app.data_generator import generate_training_dataset
from app.ml_classifier import FEATURE_COLUMNS, ExceptionTriageModel


class ReconciliationAutoencoder(nn.Module):
    """Symmetric PyTorch MLP Autoencoder trained exclusively on normal EXACT_MATCH reconciliations."""

    def __init__(self, input_dim: int) -> None:
        super().__init__()
        self.encoder = nn.Sequential(
            nn.Linear(input_dim, 24),
            nn.LayerNorm(24),
            nn.SiLU(),
            nn.Linear(24, 6),
            nn.SiLU(),
        )
        self.decoder = nn.Sequential(
            nn.Linear(6, 24),
            nn.SiLU(),
            nn.Linear(24, input_dim),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.decoder(self.encoder(x))


def _compute_psi(expected: np.ndarray, actual: np.ndarray, bins: int = 10) -> float:
    edges = np.unique(np.percentile(expected, np.linspace(0.0, 100.0, bins + 1)))
    if len(edges) < 3:
        return 0.0
    edges[0] = -np.inf
    edges[-1] = np.inf
    exp_cnt, _ = np.histogram(expected, bins=edges)
    act_cnt, _ = np.histogram(actual, bins=edges)
    exp_pct = np.clip(exp_cnt / max(len(expected), 1), 1e-4, 1.0)
    act_pct = np.clip(act_cnt / max(len(actual), 1), 1e-4, 1.0)
    return round(float(np.sum((act_pct - exp_pct) * np.log(act_pct / exp_pct))), 4)


def _simulate_stressed_drift_df(n_samples: int = 4000, seed: int = 777) -> pd.DataFrame:
    """Generate a stressed market-regime reconciliation batch (wider FX/fee/lag drift)."""
    df = generate_training_dataset(n_samples=n_samples, seed=seed).copy()
    rng = np.random.default_rng(seed)
    df["bps_variance"] = np.clip(df["bps_variance"] * rng.uniform(1.35, 2.2, size=len(df)) + 0.4, 0.0, 20000.0)
    df["date_lag_hours"] = df["date_lag_hours"] + rng.uniform(2.5, 9.0, size=len(df))
    df["abs_amount_delta_usd"] = df["abs_amount_delta_usd"] * rng.uniform(1.25, 1.9, size=len(df))
    df["counterparty_hist_break_rate"] = np.clip(df["counterparty_hist_break_rate"] + 0.07, 0.01, 0.85)
    return df


def run_mlops_and_drift_pipeline(
    artifacts_dir: Path,
    dataset_size: int = 20000,
    epochs: int = 18,
) -> dict[str, Any]:
    """Train PyTorch Autoencoder on baseline matches, detect drift via PSI/KS, and verify Challenger Gate."""
    torch.manual_seed(42)
    np.random.seed(42)

    base_df = generate_training_dataset(n_samples=dataset_size, seed=42)
    normal_df = base_df[base_df["label"] == "EXACT_MATCH"]
    anomaly_df = base_df[base_df["label"] != "EXACT_MATCH"]

    n_norm_train = int(len(normal_df) * 0.75)
    x_norm_train = normal_df[FEATURE_COLUMNS].iloc[:n_norm_train].to_numpy(dtype=np.float32)
    x_norm_test = normal_df[FEATURE_COLUMNS].iloc[n_norm_train:].to_numpy(dtype=np.float32)
    x_anom_test = anomaly_df[FEATURE_COLUMNS].iloc[: len(x_norm_test)].to_numpy(dtype=np.float32)

    scaler = StandardScaler()
    x_train_s = scaler.fit_transform(x_norm_train)
    x_eval_s = np.vstack([scaler.transform(x_norm_test), scaler.transform(x_anom_test)])
    y_eval = np.concatenate([np.zeros(len(x_norm_test)), np.ones(len(x_anom_test))])

    model = ReconciliationAutoencoder(input_dim=len(FEATURE_COLUMNS))
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    loss_fn = nn.MSELoss()

    t0 = time.perf_counter()
    x_tensor = torch.tensor(x_train_s, dtype=torch.float32)
    model.train()
    epoch_losses: list[float] = []
    for _ in range(epochs):
        opt.zero_grad()
        recon = model(x_tensor)
        loss = loss_fn(recon, x_tensor)
        loss.backward()
        opt.step()
        epoch_losses.append(round(float(loss.item()), 5))
    train_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    model.eval()
    with torch.no_grad():
        eval_t = torch.tensor(x_eval_s, dtype=torch.float32)
        recon_eval = model(eval_t)
        raw_mse = torch.mean((eval_t - recon_eval) ** 2, dim=1).numpy()
        mse_scores = np.log1p(raw_mse)
        normal_mse = mse_scores[: len(x_norm_test)]

    ae_roc = round(float(roc_auc_score(y_eval, mse_scores)), 4)
    ae_pr = round(float(average_precision_score(y_eval, mse_scores)), 4)
    p95_mse = round(float(np.percentile(normal_mse, 95)), 6)
    p99_mse = round(float(np.percentile(normal_mse, 99)), 6)

    # Drift Monitoring: Baseline vs Stress-Regime Drift Batch
    drift_df = _simulate_stressed_drift_df(n_samples=4000, seed=777)
    drift_features: list[dict[str, Any]] = []
    for col in FEATURE_COLUMNS:
        ref = base_df[col].to_numpy(dtype=np.float64)
        cur = drift_df[col].to_numpy(dtype=np.float64)
        psi = _compute_psi(ref, cur)
        ks_stat, ks_p = ks_2samp(ref, cur)
        drift_features.append(
            {
                "feature": col,
                "psi": psi,
                "ks_stat": round(float(ks_stat), 4),
                "ks_p_value": float(f"{ks_p:.3e}"),
                "drift_alert": psi > 0.20,
            }
        )
    drift_features.sort(key=lambda r: r["psi"], reverse=True)
    max_psi = drift_features[0]["psi"] if drift_features else 0.0
    alerts = sum(1 for f in drift_features if f["drift_alert"])
    retrain_triggered = max_psi > 0.20

    # Champion vs Challenger Retraining Gate on Drifted Holdout
    champ = ExceptionTriageModel()
    champ_metrics = champ.train(base_df, random_state=42)
    x_drift_test = drift_df[FEATURE_COLUMNS].iloc[2400:].astype(np.float64)
    y_drift_test = drift_df["label"].iloc[2400:].astype(str)
    champ_drift_acc = round(float((champ.model.predict(x_drift_test) == y_drift_test).mean()), 4)  # type: ignore[union-attr]

    retrain_df = pd.concat([base_df, drift_df.iloc[:2400]], ignore_index=True)
    chal = ExceptionTriageModel()
    chal.train(retrain_df, random_state=42)
    chal_drift_acc = round(float((chal.model.predict(x_drift_test) == y_drift_test).mean()), 4)  # type: ignore[union-attr]
    promoted = chal_drift_acc >= champ_drift_acc

    models_dir = artifacts_dir / "models"
    models_dir.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), models_dir / "reconciliation_autoencoder.pt")
    torch.save(
        {
            "state_dict": model.state_dict(),
            "scaler_mean": scaler.mean_.astype(np.float32),
            "scaler_scale": scaler.scale_.astype(np.float32),
            "p95_mse": p95_mse,
            "p99_mse": p99_mse,
            "feature_columns": FEATURE_COLUMNS,
        },
        models_dir / "autoencoder_bundle.pt",
    )

    report = {
        "generated_at": datetime.now(UTC).isoformat(),
        "pytorch_autoencoder": {
            "architecture": f"Linear({len(FEATURE_COLUMNS)}->24->6->24->{len(FEATURE_COLUMNS)}) + LayerNorm + SiLU",
            "epochs": epochs,
            "train_ms": train_ms,
            "final_train_mse": epoch_losses[-1],
            "roc_auc": ae_roc,
            "pr_auc": ae_pr,
            "p95_mse_threshold": p95_mse,
            "p99_mse_threshold": p99_mse,
        },
        "drift_monitor": {
            "psi_threshold": 0.20,
            "max_psi": max_psi,
            "features_drifted": alerts,
            "retrain_triggered": retrain_triggered,
            "top_features": drift_features[:8],
        },
        "champion_challenger_gate": {
            "champion_baseline_accuracy": champ_metrics["accuracy"],
            "champion_drifted_accuracy": champ_drift_acc,
            "challenger_drifted_accuracy": chal_drift_acc,
            "accuracy_delta": round(chal_drift_acc - champ_drift_acc, 4),
            "promoted": promoted,
        },
    }
    (artifacts_dir / "mlops_drift_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


class ReconciliationAnomalyScorer:
    """Real-time PyTorch Autoencoder inference wrapper for live exception triage."""

    def __init__(self, bundle: dict[str, Any]) -> None:
        cols = list(bundle["feature_columns"])
        self.feature_columns = cols
        self.mean = np.asarray(bundle["scaler_mean"], dtype=np.float32)
        self.scale = np.where(np.asarray(bundle["scaler_scale"], dtype=np.float32) == 0.0, 1.0, np.asarray(bundle["scaler_scale"], dtype=np.float32))
        self.p95_mse = float(bundle.get("p95_mse", 0.25))
        self.p99_mse = float(bundle.get("p99_mse", 0.75))
        self.model = ReconciliationAutoencoder(input_dim=len(cols))
        self.model.load_state_dict(bundle["state_dict"])
        self.model.eval()

    @classmethod
    def load_or_build(cls, artifacts_dir: Path) -> ReconciliationAnomalyScorer:
        bundle_path = artifacts_dir / "models" / "autoencoder_bundle.pt"
        if not bundle_path.exists():
            run_mlops_and_drift_pipeline(artifacts_dir, dataset_size=6000, epochs=10)
        bundle = torch.load(bundle_path, map_location="cpu", weights_only=False)
        return cls(bundle)

    def score_feature_dict(self, feature_map: dict[str, float]) -> dict[str, Any]:
        vec = np.array([float(feature_map.get(col, 0.0)) for col in self.feature_columns], dtype=np.float32)
        scaled = (vec - self.mean) / self.scale
        tensor = torch.tensor(scaled, dtype=torch.float32).unsqueeze(0)
        with torch.no_grad():
            recon = self.model(tensor)
            raw_mse = float(torch.mean((tensor - recon) ** 2).item())
            mse = float(np.log1p(raw_mse))
        tier = "SEVERE_ANOMALY" if mse >= self.p99_mse else ("ELEVATED" if mse >= self.p95_mse else "NORMAL")
        return {
            "recon_mse": round(mse, 4),
            "p95_threshold": round(self.p95_mse, 4),
            "p99_threshold": round(self.p99_mse, 4),
            "anomaly_tier": tier,
        }
