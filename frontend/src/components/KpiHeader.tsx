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
          <span>Straight-Through Processing</span>
          <Activity size={16} color="#38bdf8" />
        </div>
        <div className="kpi-value tabular-nums" style={{ color: "#38bdf8" }}>
          {analytics ? `${analytics.stpRatePct.toFixed(2)}%` : "—"}
        </div>
        <div className="kpi-meta tabular-nums">
          {analytics
            ? `${analytics.totalStpItems.toLocaleString()} / ${analytics.totalFeedItems.toLocaleString()} items automated`
            : "Loading metrics..."}
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">
          <span>Auto-Resolved &amp; Matched</span>
          <Bot size={16} color="#10b981" />
        </div>
        <div className="kpi-value tabular-nums" style={{ color: "#34d399" }}>
          {analytics ? analytics.totalStpItems.toLocaleString() : "—"}
        </div>
        <div className="kpi-meta tabular-nums">
          {analytics
            ? `${analytics.totalAutoMatched} exact + ${analytics.totalAutoResolved} ML auto-posted`
            : "Deterministic + ML"}
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">
          <span>Analyst Hours Saved ROI</span>
          <Clock size={16} color="#818cf8" />
        </div>
        <div className="kpi-value tabular-nums" style={{ color: "#a5b4fc" }}>
          {analytics ? `${analytics.estimatedHoursSaved.toFixed(2)} hrs` : "—"}
        </div>
        <div className="kpi-meta tabular-nums">
          {analytics
            ? `Avg bot latency ${analytics.avgBotDurationMs.toFixed(0)} ms across ${analytics.totalBatches} batches`
            : "6.5 min manual baseline"}
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">
          <span>SLA Compliance</span>
          {analytics && analytics.slaBreachedOpenCount > 0 ? (
            <AlertTriangle size={16} color="#f59e0b" />
          ) : (
            <ShieldCheck size={16} color="#10b981" />
          )}
        </div>
        <div
          className="kpi-value tabular-nums"
          style={{
            color:
              analytics && analytics.slaCompliancePct < 80 ? "#fbbf24" : "#34d399",
          }}
        >
          {analytics ? `${analytics.slaCompliancePct.toFixed(1)}%` : "—"}
        </div>
        <div className="kpi-meta tabular-nums">
          {analytics
            ? `${analytics.totalHitlRequired} open HITL · ${analytics.slaBreachedOpenCount} SLA breached`
            : "T+1 settlement target"}
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-label">
          <span>DLQ &amp; Circuit Breaker</span>
          <ShieldAlert size={16} color={cb?.state === "CLOSED" ? "#34d399" : "#f87171"} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <span
            className="kpi-value tabular-nums"
            style={{ color: analytics && analytics.totalDlqItems > 0 ? "#f87171" : "#f1f5f9" }}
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
          <span>Worker :8103 fault tolerance</span>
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
