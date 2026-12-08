import { ShieldCheck } from "lucide-react";
import type { AuditTrailEntry } from "../types/finops";

interface Props {
  events: AuditTrailEntry[];
  entityFilter: string;
  onChangeEntityFilter: (val: string) => void;
  onTriggerSlaScan: () => Promise<void>;
}

export function AuditTrailViewer({
  events,
  entityFilter,
  onChangeEntityFilter,
  onTriggerSlaScan,
}: Props) {
  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Immutable Compliance Audit Trail</h2>
          <p style={{ margin: "0.2rem 0 0", fontSize: "0.82rem", color: "#94a3b8" }}>
            Append-only PostgreSQL trigger-protected audit ledger recording every RPA step, circuit breaker trip, SLA escalation, and HITL decision.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <select
            className="select"
            value={entityFilter}
            onChange={(e) => onChangeEntityFilter(e.target.value)}
            aria-label="Filter audit entity type"
          >
            <option value="">All Entities</option>
            <option value="RPA_BATCH">RPA_BATCH</option>
            <option value="RPA_BOT_RUN">RPA_BOT_RUN</option>
            <option value="EXCEPTION_CASE">EXCEPTION_CASE</option>
            <option value="AGENT_INVESTIGATION">AGENT_INVESTIGATION</option>
            <option value="CIRCUIT_BREAKER">CIRCUIT_BREAKER</option>
            <option value="SLA_ESCALATOR">SLA_ESCALATOR</option>
          </select>
          <button type="button" className="btn btn-amber" onClick={() => void onTriggerSlaScan()}>
            <ShieldCheck size={15} /> Run SLA Breach Scan
          </button>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Entity Type</th>
              <th>Entity ID</th>
              <th>Action</th>
              <th>Actor</th>
              <th>Transition</th>
              <th>Details Payload</th>
            </tr>
          </thead>
          <tbody>
            {events.map((evt) => (
              <tr key={evt.id}>
                <td className="mono tabular-nums" style={{ fontSize: "0.75rem", whiteSpace: "nowrap" }}>
                  {new Date(evt.createdAt).toLocaleString()}
                </td>
                <td><span className="badge badge-cyan">{evt.entityType}</span></td>
                <td className="mono" style={{ color: "#7dd3fc" }}>{evt.entityId}</td>
                <td className="mono" style={{ fontWeight: 600 }}>{evt.action}</td>
                <td className="mono" style={{ fontSize: "0.78rem" }}>{evt.actor}</td>
                <td className="mono" style={{ fontSize: "0.75rem" }}>
                  {evt.previousState ?? "—"} &rarr; <strong>{evt.newState ?? "—"}</strong>
                </td>
                <td className="mono" style={{ fontSize: "0.73rem", color: "#94a3b8", maxWidth: 340 }}>
                  {evt.detailsJson}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
