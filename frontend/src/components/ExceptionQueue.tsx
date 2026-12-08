import { useMemo, useState } from "react";
import { Eye, RotateCcw } from "lucide-react";
import type { ExceptionCaseView } from "../types/finops";

interface Props {
  exceptions: ExceptionCaseView[];
  filterMode: string;
  filterCategory: string;
  filterSeverity: string;
  onChangeMode: (val: string) => void;
  onChangeCategory: (val: string) => void;
  onChangeSeverity: (val: string) => void;
  onSelectException: (exc: ExceptionCaseView) => void;
  onReplayException: (id: number) => Promise<void>;
}

const RISK_BADGE: Record<string, string> = {
  BREACHED: "badge-rose",
  CRITICAL_LT_30M: "badge-amber",
  WARNING_LT_2H: "badge-indigo",
  ON_TRACK: "badge-emerald",
};

const SEV_BADGE: Record<string, string> = {
  CRITICAL: "badge-rose",
  HIGH: "badge-amber",
  MEDIUM: "badge-cyan",
  LOW: "badge-slate",
};

export function ExceptionQueue({
  exceptions,
  filterMode,
  filterCategory,
  filterSeverity,
  onChangeMode,
  onChangeCategory,
  onChangeSeverity,
  onSelectException,
  onReplayException,
}: Props) {
  const [searchQuery, setSearchQuery] = useState("");
  const visibleExceptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return exceptions;
    return exceptions.filter((exc) => {
      const hay = [
        exc.caseCode,
        exc.batchCode,
        exc.predictedCategory,
        exc.feedItem?.counterparty ?? "",
        exc.feedItem?.rail ?? "",
        exc.feedItem?.feedRef ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [exceptions, searchQuery]);

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Payment Mismatches Waiting for Review (HITL Queue)</h2>
          <p className="panel-subtitle">
            Payments the bot paused for safety. Click <strong>Review</strong> on any row to compare the Bank Statement vs. Company Ledger side-by-side and ask AI for root cause.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input
            type="search"
            className="input"
            placeholder="Search case, bank, rail..."
            aria-label="Search exceptions"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ minWidth: 210 }}
          />
          <select className="select" value={filterMode} onChange={(e) => onChangeMode(e.target.value)} aria-label="Filter resolution mode">
            <option value="">All Statuses</option>
            <option value="HITL_REQUIRED">Needs Human Review (HITL)</option>
            <option value="DEAD_LETTER">Retry Queue (DEAD_LETTER)</option>
            <option value="AUTO_RECONCILED">Auto-Cleared by ML</option>
            <option value="APPROVED_BY_OPS">Approved by Ops</option>
            <option value="REPLAYED_FROM_DLQ">Replayed from Retry Queue</option>
          </select>
          <select className="select" value={filterCategory} onChange={(e) => onChangeCategory(e.target.value)} aria-label="Filter category">
            <option value="">All Mismatch Types</option>
            <option value="FX_ROUNDING">FX_ROUNDING (Currency Diff)</option>
            <option value="TIMING_LAG">TIMING_LAG (Late Settlement)</option>
            <option value="FEE_VARIANCE">FEE_VARIANCE (Bank Wire Fee)</option>
            <option value="DUPLICATE_ENTRY">DUPLICATE_ENTRY (Sent Twice)</option>
            <option value="CRITICAL_BREAK">CRITICAL_BREAK (Missing / High Risk)</option>
          </select>
          <select className="select" value={filterSeverity} onChange={(e) => onChangeSeverity(e.target.value)} aria-label="Filter severity">
            <option value="">All Priorities</option>
            <option value="CRITICAL">CRITICAL</option>
            <option value="HIGH">HIGH</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="LOW">LOW</option>
          </select>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Case ID</th>
              <th>Counterparty / Network</th>
              <th>Mismatch Type &amp; ML Conf</th>
              <th>Priority</th>
              <th>Amount Diff (USD)</th>
              <th>BPS Diff</th>
              <th>Deadline Status</th>
              <th>Queue Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {visibleExceptions.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ textAlign: "center", color: "var(--text-secondary)", padding: "2rem" }}>
                  No exception cases match the current filters.
                </td>
              </tr>
            ) : (
              visibleExceptions.map((exc) => (
                <tr key={exc.id}>
                  <td>
                    <div className="mono" style={{ fontWeight: 700, color: "var(--ss-cobalt)" }}>{exc.caseCode}</div>
                    <div className="mono" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{exc.batchCode}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{exc.feedItem?.counterparty ?? "—"}</div>
                    <div className="mono" style={{ fontSize: "0.73rem", color: "var(--text-secondary)" }}>
                      {exc.feedItem?.rail ?? "—"} &middot; {exc.feedItem?.feedRef ?? "—"}
                    </div>
                  </td>
                  <td>
                    <span className="badge badge-indigo">{exc.predictedCategory}</span>
                    <div className="tabular-nums" style={{ fontSize: "0.74rem", color: "var(--text-secondary)", marginTop: "0.25rem" }}>
                      {(Number(exc.mlConfidence) * 100).toFixed(1)}% confidence
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${SEV_BADGE[exc.severity] ?? "badge-slate"}`}>{exc.severity}</span>
                  </td>
                  <td className="tabular-nums mono" style={{ fontWeight: 600 }}>
                    ${Number(exc.amountDeltaUsd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="tabular-nums">{Number(exc.bpsVariance).toFixed(2)} bps</td>
                  <td>
                    <span className={`badge ${RISK_BADGE[exc.slaRiskTier] ?? "badge-slate"}`}>
                      {exc.slaRiskTier} ({exc.minutesToSla}m)
                    </span>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        exc.resolutionMode === "DEAD_LETTER"
                          ? "badge-rose"
                          : exc.resolutionMode === "HITL_REQUIRED"
                            ? "badge-amber"
                            : "badge-emerald"
                      }`}
                    >
                      {exc.resolutionMode}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: "0.4rem" }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: "0.32rem 0.65rem", fontSize: "0.75rem" }}
                        onClick={() => onSelectException(exc)}
                      >
                        <Eye size={13} /> Review
                      </button>
                      {exc.resolutionMode === "DEAD_LETTER" && (
                        <button
                          type="button"
                          className="btn btn-rose"
                          style={{ padding: "0.32rem 0.65rem", fontSize: "0.75rem" }}
                          onClick={() => void onReplayException(exc.id)}
                        >
                          <RotateCcw size={13} /> Retry
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
