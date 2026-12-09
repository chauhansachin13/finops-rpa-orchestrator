import { useState } from "react";
import { Activity, BookOpenCheck, BrainCircuit, RefreshCw, ShieldCheck } from "lucide-react";
import type { MlopsDriftReport, RagEvalReport } from "../types/finops";

interface Props {
  mlops: MlopsDriftReport | null;
  ragEval: RagEvalReport | null;
  onRunMlops?: () => Promise<void>;
  onRunRagEval?: () => Promise<void>;
}

export function MlopsAndRagView({ mlops, ragEval, onRunMlops, onRunRagEval }: Props) {
  const [busyMlops, setBusyMlops] = useState(false);
  const [busyRag, setBusyRag] = useState(false);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
      <div className="diff-grid">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                <BrainCircuit size={18} color="#342013" /> PyTorch Anomaly Detector &amp; Retrain Gate
              </h2>
              <p className="panel-subtitle">
                Notices when incoming payment data shifts, retrains a new Challenger model, and promotes it only if it beats the current Champion.
              </p>
            </div>
            <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
              {mlops && (
                <span
                  className={`badge ${
                    mlops.champion_challenger_gate.promoted ? "badge-emerald" : "badge-amber"
                  }`}
                >
                  {mlops.champion_challenger_gate.promoted ? "CHALLENGER PROMOTED" : "CHAMPION RETAINED"}
                </span>
              )}
              {onRunMlops && (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: "0.34rem 0.72rem", fontSize: "0.74rem" }}
                  disabled={busyMlops}
                  onClick={async () => {
                    setBusyMlops(true);
                    try {
                      await onRunMlops();
                    } finally {
                      setBusyMlops(false);
                    }
                  }}
                >
                  <RefreshCw size={12} /> {busyMlops ? "Retraining..." : "Re-run Retrain Gate"}
                </button>
              )}
            </div>
          </div>
          {mlops ? (
            <div>
              <div className="kv-row">
                <span>PyTorch Neural Network</span>
                <span className="mono">{mlops.pytorch_autoencoder.architecture}</span>
              </div>
              <div className="kv-row">
                <span>Anomaly ROC-AUC / PR-AUC</span>
                <span className="mono tabular-nums" style={{ color: "var(--accent-emerald)", fontWeight: 700 }}>
                  {mlops.pytorch_autoencoder.roc_auc.toFixed(4)} / {mlops.pytorch_autoencoder.pr_auc.toFixed(4)}
                </span>
              </div>
              <div className="kv-row">
                <span>Training Speed</span>
                <span className="mono tabular-nums">{mlops.pytorch_autoencoder.train_ms} ms ({mlops.pytorch_autoencoder.epochs} epochs)</span>
              </div>
              <div className="kv-row">
                <span>Old Model (Baseline &rarr; After Drift)</span>
                <span className="mono tabular-nums">
                  {(mlops.champion_challenger_gate.champion_baseline_accuracy * 100).toFixed(2)}% &rarr;{" "}
                  <span style={{ color: "var(--accent-amber)", fontWeight: 700 }}>
                    {(mlops.champion_challenger_gate.champion_drifted_accuracy * 100).toFixed(2)}%
                  </span>
                </span>
              </div>
              <div className="kv-row">
                <span>New Retrained Model Accuracy</span>
                <span className="mono tabular-nums" style={{ color: "var(--accent-emerald)", fontWeight: 700 }}>
                  {(mlops.champion_challenger_gate.challenger_drifted_accuracy * 100).toFixed(2)}% (+
                  {(mlops.champion_challenger_gate.accuracy_delta * 100).toFixed(2)}%)
                </span>
              </div>
            </div>
          ) : (
            <div style={{ color: "var(--ink-soft)", fontSize: "0.84rem" }}>Loading PyTorch MLOps report...</div>
          )}
        </div>

        <div className="panel" style={{ background: "var(--blush)" }}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                <BookOpenCheck size={18} color="#1f6f43" /> Policy RAG &amp; Prompt Safety Checks
              </h2>
              <p className="panel-subtitle">
                Measures how accurately AI retrieves Bank Policy rules and blocks malicious prompt-injection attacks.
              </p>
            </div>
            <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
              {ragEval && (
                <span className="badge badge-emerald tabular-nums">
                  Red-Team Blocked: {(ragEval.adversarial_block_rate * 100).toFixed(0)}%
                </span>
              )}
              {onRunRagEval && (
                <button
                  type="button"
                  className="btn"
                  style={{ padding: "0.34rem 0.72rem", fontSize: "0.74rem" }}
                  disabled={busyRag}
                  onClick={async () => {
                    setBusyRag(true);
                    try {
                      await onRunRagEval();
                    } finally {
                      setBusyRag(false);
                    }
                  }}
                >
                  <RefreshCw size={12} /> {busyRag ? "Evaluating..." : "Re-run RAG Eval"}
                </button>
              )}
            </div>
          </div>
          {ragEval ? (
            <div style={{ background: "var(--card)", borderRadius: 18, padding: "0.75rem 1rem", border: "1px solid var(--border-subtle)" }}>
              <div className="kv-row">
                <span>Bank SOP Rule Chunks Indexed</span>
                <span className="mono tabular-nums">{ragEval.policy_chunk_count} SOP chunks</span>
              </div>
              <div className="kv-row">
                <span>Retrieval Accuracy (Recall@3 / MRR@3)</span>
                <span className="mono tabular-nums" style={{ color: "var(--accent-emerald)", fontWeight: 700 }}>
                  {(ragEval.recall_at_3 * 100).toFixed(1)}% / {(ragEval.mrr_at_3 * 100).toFixed(1)}%
                </span>
              </div>
              <div className="kv-row">
                <span>Policy Terms Match Coverage</span>
                <span className="mono tabular-nums">{(ragEval.required_term_coverage * 100).toFixed(1)}%</span>
              </div>
              <div className="kv-row">
                <span>Median Search Speed</span>
                <span className="mono tabular-nums">{ragEval.avg_retrieval_ms} ms ({ragEval.golden_query_count} test queries)</span>
              </div>
              <div className="kv-row">
                <span>Prompt-Injection Attacks Blocked</span>
                <span className="badge badge-cyan tabular-nums">
                  <ShieldCheck size={13} /> {ragEval.red_team_blocked} / {ragEval.red_team_total} attacks blocked
                </span>
              </div>
            </div>
          ) : (
            <div style={{ color: "var(--ink-soft)", fontSize: "0.84rem" }}>Loading Policy RAG eval report...</div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
              <Activity size={18} color="#9a5b13" /> Live Data Drift Monitor (PSI &amp; KS Test)
            </h2>
            <p className="panel-subtitle">
              Detects when bank fee amounts or settlement delays change beyond PSI limit ({mlops?.drift_monitor.psi_threshold ?? 0.2}) so the model stays accurate.
            </p>
          </div>
          {mlops && (
            <span className="badge badge-amber tabular-nums">
              {mlops.drift_monitor.features_drifted} drifted &middot; Max PSI {mlops.drift_monitor.max_psi.toFixed(3)}
            </span>
          )}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Feature Name</th>
                <th>PSI Drift Score</th>
                <th>KS Statistic</th>
                <th>KS p-value</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {mlops?.drift_monitor.top_features.map((feat) => (
                <tr key={feat.feature}>
                  <td className="mono" style={{ color: "var(--ink)", fontWeight: 600 }}>{feat.feature}</td>
                  <td className="mono tabular-nums" style={{ color: feat.drift_alert ? "var(--accent-amber)" : "var(--accent-emerald)", fontWeight: 600 }}>
                    {feat.psi.toFixed(4)}
                  </td>
                  <td className="mono tabular-nums">{feat.ks_stat.toFixed(4)}</td>
                  <td className="mono tabular-nums">{feat.ks_p_value.toExponential(2)}</td>
                  <td>
                    <span className={`badge ${feat.drift_alert ? "badge-amber" : "badge-emerald"}`}>
                      {feat.drift_alert ? "RETRAIN_ALERT" : "STABLE"}
                    </span>
                  </td>
                </tr>
              )) ?? (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", color: "var(--ink-soft)", padding: "1.5rem" }}>
                    Loading PSI/KS feature telemetry...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
