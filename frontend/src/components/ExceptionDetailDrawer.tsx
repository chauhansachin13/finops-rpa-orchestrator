import { useState } from "react";
import { CheckCircle2, RotateCcw, X } from "lucide-react";
import type { ExceptionCaseView } from "../types/finops";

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

  if (!exception) return null;

  const canResolve =
    exception.resolutionMode === "HITL_REQUIRED" ||
    exception.resolutionMode === "DEAD_LETTER";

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
