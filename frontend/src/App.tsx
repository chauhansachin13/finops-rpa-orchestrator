import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  BrainCircuit,
  Database,
  FileSpreadsheet,
  GitCompareArrows,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { apiClient } from "./api/client";
import { AuditTrailViewer } from "./components/AuditTrailViewer";
import { ExceptionDetailDrawer } from "./components/ExceptionDetailDrawer";
import { ExceptionQueue } from "./components/ExceptionQueue";
import { KpiHeader } from "./components/KpiHeader";
import { MlopsAndRagView } from "./components/MlopsAndRagView";
import { RpaConsole } from "./components/RpaConsole";
import { SimpleMatchView } from "./components/SimpleMatchView";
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

type TopSection = "match" | "queue" | "lab";
type LabTabId = "console" | "ledger" | "sql" | "mlops" | "audit";

export function App() {
  const [section, setSection] = useState<TopSection>("match");
  const [labTab, setLabTab] = useState<LabTabId>("console");
  const [role, setRole] = useState<FinOpsRole>("OPS_CHECKER");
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

  const openExceptions = useMemo(
    () => exceptions.filter((e) => e.resolutionMode === "HITL_REQUIRED" || e.resolutionMode === "DEAD_LETTER"),
    [exceptions]
  );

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
          ? `Batch ${resp.batch.batchCode} moved to Retry Queue after worker failover.`
          : `Checked ${resp.batch.totalItems} payments in ${resp.batch.batchCode}: ${resp.batch.autoMatchedCount + resp.batch.autoResolvedCount} auto-cleared, ${resp.batch.hitlRequiredCount + resp.batch.dlqCount} need review.`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Sample run failed" });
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
        text: `Checked ${file.name} (${res.ingestedItems} rows): ${res.batch.autoMatchedCount + res.batch.autoResolvedCount} auto-cleared, ${res.batch.hitlRequiredCount + res.batch.dlqCount} need your review.`,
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
      if (selectedException?.id === id) setSelectedException(updated);
      setBanner({ type: "info", text: `Payment ${updated.caseCode} approved & posted.` });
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
        text: `Retried ${updated.caseCode}: ${updated.predictedCategory} -> ${updated.resolutionMode}`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Exception replay failed" });
    } finally {
      setBusy(false);
    }
  };

  const handleQuickApprove = async (exc: ExceptionCaseView) => {
    await handleResolveException(exc.id, {
      action: "APPROVE_POST",
      resolvedBy: "ops-workbench",
      resolutionNotes: "Approved directly from Match Payments screen",
      expectedVersion: exc.version,
    });
  };

  const latestBatch = batches[0] ?? null;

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
                <p className="brand-subtitle">Payment Matching Tool</p>
              </div>
            </div>

            <nav style={{ display: "flex", alignItems: "center", gap: "0.3rem", flexWrap: "wrap" }} aria-label="Primary Navigation">
              <button
                type="button"
                className={`tab-btn ${section === "match" ? "active" : ""}`}
                onClick={() => setSection("match")}
              >
                <FileSpreadsheet size={14} /> Match Payments
              </button>
              <button
                type="button"
                className={`tab-btn ${section === "queue" ? "active" : ""}`}
                onClick={() => setSection("queue")}
              >
                <GitCompareArrows size={14} /> Review Queue ({openExceptions.length})
              </button>
              <button
                type="button"
                className={`tab-btn ${section === "lab" ? "active" : ""}`}
                onClick={() => setSection("lab")}
              >
                <SlidersHorizontal size={14} /> Engineering Lab
              </button>
            </nav>

            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.76rem", color: "var(--ink-soft)", fontWeight: 600 }}>
                <ShieldCheck size={14} color="#1f6f43" />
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
                  <option value="OPS_CHECKER">Checker (Full Access)</option>
                  <option value="OPS_ANALYST">Analyst (&le;$5k Only)</option>
                  <option value="AUDITOR">Auditor (View Only)</option>
                </select>
              </label>
              <button type="button" className="btn" style={{ padding: "0.42rem 0.78rem" }} onClick={() => void loadAll()}>
                <RefreshCw size={13} /> Refresh
              </button>
            </div>
          </header>
        </div>

        <div className="hero-inner">
          <div>
            <h2 className="hero-heading">Match bank payments in seconds</h2>
            <p className="hero-copy">
              Upload your bank statement CSV (or click Try With Sample Data). Clean payments clear automatically, and only mismatches show up below for you to approve.
            </p>
          </div>
        </div>
      </div>

      <main className="main-container">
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

        {section === "match" && (
          <SimpleMatchView
            latestBatch={latestBatch}
            openExceptions={openExceptions}
            busy={busy}
            onUploadCsv={handleUploadCsv}
            onRunSampleBatch={() => handleSimulateAndRun(14, "CUSTODY_MT940_GATEWAY")}
            onInspectException={setSelectedException}
            onQuickApprove={handleQuickApprove}
            onReplayException={handleReplayException}
          />
        )}

        {section === "queue" && (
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

        {section === "lab" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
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

            <div className="tabs-bar">
              <div className="tabs-group">
                <button
                  type="button"
                  className={`tab-btn ${labTab === "console" ? "active" : ""}`}
                  onClick={() => setLabTab("console")}
                >
                  <Bot size={15} /> Batch History &amp; Steps ({batches.length})
                </button>
                <button
                  type="button"
                  className={`tab-btn ${labTab === "ledger" ? "active" : ""}`}
                  onClick={() => setLabTab("ledger")}
                >
                  <FileSpreadsheet size={15} /> Core SQL Ledger ({ledger.length})
                </button>
                <button
                  type="button"
                  className={`tab-btn ${labTab === "sql" ? "active" : ""}`}
                  onClick={() => setLabTab("sql")}
                >
                  <Database size={15} /> SQL Tuning Lab
                </button>
                <button
                  type="button"
                  className={`tab-btn ${labTab === "mlops" ? "active" : ""}`}
                  onClick={() => setLabTab("mlops")}
                >
                  <BrainCircuit size={15} /> AI &amp; MLOps Guardrails
                </button>
                <button
                  type="button"
                  className={`tab-btn ${labTab === "audit" ? "active" : ""}`}
                  onClick={() => setLabTab("audit")}
                >
                  <ScrollText size={15} /> Compliance Audit Trail ({auditEvents.length})
                </button>
              </div>
            </div>

            {labTab === "console" && (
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

            {labTab === "ledger" && (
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

            {labTab === "sql" && (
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

            {labTab === "mlops" && (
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

            {labTab === "audit" && (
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
          </div>
        )}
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
