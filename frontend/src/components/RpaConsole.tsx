import { useRef, useState } from "react";
import { ArrowUpRight, CheckCircle2, Download, FileUp, Play, RotateCcw, UploadCloud, XCircle } from "lucide-react";
import type { PipelineStep, RpaBatch } from "../types/finops";

const SAMPLE_CSV_TEMPLATE = [
  "feed_ref,expected_ledger_ref,account_id,counterparty,rail,currency,amount,fx_rate_to_usd",
  "FEED-CSV-101,LDG-2026-0001,CUST-US-EQ-101,State Street Bank & Trust,SWIFT_MT940,USD,1250000.00,1.0",
  "FEED-CSV-102,LDG-2026-0002,CUST-EU-FI-204,Euroclear Bank SA/NV,SEPA_ISO20022,EUR,845000.12,1.085",
  "FEED-CSV-103,LDG-NONE-999,CUST-EU-FI-204,Euroclear Bank SA/NV,SWIFT_MT940,USD,150000.00,1.0",
].join("\n");

interface Props {
  batches: RpaBatch[];
  latestSteps: PipelineStep[];
  busy: boolean;
  onSimulateAndRun: (count: number, sourceSystem: string) => Promise<void>;
  onIngestCustom: (rawJson: string, sourceSystem: string) => Promise<void>;
  onUploadCsv: (file: File, sourceSystem: string) => Promise<void>;
  onRunBatch: (batchId: number) => Promise<void>;
  onReplayBatch: (batchId: number) => Promise<void>;
  onInspectBatch: (batchId: number) => Promise<void>;
}

const SAMPLE_FEED_JSON = JSON.stringify(
  [
    {
      feedRef: "FEED-CUSTOM-101",
      expectedLedgerRef: "LDG-2026-0001",
      accountId: "CUST-US-EQ-101",
      counterparty: "State Street Bank & Trust",
      rail: "SWIFT_MT940",
      currency: "USD",
      amount: 1250000.0,
      fxRateToUsd: 1.0,
    },
    {
      feedRef: "FEED-CUSTOM-102",
      expectedLedgerRef: "LDG-2026-0002",
      accountId: "CUST-EU-FI-204",
      counterparty: "Euroclear Bank SA/NV",
      rail: "SEPA_ISO20022",
      currency: "EUR",
      amount: 845120.0,
      fxRateToUsd: 1.085,
    },
  ],
  null,
  2
);

