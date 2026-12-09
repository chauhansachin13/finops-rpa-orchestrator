import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  BrainCircuit,
  Compass,
  Database,
  FileSpreadsheet,
  GitCompareArrows,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { apiClient } from "./api/client";
import { AuditTrailViewer } from "./components/AuditTrailViewer";
import { ExceptionDetailDrawer } from "./components/ExceptionDetailDrawer";
import { ExceptionQueue } from "./components/ExceptionQueue";
import { KpiHeader } from "./components/KpiHeader";
import { MlopsAndRagView } from "./components/MlopsAndRagView";
import { RpaConsole } from "./components/RpaConsole";
import { SqlTuningLab } from "./components/SqlTuningLab";
import type {
  AuditTrailEntry,
  ExceptionCaseView,
  FinOpsRole,
  LedgerEntry,
  MlopsDriftReport,
  PipelineStep,
  RagEvalReport,
  RoiAnalytics,
  RpaBatch,
  SqlBenchmarkReport,
} from "./types/finops";

type TabId = "console" | "exceptions" | "ledger" | "sql" | "mlops" | "audit";

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>("console");
  const [role, setRole] = useState<FinOpsRole>("OPS_CHECKER");
  const [showGuide, setShowGuide] = useState(true);
  const [analytics, setAnalytics] = useState<RoiAnalytics | null>(null);
  const [batches, setBatches] = useState<RpaBatch[]>([]);
  const [exceptions, setExceptions] = useState<ExceptionCaseView[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [auditEvents, setAuditEvents] = useState<AuditTrailEntry[]>([]);
  const [sqlBenchmarks, setSqlBenchmarks] = useState<SqlBenchmarkReport | null>(null);
  const [mlopsDrift, setMlopsDrift] = useState<MlopsDriftReport | null>(null);
  const [ragEval, setRagEval] = useState<RagEvalReport | null>(null);
  const [latestSteps, setLatestSteps] = useState<PipelineStep[]>([]);
  const [selectedException, setSelectedException] = useState<ExceptionCaseView | null>(null);

  const [filterMode, setFilterMode] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  const [filterSeverity, setFilterSeverity] = useState("");
  const [auditEntityFilter, setAuditEntityFilter] = useState("");

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: "info" | "error"; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [roiData, batchData, excData, ledgerData, auditData, sqlData, mlopsData, ragData] = await Promise.all([
        apiClient.getRoiAnalytics(),
        apiClient.listBatches(),
        apiClient.listExceptions({
          resolutionMode: filterMode || undefined,
          category: filterCategory || undefined,
          severity: filterSeverity || undefined,
        }),
        apiClient.listLedger(),
        apiClient.listAudit(auditEntityFilter || undefined),
        apiClient.getSqlBenchmarks().catch(() => null),
        apiClient.getMlopsDrift().catch(() => null),
        apiClient.getRagEval().catch(() => null),
      ]);
      setAnalytics(roiData);
      setBatches(batchData);
      setExceptions(excData);
      setLedger(ledgerData);
      setAuditEvents(auditData);
      if (sqlData) setSqlBenchmarks(sqlData);
      if (mlopsData) setMlopsDrift(mlopsData);
      if (ragData) setRagEval(ragData);
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to reach FinOps Java API",
      });
    }
  }, [filterMode, filterCategory, filterSeverity, auditEntityFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return ledger;
    return ledger.filter((row) =>
      [row.ledgerRef, row.accountId, row.counterparty, row.rail, row.instrumentOrInvoice, row.settlementStatus]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [ledger, ledgerSearch]);

  const handleSimulateAndRun = async (count: number, sourceSystem: string) => {
    setBusy(true);
    setBanner(null);
    try {
      const resp = await apiClient.simulateBatch({ count, sourceSystem, autoRunRpa: true });
      setLatestSteps(resp.pipelineSteps);
      setBanner({
        type: resp.deadLettered ? "error" : "info",
        text: resp.deadLettered
          ? `Batch ${resp.batch.batchCode} moved to Retry Queue (DEAD_LETTER) after worker failover.`
          : `Batch ${resp.batch.batchCode} finished: ${resp.batch.stpRatePct}% auto-cleared (${resp.batch.autoMatchedCount} exact + ${resp.batch.autoResolvedCount} ML cleared, ${resp.batch.hitlRequiredCount} need review).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Simulation failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleIngestCustom = async (rawJson: string, sourceSystem: string) => {
    setBusy(true);
    setBanner(null);
    try {
      const parsed = JSON.parse(rawJson);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error("Payload must be a non-empty JSON array of feed items");
      }
      const ingested = await apiClient.ingestCustomBatch({
        sourceSystem,
        items: parsed,
      });
      const resp = await apiClient.runRpaOnBatch(ingested.batch.id);
      setLatestSteps(resp.pipelineSteps);
      setBanner({
        type: "info",
        text: `Processed custom batch ${resp.batch.batchCode} (${resp.batch.stpRatePct}% auto-cleared).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Invalid JSON or ingest failure" });
    } finally {
      setBusy(false);
    }
  };

  const handleUploadCsv = async (file: File, sourceSystem: string) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiClient.uploadCsvBatch(file, sourceSystem, true);
      if (res.rpaRun) {
        setLatestSteps(res.rpaRun.pipelineSteps);
      }
      setBanner({
        type: res.rpaRun?.deadLettered ? "error" : "info",
        text: `Uploaded ${file.name} (${res.ingestedItems} rows) in batch ${res.batch.batchCode}: ${res.batch.stpRatePct}% auto-cleared.`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "CSV upload failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleRunBatch = async (batchId: number) => {
    setBusy(true);
    try {
      const resp = await apiClient.runRpaOnBatch(batchId);
      setLatestSteps(resp.pipelineSteps);
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Run failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleReplayBatch = async (batchId: number) => {
    setBusy(true);
    try {
      const resp = await apiClient.replayDlqBatch(batchId);
      setLatestSteps(resp.pipelineSteps);
      setBanner({ type: "info", text: `Replayed batch ${resp.batch.batchCode}: status=${resp.batch.status}` });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "DLQ replay failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleInspectBatch = async (batchId: number) => {
    try {
      const detail = await apiClient.getBatchDetail(batchId);
      const latestRun = detail.botRuns[0];
      if (latestRun?.pipelineTraceJson) {
        setLatestSteps(JSON.parse(latestRun.pipelineTraceJson) as PipelineStep[]);
      }
      setBanner({
        type: "info",
        text: `Loaded ${detail.batch.batchCode}: ${detail.feedItems.length} payment rows, ${detail.exceptions.length} flagged breaks.`,
      });
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Failed to load batch detail" });
    }
  };

  const handleResolveException = async (
    id: number,
    payload: { action: string; resolvedBy: string; resolutionNotes: string; expectedVersion: number }
  ) => {
    setBusy(true);
    try {
      const updated = await apiClient.resolveException(id, payload);
      setSelectedException(updated);
      setBanner({ type: "info", text: `Case ${updated.caseCode} resolved (${updated.resolutionMode}).` });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Resolution failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleReplayException = async (id: number) => {
    setBusy(true);
    try {
      const updated = await apiClient.replayException(id);
      if (selectedException?.id === id) setSelectedException(updated);
      setBanner({
        type: "info",
        text: `Replayed ${updated.caseCode}: ${updated.predictedCategory} -> ${updated.resolutionMode}`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Exception replay failed" });
    } finally {
      setBusy(false);
    }
  };

  const openReviewCount = exceptions.filter(
    (e) => e.resolutionMode === "HITL_REQUIRED" || e.resolutionMode === "DEAD_LETTER"
  ).length;

  return (
    <div className="app-shell">
      <div className="oslo-hero">
        <div className="topbar-wrap">
          <header className="topbar">
            <div className="brand">
              <div className="brand-icon" aria-hidden="true">
                <Sparkles size={18} />
              </div>
              <div>
                <h1 className="brand-title">FinOps RPA</h1>
                <p className="brand-subtitle">Oslo Custody Payment Matching Workbench</p>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.78rem", color: "var(--ink-soft)", fontWeight: 600 }}>
                <ShieldCheck size={14} color="#1f6f43" />
                Role:
                <select
                  className="select"
                  value={role}
                  aria-label="FinOps RBAC Role"
                  onChange={(e) => {
                    const next = e.target.value as FinOpsRole;
                    setRole(next);
                    apiClient.setRole(next);
                  }}
                >
                  <option value="OPS_CHECKER">OPS_CHECKER (Can Approve All Breaks)</option>
                  <option value="OPS_ANALYST">OPS_ANALYST (&le;$5k Maker Only)</option>
                  <option value="AUDITOR">AUDITOR (Read-Only View)</option>
                </select>
              </label>
              <button type="button" className="btn" onClick={() => setShowGuide((g) => !g)}>
                <Compass size={14} /> {showGuide ? "Hide Guide" : "Quick Guide"}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void loadAll()}>
                <RefreshCw size={14} /> Refresh
                <span className="cta-arrow-chip">
                  <ArrowUpRight size={13} />
                </span>
              </button>
            </div>
          </header>
        </div>

        <div className="hero-inner">
          <div>
            <span className="hero-eyebrow">
              <span className="hero-eyebrow-dot" />
              AI AGENT RECONCILIATION TEAM
            </span>
            <h2 className="hero-heading">Your payment matching engine that never sleeps</h2>
            <p className="hero-copy">
              Upload external bank statements or run sample batches — Python ML auto-clears safe matches and routes risky exceptions with grounded policy explanations for human review.
            </p>
          </div>
          <div className="hero-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                setActiveTab("console");
                void handleSimulateAndRun(14, "CUSTODY_MT940_GATEWAY");
              }}
            >
              {busy ? "Running Batch..." : "Start sample batch"}
              <span className="cta-arrow-chip">
                <ArrowUpRight size={14} />
              </span>
            </button>
            <button
              type="button"
              className="hero-btn-outline"
              onClick={() => setShowGuide((g) => !g)}
            >
              See how it works
            </button>
          </div>
        </div>
      </div>

      <main className="main-container">
        {showGuide && (
          <section className="guide-strip" aria-label="Quick Start Workflow Guide">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <strong style={{ fontSize: "0.95rem", color: "var(--ink)" }}>
                  How to Use This Workbench (3 Simple Steps)
                </strong>
                <span style={{ marginLeft: "0.55rem", fontSize: "0.82rem", color: "var(--ink-soft)" }}>
                  Matches external bank feeds against the internal PostgreSQL company ledger.
                </span>
              </div>
              <span className="badge badge-lime">Role: {role}</span>
            </div>
            <div className="guide-steps">
              <button type="button" className="guide-step-card" onClick={() => setActiveTab("console")}>
                <div className="step-num-row">
                  <span className="step-num-serif">01</span>
                  <span className="chip-icon" style={{ background: "var(--chip-yellow)" }}>
                    <Bot size={18} />
                  </span>
                </div>
                <div className="mono" style={{ fontSize: "0.7rem", fontWeight: 600, color: "var(--ink-soft)" }}>
                  UPLOAD BANK STATEMENT
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--ink-soft)", lineHeight: 1.45 }}>
                  Download <strong>Sample CSV</strong> or click <strong>Run Sample Batch</strong> to match payments automatically.
                </div>
              </button>

              <button type="button" className="guide-step-card" onClick={() => setActiveTab("exceptions")}>
                <div className="step-num-row">
                  <span className="step-num-serif">02</span>
                  <span className="chip-icon" style={{ background: "var(--chip-pink)" }}>
                    <GitCompareArrows size={18} />
                  </span>
                </div>
                <div className="mono" style={{ fontSize: "0.7rem", fontWeight: 600, color: "var(--ink-soft)" }}>
                  REVIEW FLAGGED BREAKS
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--ink-soft)", lineHeight: 1.45 }}>
                  Click <strong>Review</strong> on any flagged row, run <strong>LangGraph AI</strong>, and test <strong>Analyst vs Checker</strong> roles.
                </div>
              </button>

              <button type="button" className="guide-step-card" onClick={() => setActiveTab("audit")}>
                <div className="step-num-row">
                  <span className="step-num-serif">03</span>
                  <span className="chip-icon" style={{ background: "var(--chip-blue)" }}>
                    <ScrollText size={18} />
                  </span>
                </div>
                <div className="mono" style={{ fontSize: "0.7rem", fontWeight: 600, color: "var(--ink-soft)" }}>
                  VERIFY LEDGER, SQL &amp; AUDIT
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--ink-soft)", lineHeight: 1.45 }}>
                  Search the Company Ledger, run read-only <strong>SQL EXPLAIN</strong> plans, and inspect immutable audit logs.
                </div>
              </button>
            </div>
          </section>
        )}

        <KpiHeader
          analytics={analytics}
          onResetCircuitBreaker={async () => {
            try {
              await apiClient.resetCircuitBreaker();
              setBanner({ type: "info", text: "Python worker circuit breaker reset to CLOSED." });
              await loadAll();
            } catch (err) {
              setBanner({ type: "error", text: err instanceof Error ? err.message : "Circuit breaker reset blocked" });
            }
          }}
        />

        {banner && (
          <div
            className="alert-banner"
            style={{
              background: banner.type === "error" ? "#fce4e6" : "var(--chip-green)",
              border: `1px solid ${banner.type === "error" ? "rgba(180,35,44,0.3)" : "rgba(31,111,67,0.28)"}`,
              color: banner.type === "error" ? "#8f1d24" : "#164e2e",
            }}
          >
            <span>{banner.text}</span>
            <button type="button" className="btn" style={{ padding: "0.25rem 0.65rem" }} onClick={() => setBanner(null)}>
              Dismiss
            </button>
          </div>
        )}

        <div className="tabs-bar">
          <div className="tabs-group">
            <button
              type="button"
              className={`tab-btn ${activeTab === "console" ? "active" : ""}`}
              onClick={() => setActiveTab("console")}
            >
              <Bot size={15} /> 1. RPA Pipeline Console
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "exceptions" ? "active" : ""}`}
              onClick={() => setActiveTab("exceptions")}
            >
              <GitCompareArrows size={15} /> 2. Exception HITL Queue ({openReviewCount})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "ledger" ? "active" : ""}`}
              onClick={() => setActiveTab("ledger")}
            >
              <FileSpreadsheet size={15} /> 3. Core SQL Ledger ({ledger.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "sql" ? "active" : ""}`}
              onClick={() => setActiveTab("sql")}
            >
              <Database size={15} /> 4. SQL Tuning Lab
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "mlops" ? "active" : ""}`}
              onClick={() => setActiveTab("mlops")}
            >
              <BrainCircuit size={15} /> 5. AI &amp; MLOps Guardrails
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "audit" ? "active" : ""}`}
              onClick={() => setActiveTab("audit")}
            >
              <ScrollText size={15} /> 6. Compliance Audit Trail ({auditEvents.length})
            </button>
          </div>
        </div>

        {activeTab === "console" && (
          <RpaConsole
            batches={batches}
            latestSteps={latestSteps}
            busy={busy}
            onSimulateAndRun={handleSimulateAndRun}
            onIngestCustom={handleIngestCustom}
            onUploadCsv={handleUploadCsv}
            onRunBatch={handleRunBatch}
            onReplayBatch={handleReplayBatch}
            onInspectBatch={handleInspectBatch}
          />
        )}

        {activeTab === "exceptions" && (
          <ExceptionQueue
            exceptions={exceptions}
            filterMode={filterMode}
            filterCategory={filterCategory}
            filterSeverity={filterSeverity}
            onChangeMode={setFilterMode}
            onChangeCategory={setFilterCategory}
            onChangeSeverity={setFilterSeverity}
            onSelectException={setSelectedException}
            onReplayException={handleReplayException}
          />
        )}

        {activeTab === "ledger" && (
          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Company Official Ledger (PostgreSQL Reference Book)</h2>
                <p className="panel-subtitle">
                  Official custody &amp; corporate accounting entries. External bank CSV payments are checked against these records.
                </p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                <input
                  type="search"
                  className="input"
                  placeholder="Search ledger ref, bank, status..."
                  aria-label="Search company ledger"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  style={{ minWidth: 220 }}
                />
                <span className="badge badge-slate tabular-nums">{filteredLedger.length} entries</span>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ledger Ref</th>
                    <th>Account</th>
                    <th>Counterparty / Bank</th>
                    <th>Network</th>
                    <th>Instrument / Invoice</th>
                    <th>Native Amount</th>
                    <th>USD Equivalent</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedger.map((row) => (
                    <tr key={row.id}>
                      <td className="mono" style={{ color: "var(--ink)", fontWeight: 600 }}>{row.ledgerRef}</td>
                      <td className="mono">{row.accountId}</td>
                      <td>{row.counterparty}</td>
                      <td className="mono">{row.rail}</td>
                      <td className="mono">{row.instrumentOrInvoice}</td>
                      <td className="mono tabular-nums">{row.currency} {Number(row.amount).toLocaleString()}</td>
                      <td className="mono tabular-nums">${Number(row.usdEquivalent).toLocaleString()}</td>
                      <td>
                        <span
                          className={`badge ${
                            row.settlementStatus === "SETTLED"
                              ? "badge-emerald"
                              : row.settlementStatus === "EXCEPTION"
                                ? "badge-amber"
                                : "badge-cyan"
                          }`}
                        >
                          {row.settlementStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "sql" && (
          <SqlTuningLab
            benchmarks={sqlBenchmarks}
            onRunBenchmarks={async () => {
              try {
                const updated = await apiClient.runSqlBenchmarks();
                setSqlBenchmarks(updated);
                setBanner({ type: "info", text: `Live 120k PostgreSQL benchmark completed (${updated.queries.length} workloads).` });
              } catch (err) {
                setBanner({ type: "error", text: err instanceof Error ? err.message : "SQL benchmark failed" });
              }
            }}
          />
        )}

        {activeTab === "mlops" && (
          <MlopsAndRagView
            mlops={mlopsDrift}
            ragEval={ragEval}
            onRunMlops={async () => {
              try {
                const updated = await apiClient.runMlopsDrift();
                setMlopsDrift(updated);
                setBanner({ type: "info", text: `PyTorch Autoencoder & Drift Gate re-evaluated (ROC-AUC=${updated.pytorch_autoencoder.roc_auc}).` });
              } catch (err) {
                setBanner({ type: "error", text: err instanceof Error ? err.message : "MLOps retrain failed" });
              }
            }}
            onRunRagEval={async () => {
              try {
                const updated = await apiClient.runRagEval();
                setRagEval(updated);
                setBanner({ type: "info", text: `Policy RAG evaluated: Recall@3=${(updated.recall_at_3 * 100).toFixed(0)}%.` });
              } catch (err) {
                setBanner({ type: "error", text: err instanceof Error ? err.message : "RAG eval failed" });
              }
            }}
          />
        )}

        {activeTab === "audit" && (
          <AuditTrailViewer
            events={auditEvents}
            entityFilter={auditEntityFilter}
            onChangeEntityFilter={setAuditEntityFilter}
            onTriggerSlaScan={async () => {
              try {
                const res = await apiClient.triggerSlaScan();
                setBanner({ type: "info", text: `SLA scan completed: ${res.escalatedCount} overdue case(s) flagged.` });
                await loadAll();
              } catch (err) {
                setBanner({ type: "error", text: err instanceof Error ? err.message : "SLA scan failed" });
              }
            }}
          />
        )}

        <footer className="oslo-footer">
          <div className="oslo-footer-card">
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
              <span className="brand-icon" style={{ width: 28, height: 28, borderRadius: 9 }}>
                <Sparkles size={14} />
              </span>
              <span style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--ink)" }}>
                FinOps RPA Orchestrator &middot; Oslo Theme
              </span>
            </div>
            <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
              <span className="badge badge-slate mono">Java 21 Spring Boot</span>
              <span className="badge badge-cyan mono">Python 3.11 + PyTorch + LangGraph</span>
              <span className="badge badge-emerald mono">Azure PostgreSQL 16</span>
            </div>
          </div>
        </footer>
      </main>

      <ExceptionDetailDrawer
        exception={selectedException}
        busy={busy}
        onClose={() => setSelectedException(null)}
        onResolve={handleResolveException}
        onReplay={handleReplayException}
      />
    </div>
  );
}

export default App;
