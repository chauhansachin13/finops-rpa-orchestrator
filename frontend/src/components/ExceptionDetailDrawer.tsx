import { useEffect, useState } from "react";
import { CheckCircle2, RotateCcw, ShieldAlert, Sparkles, X } from "lucide-react";
import { apiClient } from "../api/client";
import type { AgentInvestigationView, ExceptionCaseView } from "../types/finops";

interface Props {
  exception: ExceptionCaseView | null;
  busy: boolean;
  onClose: () => void;
  onResolve: (
    id: number,
    payload: {
      action: string;
      resolvedBy: string;
      resolutionNotes: string;
      expectedVersion: number;
    }
  ) => Promise<void>;
  onReplay: (id: number) => Promise<void>;
}

export function ExceptionDetailDrawer({
  exception,
  busy,
  onClose,
  onResolve,
  onReplay,
}: Props) {
  const [operator, setOperator] = useState("sachin.chauhan@finops");
  const [notes, setNotes] = useState("");
  const [question, setQuestion] = useState("");
  const [investigations, setInvestigations] = useState<AgentInvestigationView[]>([]);
  const [investigating, setInvestigating] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);

  useEffect(() => {
    setAgentError(null);
    if (!exception) {
      setInvestigations([]);
      return;
    }
    let cancelled = false;
    void apiClient
      .listInvestigations(exception.id)
      .then((rows) => {
        if (!cancelled) setInvestigations(rows);
      })
      .catch(() => {
        if (!cancelled) setInvestigations([]);
      });
    return () => {
      cancelled = true;
    };
  }, [exception?.id]);

  if (!exception) return null;

  const canResolve =
    exception.resolutionMode === "HITL_REQUIRED" ||
    exception.resolutionMode === "DEAD_LETTER";
  const highValueMakerChecker =
    Number(exception.amountDeltaUsd) > 5000 || exception.predictedCategory === "CRITICAL_BREAK";
  const latestInv = investigations[0] ?? null;

  const handleInvestigate = async () => {
    setInvestigating(true);
    setAgentError(null);
    try {
      const created = await apiClient.investigateException(exception.id, {
        question,
        requestedBy: operator,
      });
      setInvestigations((prev) => [created, ...prev]);
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : "Agent investigation failed");
    } finally {
      setInvestigating(false);
    }
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div className="mono" style={{ fontSize: "0.78rem", color: "#38bdf8" }}>
              {exception.caseCode} &middot; Version {exception.version}
            </div>
            <h2 style={{ margin: "0.2rem 0 0", fontSize: "1.15rem" }}>
              Side-by-Side 3-Way Reconciliation Diff
            </h2>
          </div>
          <button type="button" className="btn" onClick={onClose} aria-label="Close drawer">
            <X size={16} />
          </button>
        </div>

        <div className="diff-grid">
          <div className="diff-box">
            <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "#38bdf8", marginBottom: "0.5rem" }}>
              EXTERNAL CUSTODIAN / AP FEED
            </div>
            {exception.feedItem ? (
              <>
                <div className="kv-row"><span>Feed Ref</span><span className="mono">{exception.feedItem.feedRef}</span></div>
                <div className="kv-row"><span>Counterparty</span><span>{exception.feedItem.counterparty}</span></div>
                <div className="kv-row"><span>Rail</span><span className="mono">{exception.feedItem.rail}</span></div>
                <div className="kv-row"><span>Account</span><span className="mono">{exception.feedItem.accountId}</span></div>
                <div className="kv-row">
                  <span>Native Amount</span>
                  <span className="mono tabular-nums">
                    {exception.feedItem.currency} {Number(exception.feedItem.amount).toLocaleString()}
                  </span>
                </div>
                <div className="kv-row">
                  <span>USD Equivalent</span>
                  <span className="mono tabular-nums">${Number(exception.feedItem.usdEquivalent).toLocaleString()}</span>
                </div>
                <div className="kv-row">
                  <span>Feed Time</span>
                  <span className="mono">{new Date(exception.feedItem.feedTimestamp).toLocaleString()}</span>
                </div>
              </>
            ) : (
              <div style={{ color: "#94a3b8", fontSize: "0.82rem" }}>Feed record unavailable.</div>
            )}
          </div>

          <div className="diff-box">
            <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "#34d399", marginBottom: "0.5rem" }}>
              INTERNAL SQL LEDGER ENTRY
            </div>
            {exception.ledgerEntry ? (
              <>
                <div className="kv-row"><span>Ledger Ref</span><span className="mono">{exception.ledgerEntry.ledgerRef}</span></div>
                <div className="kv-row"><span>Counterparty</span><span>{exception.ledgerEntry.counterparty}</span></div>
                <div className="kv-row"><span>Instrument / Inv</span><span className="mono">{exception.ledgerEntry.instrumentOrInvoice}</span></div>
                <div className="kv-row"><span>Account</span><span className="mono">{exception.ledgerEntry.accountId}</span></div>
                <div className="kv-row">
                  <span>Native Amount</span>
                  <span className="mono tabular-nums">
                    {exception.ledgerEntry.currency} {Number(exception.ledgerEntry.amount).toLocaleString()}
                  </span>
                </div>
                <div className="kv-row">
                  <span>USD Equivalent</span>
                  <span className="mono tabular-nums">${Number(exception.ledgerEntry.usdEquivalent).toLocaleString()}</span>
                </div>
                <div className="kv-row">
                  <span>Value Date</span>
                  <span className="mono">{new Date(exception.ledgerEntry.valueDate).toLocaleString()}</span>
                </div>
              </>
            ) : (
              <div style={{ color: "#f87171", fontSize: "0.84rem", padding: "1rem 0" }}>
                UNMAPPED ORPHAN BREAK — No matching entry in internal SQL ledger.
              </div>
            )}
          </div>
        </div>

        <div className="diff-box">
          <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "#a5b4fc", marginBottom: "0.5rem" }}>
            ML TRIAGE ENGINE &amp; RULE DIAGNOSTICS
          </div>
          <div className="kv-row"><span>Predicted Root Cause</span><span className="badge badge-indigo">{exception.predictedCategory}</span></div>
          <div className="kv-row"><span>Calibrated ML Confidence</span><span className="tabular-nums">{(Number(exception.mlConfidence) * 100).toFixed(2)}%</span></div>
          <div className="kv-row"><span>Matched Rule</span><span className="mono">{exception.ruleMatched ?? "N/A"}</span></div>
          <div className="kv-row"><span>USD Delta</span><span className="mono tabular-nums">${Number(exception.amountDeltaUsd).toLocaleString()}</span></div>
          <div className="kv-row"><span>BPS Variance</span><span className="tabular-nums">{Number(exception.bpsVariance).toFixed(4)} bps</span></div>
          <div className="kv-row"><span>Date Lag</span><span className="tabular-nums">{Number(exception.dateLagHours).toFixed(2)} hours</span></div>
          <div className="kv-row"><span>Bot Diagnostics</span><span>{exception.resolutionNotes ?? "—"}</span></div>
          {highValueMakerChecker && (
            <div style={{ marginTop: "0.55rem", fontSize: "0.78rem", color: "#fbbf24" }}>
              Maker-Checker Policy: Delta &gt; $5,000 or CRITICAL_BREAK requires OPS_CHECKER / ADMIN sign-off.
            </div>
          )}
        </div>

        <div className="diff-box" style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#38bdf8", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
              <Sparkles size={15} /> LANGGRAPH POLICY-RAG BREAK INVESTIGATOR
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: "0.35rem 0.7rem", fontSize: "0.78rem" }}
              disabled={investigating}
              onClick={() => void handleInvestigate()}
            >
              <Sparkles size={14} />
              {investigating ? "Running 4-Agent Graph..." : "Investigate with LangGraph"}
            </button>
          </div>
          <input
            className="input"
            placeholder="Optional SOP question (e.g., Check POL-SETTLE-01 cutoff rules or test prompt injection)..."
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          {agentError && (
            <div style={{ fontSize: "0.8rem", color: "#f87171" }}>
              {agentError}
            </div>
          )}
          {latestInv && (
            <div
              style={{
                background: latestInv.blockedByGuardrail ? "rgba(239,68,68,0.12)" : "rgba(56,189,248,0.08)",
                border: `1px solid ${latestInv.blockedByGuardrail ? "rgba(239,68,68,0.4)" : "rgba(56,189,248,0.28)"}`,
                borderRadius: 8,
                padding: "0.75rem",
                display: "flex",
                flexDirection: "column",
                gap: "0.5rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.4rem" }}>
                <span className={`badge ${latestInv.blockedByGuardrail ? "badge-rose" : "badge-emerald"}`}>
                  {latestInv.blockedByGuardrail ? <ShieldAlert size={12} /> : null}
                  Action: {latestInv.recommendedAction}
                </span>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  <span className="badge badge-indigo tabular-nums">
                    Faithfulness: {(Number(latestInv.faithfulnessScore) * 100).toFixed(1)}%
                  </span>
                  {latestInv.anomalyScore !== null && latestInv.anomalyScore !== undefined && (
                    <span
                      className={`badge ${
                        latestInv.anomalyTier === "SEVERE_ANOMALY" ? "badge-rose" : "badge-amber"
                      } tabular-nums`}
                    >
                      PyTorch MSE: {latestInv.anomalyScore} ({latestInv.anomalyTier})
                    </span>
                  )}
                  <span className="badge badge-slate mono">{latestInv.llmMode}</span>
                </div>
              </div>
              <div style={{ fontSize: "0.82rem", color: "#e2e8f0", lineHeight: 1.45 }}>
                {latestInv.rootCauseSummary}
              </div>
              {latestInv.citedPolicies.length > 0 && (
                <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ fontSize: "0.74rem", color: "#94a3b8" }}>SOP Citations:</span>
                  {latestInv.citedPolicies.map((pol) => (
                    <span key={pol} className="badge badge-cyan mono">
                      {pol}
                    </span>
                  ))}
                </div>
              )}
              {latestInv.agentTrace.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem", marginTop: "0.2rem" }}>
                  {latestInv.agentTrace.map((step, i) => (
                    <div key={i} className="mono" style={{ fontSize: "0.73rem", color: "#94a3b8" }}>
                      [{step.agent}] ({step.status}): {step.summary}
                    </div>
                  ))}
                </div>
              )}
              {latestInv.guardrailChecks.length > 0 && (
                <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                  {latestInv.guardrailChecks.map((gc, idx) => (
                    <span key={idx} className={`badge ${gc.passed ? "badge-emerald" : "badge-rose"} mono`}>
                      {gc.check}: {gc.passed ? "PASS" : "BLOCKED"}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {canResolve ? (
          <div className="diff-box" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#fbbf24" }}>
              OPERATOR HITL ACTION (OPTIMISTIC LOCK v{exception.version})
            </div>
            <label style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
              Approver Identity
              <input
                className="input"
                style={{ width: "100%", marginTop: "0.3rem" }}
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
              />
            </label>
            <label style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
              Resolution / Audit Justification
              <textarea
                className="textarea"
                style={{ marginTop: "0.3rem" }}
                placeholder="Enter custody/AP reconciliation approval notes..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-emerald"
                disabled={busy}
                onClick={() =>
                  void onResolve(exception.id, {
                    action: "APPROVE_POST",
                    resolvedBy: operator,
                    resolutionNotes: notes || "Approved & posted via Operations Workbench",
                    expectedVersion: exception.version,
                  })
                }
              >
                <CheckCircle2 size={15} /> Approve &amp; Auto-Post Ledger
              </button>
              <button
                type="button"
                className="btn btn-amber"
                disabled={busy}
                onClick={() =>
                  void onResolve(exception.id, {
                    action: "WRITE_OFF_FEE",
                    resolvedBy: operator,
                    resolutionNotes: notes || "Written off correspondent wire fee variance",
                    expectedVersion: exception.version,
                  })
                }
              >
                Write Off Fee
              </button>
              {exception.resolutionMode === "DEAD_LETTER" && (
                <button
                  type="button"
                  className="btn btn-rose"
                  disabled={busy}
                  onClick={() => void onReplay(exception.id)}
                >
                  <RotateCcw size={15} /> Replay via ML Worker
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="alert-banner" style={{ background: "rgba(16,185,129,0.12)", border: "1px solid rgba(16,185,129,0.35)" }}>
            <span>
              Resolved as <strong>{exception.resolutionMode}</strong> by{" "}
              <span className="mono">{exception.resolvedBy ?? "rpa-worker"}</span>
            </span>
          </div>
        )}
      </aside>
    </div>
  );
}