export function RpaConsole({
  batches,
  latestSteps,
  busy,
  onSimulateAndRun,
  onIngestCustom,
  onUploadCsv,
  onRunBatch,
  onReplayBatch,
  onInspectBatch,
}: Props) {
  const [sourceSystem, setSourceSystem] = useState("CUSTODY_MT940_GATEWAY");
  const [feedCount, setFeedCount] = useState(14);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customJson, setCustomJson] = useState(SAMPLE_FEED_JSON);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
      <div className="panel panel-lime">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Upload Bank Statement &amp; Run Payment Matching Bot</h2>
            <p className="panel-subtitle">
              Download the <strong>Sample CSV</strong> bank statement, upload it back (or run a sample batch), and watch our AI workflow match against the Company Ledger.
            </p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            <select
              className="select"
              value={sourceSystem}
              onChange={(e) => setSourceSystem(e.target.value)}
              aria-label="Source system"
            >
              <option value="CUSTODY_MT940_GATEWAY">CUSTODY_MT940_GATEWAY</option>
              <option value="DTCC_SETTLEMENT_FEED">DTCC_SETTLEMENT_FEED</option>
              <option value="ERP_AP_CONCUR_FEED">ERP_AP_CONCUR_FEED</option>
              <option value="FEDWIRE_TREASURY">FEDWIRE_TREASURY</option>
            </select>
            <select
              className="select"
              value={feedCount}
              onChange={(e) => setFeedCount(Number(e.target.value))}
              aria-label="Feed batch size"
            >
              <option value={8}>8 Payments</option>
              <option value={14}>14 Payments</option>
              <option value={25}>25 Payments</option>
              <option value={50}>50 Payments</option>
            </select>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void onSimulateAndRun(feedCount, sourceSystem)}
            >
              <Play size={14} />
              {busy ? "Running Bot..." : "Run Sample Batch"}
              <span className="cta-arrow-chip">
                <ArrowUpRight size={13} />
              </span>
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setShowCustomForm((prev) => !prev)}
            >
              <UploadCloud size={14} />
              {showCustomForm ? "Hide JSON Paste" : "Paste JSON Feed"}
            </button>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void onUploadCsv(file, sourceSystem);
                  e.target.value = "";
                }
              }}
            />
            <button
              type="button"
              className="btn btn-emerald"
              disabled={busy}
              onClick={() => csvInputRef.current?.click()}
            >
              <FileUp size={14} />
              Upload CSV Statement
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: "text/csv;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "custody_statement_template.csv";
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              <Download size={14} />
              Sample CSV
            </button>
          </div>
        </div>

        {showCustomForm && (
          <div
            style={{
              background: "var(--card)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 20,
              padding: "1rem",
              marginBottom: "1rem",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.55rem" }}>
              <span style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--ink)" }}>
                Paste External Bank Statement Payload (JSON Array)
              </span>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void onIngestCustom(customJson, sourceSystem)}
              >
                Ingest &amp; Match Batch
              </button>
            </div>
            <textarea
              className="textarea mono"
              style={{ minHeight: 150, fontSize: "0.78rem" }}
              value={customJson}
              onChange={(e) => setCustomJson(e.target.value)}
            />
          </div>
        )}

        {latestSteps.length > 0 && (
          <div>
            <div className="mono" style={{ fontSize: "0.71rem", color: "var(--ink-soft)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em" }}>
              How the Bot Processed Your Latest Batch (6 Automated Steps)
            </div>
            <div className="pipeline-grid">
              {latestSteps.map((step, index) => {
                const failed = step.status === "FAILED";
                return (
                  <div key={`${step.step}-${index}`} className="pipeline-step-card">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="mono" style={{ fontSize: "0.72rem", color: "var(--ink)", fontWeight: 600 }}>
                        {index + 1}. {step.step}
                      </span>
                      {failed ? (
                        <XCircle size={15} color="#b4232c" />
                      ) : (
                        <CheckCircle2 size={15} color="#1f6f43" />
                      )}
                    </div>
                    <div className="tabular-nums" style={{ fontSize: "0.8rem", color: "var(--ink)", fontWeight: 600 }}>
                      {step.records_in} in &rarr; {step.records_out} out &middot; {step.duration_ms} ms
                    </div>
                    <div style={{ fontSize: "0.76rem", color: "var(--ink-soft)" }}>{step.notes}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Processed Payment Batches History</h2>
            <p className="panel-subtitle">Click <strong>Inspect Steps</strong> on any batch to view its 6 processing stages, or retry failed batches.</p>
          </div>
          <span className="badge badge-slate tabular-nums">{batches.length} total batches</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Batch ID</th>
                <th>Bank / Feed Source</th>
                <th>Status</th>
                <th>Total Rows</th>
                <th>Exact Matches</th>
                <th>ML Auto-Cleared</th>
                <th>Needs Review</th>
                <th>Retry Queue</th>
                <th>Auto-Clear %</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td className="mono" style={{ fontWeight: 600, color: "var(--ink)" }}>{b.batchCode}</td>
                  <td>{b.sourceSystem}</td>
                  <td>
                    <span
                      className={`badge ${
                        b.status === "COMPLETED"
                          ? "badge-emerald"
                          : b.status === "DEAD_LETTER"
                            ? "badge-rose"
                            : "badge-amber"
                      }`}
                    >
                      {b.status}
                    </span>
                  </td>
                  <td className="tabular-nums">{b.totalItems}</td>
                  <td className="tabular-nums">{b.autoMatchedCount}</td>
                  <td className="tabular-nums">{b.autoResolvedCount}</td>
                  <td className="tabular-nums">{b.hitlRequiredCount}</td>
                  <td className="tabular-nums" style={{ color: b.dlqCount > 0 ? "var(--accent-rose)" : "inherit", fontWeight: b.dlqCount > 0 ? 700 : 400 }}>
                    {b.dlqCount}
                  </td>
                  <td className="tabular-nums" style={{ fontWeight: 700, color: "var(--accent-emerald)" }}>
                    {Number(b.stpRatePct).toFixed(2)}%
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: "0.4rem" }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: "0.32rem 0.65rem", fontSize: "0.75rem" }}
                        onClick={() => void onInspectBatch(b.id)}
                      >
                        Inspect Steps
                      </button>
                      {b.status === "INGESTED" && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ padding: "0.32rem 0.65rem", fontSize: "0.75rem" }}
                          disabled={busy}
                          onClick={() => void onRunBatch(b.id)}
                        >
                          Run RPA
                        </button>
                      )}
                      {b.status === "DEAD_LETTER" && (
                        <button
                          type="button"
                          className="btn btn-rose"
                          style={{ padding: "0.32rem 0.65rem", fontSize: "0.75rem" }}
                          disabled={busy}
                          onClick={() => void onReplayBatch(b.id)}
                        >
                          <RotateCcw size={12} /> Replay Queue
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
