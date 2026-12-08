import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  BrainCircuit,
  Database,
  FileSpreadsheet,
  GitCompareArrows,
  RefreshCw,
  ScrollText,
  ShieldCheck,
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
  const [analytics, setAnalytics] = useState<RoiAnalytics | null>(null);
  const [batches, setBatches] = useState<RpaBatch[]>([]);
  const [exceptions, setExceptions] = useState<ExceptionCaseView[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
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
        text: err instanceof Error ? err.message : "Failed to reach Spring Boot API (:8083)",
      });
    }
  }, [filterMode, filterCategory, filterSeverity, auditEntityFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSimulateAndRun = async (count: number, sourceSystem: string) => {
    setBusy(true);
    setBanner(null);
    try {
      const resp = await apiClient.simulateBatch({ count, sourceSystem, autoRunRpa: true });
      setLatestSteps(resp.pipelineSteps);
      setBanner({
        type: resp.deadLettered ? "error" : "info",
        text: resp.deadLettered
          ? `Batch ${resp.batch.batchCode} routed to DEAD_LETTER after RPA worker circuit breaker trip.`
          : `Batch ${resp.batch.batchCode} reconciled: ${resp.batch.stpRatePct}% STP (${resp.batch.autoMatchedCount} matched, ${resp.batch.autoResolvedCount} ML auto-resolved, ${resp.batch.hitlRequiredCount} HITL).`,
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
        text: `Ingested & reconciled ${resp.batch.batchCode} (${resp.batch.stpRatePct}% STP).`,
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
        text: `CSV ${file.name} (${res.ingestedItems} rows) reconciled in ${res.batch.batchCode}: ${res.batch.stpRatePct}% STP.`,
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
        text: `Inspecting ${detail.batch.batchCode}: ${detail.feedItems.length} feed items, ${detail.exceptions.length} exceptions.`,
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

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Bot size={20} />
          </div>
          <div>
            <h1 className="brand-title">FinOps RPA Orchestrator</h1>
            <p className="brand-subtitle">
              3-Way Institutional Reconciliation &amp; ML Exception-Triage Workbench
            </p>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", flexWrap: "wrap" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.78rem", color: "#94a3b8" }}>
            <ShieldCheck size={15} color="#34d399" />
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
              <option value="OPS_CHECKER">OPS_CHECKER (Maker+Checker)</option>
              <option value="OPS_ANALYST">OPS_ANALYST (&le;$5k Maker)</option>
              <option value="AUDITOR">AUDITOR (Read-Only)</option>
            </select>
          </label>
          <span className="badge badge-cyan mono">Java :8083</span>
          <span className="badge badge-indigo mono">Py-ML :8103</span>
          <span className="badge badge-emerald mono">PG16 finops_rpa</span>
          <button type="button" className="btn" onClick={() => void loadAll()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </header>

      <main className="main-container">
        <KpiHeader
          analytics={analytics}
          onResetCircuitBreaker={async () => {
            await apiClient.resetCircuitBreaker();
            await loadAll();
          }}
        />

        {banner && (
          <div
            className="alert-banner"
            style={{
              background: banner.type === "error" ? "rgba(239,68,68,0.14)" : "rgba(56,189,248,0.12)",
              border: `1px solid ${banner.type === "error" ? "rgba(239,68,68,0.4)" : "rgba(56,189,248,0.35)"}`,
            }}
          >
            <span>{banner.text}</span>
            <button type="button" className="btn" style={{ padding: "0.2rem 0.5rem" }} onClick={() => setBanner(null)}>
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
              <Bot size={16} /> RPA Pipeline Console
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "exceptions" ? "active" : ""}`}
              onClick={() => setActiveTab("exceptions")}
            >
              <GitCompareArrows size={16} /> Exception HITL Queue ({exceptions.filter((e) => e.resolutionMode === "HITL_REQUIRED" || e.resolutionMode === "DEAD_LETTER").length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "ledger" ? "active" : ""}`}
              onClick={() => setActiveTab("ledger")}
            >
              <FileSpreadsheet size={16} /> Core SQL Ledger ({ledger.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "sql" ? "active" : ""}`}
              onClick={() => setActiveTab("sql")}
            >
              <Database size={16} /> SQL Tuning Lab
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "mlops" ? "active" : ""}`}
              onClick={() => setActiveTab("mlops")}
            >
              <BrainCircuit size={16} /> AI &amp; MLOps Guardrails
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "audit" ? "active" : ""}`}
              onClick={() => setActiveTab("audit")}
            >
              <ScrollText size={16} /> Compliance Audit Trail ({auditEvents.length})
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
              <h2 className="panel-title">Core Custody &amp; AP SQL Ledger</h2>
              <span className="badge badge-slate tabular-nums">{ledger.length} entries</span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ledger Ref</th>
                    <th>Account</th>
                    <th>Counterparty</th>
                    <th>Rail</th>
                    <th>Instrument / Invoice</th>
                    <th>Native Amount</th>
                    <th>USD Equivalent</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.map((row) => (
                    <tr key={row.id}>
                      <td className="mono" style={{ color: "#7dd3fc", fontWeight: 600 }}>{row.ledgerRef}</td>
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
              const res = await apiClient.triggerSlaScan();
              setBanner({ type: "info", text: `SLA scan completed: ${res.escalatedCount} overdue case(s) flagged.` });
              await loadAll();
            }}
          />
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
