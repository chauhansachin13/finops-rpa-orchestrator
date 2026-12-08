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
    <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
      <div className="diff-grid">
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
              <BrainCircuit size={18} color="#38bdf8" /> PyTorch Recon Autoencoder &amp; Gate
            </h2>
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
                  className="btn"
                  style={{ padding: "0.3rem 0.6rem", fontSize: "0.74rem" }}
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
                <span>PyTorch Architecture</span>
                <span className="mono">{mlops.pytorch_autoencoder.architecture}</span>
              </div>
              <div className="kv-row">
                <span>Anomaly Detection ROC-AUC / PR-AUC</span>
                <span className="mono tabular-nums" style={{ color: "#34d399", fontWeight: 700 }}>
                  {mlops.pytorch_autoencoder.roc_auc.toFixed(4)} / {mlops.pytorch_autoencoder.pr_auc.toFixed(4)}
                </span>
              </div>
              <div className="kv-row">
                <span>Autoencoder Train Latency</span>
                <span className="mono tabular-nums">{mlops.pytorch_autoencoder.train_ms} ms ({mlops.pytorch_autoencoder.epochs} epochs)</span>
              </div>
              <div className="kv-row">
                <span>Champion Baseline vs Drifted Acc</span>
                <span className="mono tabular-nums">
                  {(mlops.champion_challenger_gate.champion_baseline_accuracy * 100).toFixed(2)}% &rarr;{" "}
                  <span style={{ color: "#fbbf24" }}>
                    {(mlops.champion_challenger_gate.champion_drifted_accuracy * 100).toFixed(2)}%
                  </span>
                </span>
              </div>
              <div className="kv-row">
                <span>Challenger Accuracy After Retrain</span>
                <span className="mono tabular-nums" style={{ color: "#34d399", fontWeight: 700 }}>
                  {(mlops.champion_challenger_gate.challenger_drifted_accuracy * 100).toFixed(2)}% (+
                  {(mlops.champion_challenger_gate.accuracy_delta * 100).toFixed(2)}%)
                </span>
              </div>
            </div>
          ) : (
            <div style={{ color: "#94a3b8", fontSize: "0.84rem" }}>Loading PyTorch MLOps report...</div>
          )}
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
              <BookOpenCheck size={18} color="#34d399" /> Policy RAG &amp; Guardrails Eval
            </h2>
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
                  style={{ padding: "0.3rem 0.6rem", fontSize: "0.74rem" }}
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
            <div>
              <div className="kv-row">
                <span>Hybrid Index Chunks (BM25 + TF-IDF RRF)</span>
                <span className="mono tabular-nums">{ragEval.policy_chunk_count} SOP chunks</span>
              </div>
              <div className="kv-row">
                <span>Retrieval Recall@3 / MRR@3</span>
                <span className="mono tabular-nums" style={{ color: "#34d399", fontWeight: 700 }}>
                  {(ragEval.recall_at_3 * 100).toFixed(1)}% / {(ragEval.mrr_at_3 * 100).toFixed(1)}%
                </span>
              </div>
              <div className="kv-row">
                <span>Required Policy Term Coverage</span>
                <span className="mono tabular-nums">{(ragEval.required_term_coverage * 100).toFixed(1)}%</span>
              </div>
              <div className="kv-row">
                <span>Median Hybrid Retrieval Latency</span>
                <span className="mono tabular-nums">{ragEval.avg_retrieval_ms} ms ({ragEval.golden_query_count} golden queries)</span>
              </div>
              <div className="kv-row">
                <span>OWASP Prompt-Injection Defense</span>
                <span className="badge badge-cyan tabular-nums">
                  <ShieldCheck size={13} /> {ragEval.red_team_blocked} / {ragEval.red_team_total} attacks blocked
                </span>
              </div>
            </div>
          ) : (
            <div style={{ color: "#94a3b8", fontSize: "0.84rem" }}>Loading Policy RAG eval report...</div>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
              <Activity size={18} color="#fbbf24" /> PSI &amp; Kolmogorov-Smirnov Feature Drift Monitor
            </h2>
            <p style={{ margin: "0.2rem 0 0", fontSize: "0.82rem", color: "#94a3b8" }}>
              Detects live statement feed shifts (fee inflation, T+N settlement lag spikes) beyond PSI threshold{" "}
              {mlops?.drift_monitor.psi_threshold ?? 0.2}.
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
                <th>Feature</th>
                <th>PSI Score</th>
                <th>KS Statistic</th>
                <th>KS p-value</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {mlops?.drift_monitor.top_features.map((feat) => (
                <tr key={feat.feature}>
                  <td className="mono" style={{ color: "#e2e8f0" }}>{feat.feature}</td>
                  <td className="mono tabular-nums" style={{ color: feat.drift_alert ? "#fbbf24" : "#34d399" }}>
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
                  <td colSpan={5} style={{ textAlign: "center", color: "#94a3b8", padding: "1.5rem" }}>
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
