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
          <h2 className="panel-title">3-Way Reconciliation &amp; Exception HITL Queue</h2>
          <p style={{ margin: "0.2rem 0 0", fontSize: "0.82rem", color: "#94a3b8" }}>
            Inspect side-by-side Custodian/AP Feed vs SQL Ledger diffs, calibrated ML probabilities, and resolve or replay DLQ cases.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input
            type="search"
            className="input"
            placeholder="Search case, counterparty, rail..."
            aria-label="Search exceptions"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ minWidth: 210 }}
          />
          <select className="select" value={filterMode} onChange={(e) => onChangeMode(e.target.value)} aria-label="Filter resolution mode">
            <option value="">All Modes</option>
            <option value="HITL_REQUIRED">HITL_REQUIRED</option>
            <option value="DEAD_LETTER">DEAD_LETTER</option>
            <option value="AUTO_RECONCILED">AUTO_RECONCILED</option>
            <option value="APPROVED_BY_OPS">APPROVED_BY_OPS</option>
            <option value="REPLAYED_FROM_DLQ">REPLAYED_FROM_DLQ</option>
          </select>
          <select className="select" value={filterCategory} onChange={(e) => onChangeCategory(e.target.value)} aria-label="Filter category">
            <option value="">All Categories</option>
            <option value="FX_ROUNDING">FX_ROUNDING</option>
            <option value="TIMING_LAG">TIMING_LAG</option>
            <option value="FEE_VARIANCE">FEE_VARIANCE</option>
            <option value="DUPLICATE_ENTRY">DUPLICATE_ENTRY</option>
            <option value="CRITICAL_BREAK">CRITICAL_BREAK</option>
          </select>
          <select className="select" value={filterSeverity} onChange={(e) => onChangeSeverity(e.target.value)} aria-label="Filter severity">
            <option value="">All Severities</option>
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
              <th>Case</th>
              <th>Counterparty / Rail</th>
              <th>Category &amp; ML Conf</th>
              <th>Severity</th>
              <th>Delta USD</th>
              <th>BPS Var</th>
              <th>SLA Risk</th>
              <th>Resolution Mode</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {visibleExceptions.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ textAlign: "center", color: "#94a3b8", padding: "2rem" }}>
                  No exception cases match the current filters.
                </td>
              </tr>
            ) : (
              visibleExceptions.map((exc) => (
                <tr key={exc.id}>
                  <td>
                    <div className="mono" style={{ fontWeight: 700, color: "#7dd3fc" }}>{exc.caseCode}</div>
                    <div className="mono" style={{ fontSize: "0.72rem", color: "#64748b" }}>{exc.batchCode}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{exc.feedItem?.counterparty ?? "—"}</div>
                    <div className="mono" style={{ fontSize: "0.73rem", color: "#94a3b8" }}>
                      {exc.feedItem?.rail ?? "—"} &middot; {exc.feedItem?.feedRef ?? "—"}
                    </div>
                  </td>
                  <td>
                    <span className="badge badge-indigo">{exc.predictedCategory}</span>
                    <div className="tabular-nums" style={{ fontSize: "0.74rem", color: "#cbd5e1", marginTop: "0.25rem" }}>
                      {(Number(exc.mlConfidence) * 100).toFixed(1)}% conf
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
                        className="btn"
                        style={{ padding: "0.3rem 0.6rem", fontSize: "0.75rem" }}
                        onClick={() => onSelectException(exc)}
                      >
                        <Eye size={13} /> Review
                      </button>
                      {exc.resolutionMode === "DEAD_LETTER" && (
                        <button
                          type="button"
                          className="btn btn-rose"
                          style={{ padding: "0.3rem 0.6rem", fontSize: "0.75rem" }}
                          onClick={() => void onReplayException(exc.id)}
                        >
                          <RotateCcw size={13} /> Replay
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
