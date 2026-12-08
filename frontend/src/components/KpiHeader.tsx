import {
  Activity,
  AlertTriangle,
  Bot,
  Clock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { RoiAnalytics } from "../types/finops";

interface Props {
  analytics: RoiAnalytics | null;
  onResetCircuitBreaker: () => void;
}

export function KpiHeader({ analytics, onResetCircuitBreaker }: Props) {
  const cb = analytics?.circuitBreaker;
  const cbBadge =
    cb?.state === "CLOSED"
      ? "badge-emerald"
      : cb?.state === "HALF_OPEN"
        ? "badge-amber"
        : "badge-rose";

  return (
    <section className="kpi-grid" aria-label="FinOps Operational KPIs">
      <div className="kpi-card">
        <div className="kpi-label">
          <span>Auto-Cleared Rate (STP %)</span>
          <Activity size={16} color="#005daa" />
        </div>
        <div className="kpi-value tabular-nums" style={{ color: "var(--ss-cobalt)" }}>
          {analytics ? `${analytics.stpRatePct.toFixed(2)}%` : "—"}
        </div>
        <div className="kpi-meta tabular-nums">
          {analytics
            ? `${analytics.totalStpItems.toLocaleString()} of ${analytics.totalFeedItems.toLocaleString()} payments cleared without human work`
            : "Loading metrics..."}
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">
          <span>Auto-Matched &amp; ML Cleared</span>
          <Bot size={16} color="#047857" />
        </div>
        <div className="kpi-value tabular-nums" style={{ color: "#047857" }}>
          {analytics ? analytics.totalStpItems.toLocaleString() : "—"}
        </div>
        <div className="kpi-meta tabular-nums">
          {analytics
            ? `${analytics.totalAutoMatched} exact + ${analytics.totalAutoResolved} ML small-variance cleared`
            : "Rules + ML auto-clear"}
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">
          <span>Manual Work Saved (ROI)</span>
          <Clock size={16} color="#3730a3" />
        </div>
        <div className="kpi-value tabular-nums" style={{ color: "#3730a3" }}>
          {analytics ? `${analytics.estimatedHoursSaved.toFixed(2)} hrs` : "—"}
        </div>
        <div className="kpi-meta tabular-nums">
          {analytics
            ? `Avg bot speed ${analytics.avgBotDurationMs.toFixed(0)} ms across ${analytics.totalBatches} batches`
            : "6.5 min saved per auto-cleared item"}
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">
          <span>On-Time Deadline (SLA)</span>
          {analytics && analytics.slaBreachedOpenCount > 0 ? (
            <AlertTriangle size={16} color="#b45309" />
          ) : (
            <ShieldCheck size={16} color="#047857" />
          )}
        </div>
        <div
          className="kpi-value tabular-nums"
          style={{
            color:
              analytics && analytics.slaCompliancePct < 80 ? "#b45309" : "#047857",
          }}
        >
          {analytics ? `${analytics.slaCompliancePct.toFixed(1)}%` : "—"}
        </div>
        <div className="kpi-meta tabular-nums">
          {analytics
            ? `${analytics.totalHitlRequired} need review · ${analytics.slaBreachedOpenCount} overdue`
            : "T+1 settlement target"}
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">
          <span>Retry Queue &amp; Failover</span>
          <ShieldAlert size={16} color={cb?.state === "CLOSED" ? "#047857" : "#b91c1c"} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <span
            className="kpi-value tabular-nums"
            style={{ color: analytics && analytics.totalDlqItems > 0 ? "#b91c1c" : "var(--ss-navy)" }}
          >
            {analytics ? analytics.totalDlqItems : "—"}
          </span>
          {cb && (
            <span className={`badge ${cbBadge}`}>
              CB: {cb.state}
            </span>
          )}
        </div>
        <div className="kpi-meta" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
          <span>Circuit breaker protects Python worker</span>
          {cb && cb.state !== "CLOSED" && (
            <button type="button" className="btn" style={{ padding: "0.2rem 0.5rem", fontSize: "0.72rem" }} onClick={onResetCircuitBreaker}>
              <RefreshCw size={12} /> Reset
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
