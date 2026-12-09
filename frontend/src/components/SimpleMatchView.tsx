import { useRef, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  Download,
  Eye,
  FileUp,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { apiClient } from "../api/client";
import type { AgentInvestigationView, ExceptionCaseView, RpaBatch } from "../types/finops";

const SAMPLE_CSV_TEMPLATE = [
  "feed_ref,expected_ledger_ref,account_id,counterparty,rail,currency,amount,fx_rate_to_usd",
  "FEED-CSV-101,LDG-2026-0001,CUST-US-EQ-101,State Street Bank & Trust,SWIFT_MT940,USD,1250000.00,1.0",
  "FEED-CSV-102,LDG-2026-0002,CUST-EU-FI-204,Euroclear Bank SA/NV,SEPA_ISO20022,EUR,845000.12,1.085",
  "FEED-CSV-103,LDG-NONE-999,CUST-EU-FI-204,Euroclear Bank SA/NV,SWIFT_MT940,USD,150000.00,1.0",
].join("\n");

const FRIENDLY_CATEGORY: Record<string, string> = {
  FX_ROUNDING: "Currency rounding difference",
  TIMING_LAG: "Payment arrived late (timing difference)",
  FEE_VARIANCE: "Bank wire fee difference",
  DUPLICATE_ENTRY: "Duplicate payment sent twice",
  CRITICAL_BREAK: "Missing in company records (high risk)",
};

interface Props {
  latestBatch: RpaBatch | null;
  openExceptions: ExceptionCaseView[];
  busy: boolean;
  onUploadCsv: (file: File, sourceSystem: string) => Promise<void>;
  onRunSampleBatch: () => Promise<void>;
  onInspectException: (exc: ExceptionCaseView) => void;
  onQuickApprove: (exc: ExceptionCaseView) => Promise<void>;
  onReplayException: (id: number) => Promise<void>;
}

export function SimpleMatchView({
  latestBatch,
  openExceptions,
  busy,
  onUploadCsv,
  onRunSampleBatch,
  onInspectException,
  onQuickApprove,
  onReplayException,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [aiByCase, setAiByCase] = useState<Record<number, AgentInvestigationView>>({});
  const [aiLoadingId, setAiLoadingId] = useState<number | null>(null);
  const [aiErrorByCase, setAiErrorByCase] = useState<Record<number, string>>({});

  const handleFilePicked = (file: File | undefined) => {
    if (!file) return;
    void onUploadCsv(file, "CUSTODY_MT940_GATEWAY");
  };

  const handleAskAi = async (exc: ExceptionCaseView) => {
    setAiLoadingId(exc.id);
    setAiErrorByCase((prev) => ({ ...prev, [exc.id]: "" }));
    try {
      const result = await apiClient.investigateException(exc.id, {
        question: "",
        requestedBy: "ops-workbench",
      });
      setAiByCase((prev) => ({ ...prev, [exc.id]: result }));
    } catch (err) {
      setAiErrorByCase((prev) => ({
        ...prev,
        [exc.id]: err instanceof Error ? err.message : "Could not run AI check",
      }));
    } finally {
      setAiLoadingId(null);
    }
  };

  const downloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sample_bank_statement.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.35rem" }}>
      {/* Clean iLovePDF-style Upload Card */}
      <section className="dropzone-card" aria-label="Upload Bank Statement">
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          aria-label="Upload Bank CSV File"
          style={{ display: "none" }}
          onChange={(e) => {
            handleFilePicked(e.target.files?.[0]);
            e.target.value = "";
          }}
        />

        <div
          className={`dropzone-inner ${dragging ? "dragging" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFilePicked(e.dataTransfer.files?.[0]);
          }}
        >
          <div className="dropzone-icon-wrap">
            <FileUp size={26} />
          </div>

          <h2 className="font-serif dropzone-title">
            Drop your bank statement CSV here
          </h2>
          <p className="dropzone-copy">
            Upload your payment file to automatically clear matching payments and spot any errors.
          </p>

          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "center", marginTop: "0.4rem" }}>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp size={17} />
              {busy ? "Checking payments..." : "Select Bank CSV File"}
              <span className="cta-arrow-chip">
                <ArrowUpRight size={14} />
              </span>
            </button>

            <button
              type="button"
              className="btn btn-ink btn-lg"
              disabled={busy}
              onClick={() => void onRunSampleBatch()}
            >
              <Sparkles size={16} />
              {busy ? "Running..." : "Try With Sample Data"}
            </button>
          </div>

          <button type="button" className="text-link-btn" onClick={downloadSampleCsv}>
            <Download size={13} /> Download sample CSV file to see the format
          </button>
        </div>
      </section>

      {/* Latest Batch Result Summary — 3 Easy Numbers Only */}
      {latestBatch && (
        <section className="simple-summary-bar" aria-label="Latest Result Summary">
          <div className="simple-stat simple-stat-green">
            <span className="simple-stat-label">Auto-Cleared</span>
            <strong className="font-serif simple-stat-num tabular-nums">
              {latestBatch.autoMatchedCount + latestBatch.autoResolvedCount}
            </strong>
            <span className="simple-stat-sub">Matched cleanly by bot</span>
          </div>

          <div className="simple-stat simple-stat-amber">
            <span className="simple-stat-label">Needs Your Check</span>
            <strong className="font-serif simple-stat-num tabular-nums">
              {latestBatch.hitlRequiredCount + latestBatch.dlqCount}
            </strong>
            <span className="simple-stat-sub">Latest batch ({latestBatch.batchCode})</span>
          </div>

          <div className="simple-stat simple-stat-dark">
            <span className="simple-stat-label">Auto-Clear Rate</span>
            <strong className="font-serif simple-stat-num tabular-nums">
              {Number(latestBatch.stpRatePct).toFixed(0)}%
            </strong>
            <span className="simple-stat-sub">of {latestBatch.totalItems} payments automated</span>
          </div>
        </section>
      )}

      {/* Clean Action Cards for Payments Needing Decision */}
      <section className="panel">
        <div className="panel-header" style={{ marginBottom: "0.9rem" }}>
          <div>
            <h3 className="panel-title">
              Payments Waiting for Your Decision ({openExceptions.length})
            </h3>
            <p className="panel-subtitle">
              Only payments with differences or missing records show up here. Everything else is already cleared.
            </p>
          </div>
        </div>

        {openExceptions.length === 0 ? (
          <div
            style={{
              background: "var(--chip-green)",
              borderRadius: 20,
              padding: "1.4rem",
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              color: "#164e2e",
              fontWeight: 600,
            }}
          >
            <CheckCircle2 size={20} />
            All payments are clear! Upload another bank CSV above to check more payments.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {openExceptions.slice(0, 8).map((exc) => {
              const ai = aiByCase[exc.id];
              const aiErr = aiErrorByCase[exc.id];
              const highValue =
                Number(exc.amountDeltaUsd) > 5000 || exc.predictedCategory === "CRITICAL_BREAK";
              const reasonLabel =
                FRIENDLY_CATEGORY[exc.predictedCategory] ?? exc.predictedCategory;

              return (
                <div key={exc.id} className="decision-row-card">
                  <div className="decision-row-top">
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: "0.96rem", color: "var(--ink)" }}>
                          {exc.feedItem?.counterparty ?? exc.caseCode}
                        </strong>
                        <span className={`badge ${highValue ? "badge-rose" : "badge-amber"}`}>
                          ${Number(exc.amountDeltaUsd).toLocaleString()} diff
                        </span>
                        <span className="badge badge-slate mono">{exc.caseCode}</span>
                      </div>
                      <div style={{ fontSize: "0.83rem", color: "var(--ink-soft)", marginTop: "0.25rem" }}>
                        {reasonLabel} &middot;{" "}
                        {exc.feedItem ? `${exc.feedItem.currency} ${Number(exc.feedItem.amount).toLocaleString()} via ${exc.feedItem.rail}` : ""}
                        {highValue ? " · Requires Checker role" : ""}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
                      <button
                        type="button"
                        className="btn"
                        disabled={aiLoadingId === exc.id}
                        onClick={() => void handleAskAi(exc)}
                      >
                        <Sparkles size={14} />
                        {aiLoadingId === exc.id ? "Thinking..." : "Ask AI Why"}
                      </button>

                      <button
                        type="button"
                        className="btn"
                        onClick={() => onInspectException(exc)}
                      >
                        <Eye size={14} /> Compare
                      </button>

                      {exc.resolutionMode === "DEAD_LETTER" ? (
                        <button
                          type="button"
                          className="btn btn-rose"
                          disabled={busy}
                          onClick={() => void onReplayException(exc.id)}
                        >
                          <RotateCcw size={14} /> Retry
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-emerald"
                          disabled={busy}
                          onClick={() => void onQuickApprove(exc)}
                        >
                          <CheckCircle2 size={14} /> Approve
                        </button>
                      )}
                    </div>
                  </div>

                  {aiErr && (
                    <div style={{ fontSize: "0.8rem", color: "var(--accent-rose)", marginTop: "0.5rem", fontWeight: 600 }}>
                      {aiErr}
                    </div>
                  )}

                  {ai && (
                    <div className="inline-ai-box">
                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap", marginBottom: "0.35rem" }}>
                        <span className={`badge ${ai.blockedByGuardrail ? "badge-rose" : "badge-emerald"}`}>
                          {ai.blockedByGuardrail ? <ShieldAlert size={12} /> : <Sparkles size={12} />}
                          Suggested: {ai.recommendedAction}
                        </span>
                        {ai.citedPolicies.slice(0, 2).map((pol) => (
                          <span key={pol} className="badge badge-cyan mono">
                            {pol}
                          </span>
                        ))}
                      </div>
                      <div style={{ fontSize: "0.82rem", color: "var(--ink)", lineHeight: 1.5 }}>
                        {ai.rootCauseSummary}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {openExceptions.length > 8 && (
              <div style={{ fontSize: "0.82rem", color: "var(--ink-soft)", textAlign: "center", paddingTop: "0.35rem" }}>
                Showing the top 8 urgent payments ({openExceptions.length} total waiting review).
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
