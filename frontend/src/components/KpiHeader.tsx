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
    <section className="kpi-band" aria-label="FinOps Operational KPIs">
      <div className="kpi-grid">
        <div className="kpi-card kpi-card-dark">
          <div className="kpi-label">
            <span>Auto-Cleared Rate (STP)</span>
            <span className="chip-icon" style={{ width: 28, height: 28, borderRadius: 10, background: "rgba(226, 244, 78, 0.16)", color: "var(--lime)" }}>
              <Activity size={14} />
            </span>
          </div>
          <div className="kpi-value tabular-nums">
            {analytics ? `${analytics.stpRatePct.toFixed(2)}%` : "—"}
          </div>
          <div className="kpi-meta tabular-nums">
            {analytics
              ? `${analytics.totalStpItems.toLocaleString()} of ${analytics.totalFeedItems.toLocaleString()} cleared automatically`
              : "Loading metrics..."}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Auto-Matched Items</span>
            <span className="chip-icon" style={{ width: 28, height: 28, borderRadius: 10, background: "var(--chip-green)" }}>
              <Bot size={14} />
            </span>
          </div>
          <div className="kpi-value tabular-nums" style={{ color: "var(--ink)" }}>
            {analytics ? analytics.totalStpItems.toLocaleString() : "—"}
          </div>
          <div className="kpi-meta tabular-nums">
            {analytics
              ? `${analytics.totalAutoMatched} exact + ${analytics.totalAutoResolved} ML small-diff`
              : "Rules + ML auto-clear"}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Manual Hours Saved</span>
            <span className="chip-icon" style={{ width: 28, height: 28, borderRadius: 10, background: "var(--chip-blue)" }}>
              <Clock size={14} />
            </span>
          </div>
          <div className="kpi-value tabular-nums" style={{ color: "var(--ink)" }}>
            {analytics ? `${analytics.estimatedHoursSaved.toFixed(2)} hrs` : "—"}
          </div>
          <div className="kpi-meta tabular-nums">
            {analytics
              ? `Avg speed ${analytics.avgBotDurationMs.toFixed(0)} ms · ${analytics.totalBatches} batches`
              : "6.5 min saved per item"}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>On-Time Deadline (SLA)</span>
            <span className="chip-icon" style={{ width: 28, height: 28, borderRadius: 10, background: analytics && analytics.slaBreachedOpenCount > 0 ? "var(--chip-yellow)" : "var(--chip-green)" }}>
              {analytics && analytics.slaBreachedOpenCount > 0 ? (
                <AlertTriangle size={14} />
              ) : (
                <ShieldCheck size={14} />
              )}
            </span>
          </div>
          <div
            className="kpi-value tabular-nums"
            style={{
              color:
                analytics && analytics.slaCompliancePct < 80 ? "var(--accent-amber)" : "var(--accent-emerald)",
            }}
          >
            {analytics ? `${analytics.slaCompliancePct.toFixed(1)}%` : "—"}
          </div>
          <div className="kpi-meta tabular-nums">
            {analytics
              ? `${analytics.totalHitlRequired} waiting review · ${analytics.slaBreachedOpenCount} overdue`
              : "T+1 settlement target"}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Retry Queue &amp; Failover</span>
            <span className="chip-icon" style={{ width: 28, height: 28, borderRadius: 10, background: "var(--chip-pink)" }}>
              <ShieldAlert size={14} />
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <span
              className="kpi-value tabular-nums"
              style={{ color: analytics && analytics.totalDlqItems > 0 ? "var(--accent-rose)" : "var(--ink)" }}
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
            <span>Circuit breaker protects worker</span>
            {cb && cb.state !== "CLOSED" && (
              <button type="button" className="btn" style={{ padding: "0.22rem 0.55rem", fontSize: "0.72rem" }} onClick={onResetCircuitBreaker}>
                <RefreshCw size={12} /> Reset
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
