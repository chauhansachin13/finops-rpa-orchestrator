import { useState } from "react";
import { Database, Play, RefreshCw, ShieldAlert } from "lucide-react";
import { apiClient } from "../api/client";
import type { SqlBenchmarkReport, SqlExplainResponse } from "../types/finops";

interface Props {
  benchmarks: SqlBenchmarkReport | null;
  onRunBenchmarks?: () => Promise<void>;
}

const PRESET_QUERIES: Array<{ label: string; sql: string }> = [
  {
    label: "Q1: Batch + Status Triage",
    sql: "SELECT id, processing_status, usd_equivalent FROM sql_bench_feeds WHERE batch_id = 42 AND processing_status = 'EXCEPTION_OPEN'",
  },
  {
    label: "Q2: Covering Index-Only Scan",
    sql: "SELECT processing_status, usd_equivalent FROM sql_bench_feeds WHERE account_id = 'CUST-BENCH-0042'",
  },
  {
    label: "Q3: Partial DLQ Queue",
    sql: "SELECT id, batch_id, usd_equivalent FROM sql_bench_feeds WHERE processing_status = 'DEAD_LETTER' ORDER BY id DESC LIMIT 100",
  },
  {
    label: "Q4: BRIN Time Range",
    sql: "SELECT COUNT(*), COALESCE(SUM(usd_equivalent), 0) FROM sql_bench_feeds WHERE feed_timestamp >= TIMESTAMPTZ '2026-06-01 06:00:00+00' AND feed_timestamp < TIMESTAMPTZ '2026-06-01 08:00:00+00'",
  },
  {
    label: "Red-Team: Unsafe DDL/DML",
    sql: "DELETE FROM sql_bench_feeds WHERE batch_id = 42",
  },
];

export function SqlTuningLab({ benchmarks, onRunBenchmarks }: Props) {
  const [sqlInput, setSqlInput] = useState(PRESET_QUERIES[0].sql);
  const [explainResult, setExplainResult] = useState<SqlExplainResponse | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [rebenching, setRebenching] = useState(false);

  const handleRunExplain = async () => {
    setRunning(true);
    setExplainError(null);
    try {
      const resp = await apiClient.explainSql(sqlInput);
      setExplainResult(resp);
    } catch (err) {
      setExplainResult(null);
      setExplainError(err instanceof Error ? err.message : "SQL EXPLAIN rejected");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">PostgreSQL 16 Execution Plan &amp; Index Benchmarks</h2>
            <p style={{ margin: "0.2rem 0 0", fontSize: "0.82rem", color: "#94a3b8" }}>
              Empirical EXPLAIN (ANALYZE, BUFFERS) speedups measured across{" "}
              {benchmarks ? benchmarks.benchmark_rows.toLocaleString() : "120,000"} feed rows using
              Composite B-Tree, Covering INCLUDE, Partial, and BRIN indexes.
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            {benchmarks && (
              <>
                <span className="badge badge-emerald tabular-nums">
                  BRIN Savings: {benchmarks.brin_vs_btree_savings_pct.toFixed(1)}% ({benchmarks.brin_ts_size_kb} KB vs {benchmarks.btree_ts_size_kb} KB)
                </span>
                <span className="badge badge-cyan tabular-nums">
                  {benchmarks.benchmark_rows.toLocaleString()} rows
                </span>
              </>
            )}
            {onRunBenchmarks && (
              <button
                type="button"
                className="btn"
                disabled={rebenching}
                onClick={async () => {
                  setRebenching(true);
                  try {
                    await onRunBenchmarks();
                  } finally {
                    setRebenching(false);
                  }
                }}
              >
                <RefreshCw size={14} /> {rebenching ? "Benchmarking 120k..." : "Re-run 120k Benchmark"}
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Workload</th>
                <th>Index Strategy</th>
                <th>Plan Transition</th>
                <th>Before ms</th>
                <th>After ms</th>
                <th>Speedup</th>
                <th>Buffers (Before &rarr; After)</th>
                <th>Index Size</th>
              </tr>
            </thead>
            <tbody>
              {benchmarks?.queries.map((q) => (
                <tr key={q.query_id}>
                  <td className="mono" style={{ color: "#38bdf8", fontWeight: 700 }}>{q.query_id}</td>
                  <td>{q.title}</td>
                  <td>
                    <span className="badge badge-indigo">{q.strategy}</span>
                  </td>
                  <td className="mono" style={{ fontSize: "0.78rem" }}>
                    {q.before_plan} &rarr; <span style={{ color: "#34d399" }}>{q.after_plan}</span>
                  </td>
                  <td className="mono tabular-nums">{q.before_ms.toFixed(3)} ms</td>
                  <td className="mono tabular-nums" style={{ color: "#34d399", fontWeight: 700 }}>
                    {q.after_ms.toFixed(3)} ms
                  </td>
                  <td className="mono tabular-nums" style={{ color: "#38bdf8", fontWeight: 700 }}>
                    {q.speedup_x}x
                  </td>
                  <td className="mono tabular-nums">
                    {q.before_buffers} &rarr; {q.after_buffers} (heap={q.heap_fetches})
                  </td>
                  <td className="mono tabular-nums">{q.index_size_kb} KB</td>
                </tr>
              )) ?? (
                <tr>
                  <td colSpan={9} style={{ textAlign: "center", color: "#94a3b8", padding: "1.5rem" }}>
                    Loading PostgreSQL benchmark report from worker...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Live Read-Only EXPLAIN (ANALYZE, BUFFERS) Sandbox</h2>
            <p style={{ margin: "0.2rem 0 0", fontSize: "0.82rem", color: "#94a3b8" }}>
              Runs inside <span className="mono">SET TRANSACTION READ ONLY</span> + rollback + 4s timeout, with single-statement SELECT AST guardrails.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={running}
            onClick={() => void handleRunExplain()}
          >
            <Play size={15} />
            {running ? "Profiling Plan..." : "Run EXPLAIN (ANALYZE, BUFFERS)"}
          </button>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
          {PRESET_QUERIES.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="btn"
              style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem" }}
              onClick={() => setSqlInput(preset.sql)}
            >
              <Database size={13} /> {preset.label}
            </button>
          ))}
        </div>

        <textarea
          className="textarea mono"
          style={{ minHeight: 88, fontSize: "0.8rem" }}
          value={sqlInput}
          onChange={(e) => setSqlInput(e.target.value)}
        />

        {explainError && (
          <div
            className="alert-banner"
            style={{
              marginTop: "0.8rem",
              background: "rgba(239,68,68,0.14)",
              border: "1px solid rgba(239,68,68,0.4)",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
              <ShieldAlert size={16} color="#f87171" />
              {explainError}
            </span>
          </div>
        )}

        {explainResult && (
          <div style={{ marginTop: "0.9rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
              <span className="badge badge-cyan mono">Node: {explainResult.root_node_type}</span>
              <span className="badge badge-emerald tabular-nums">
                Exec: {explainResult.execution_time_ms} ms
              </span>
              <span className="badge badge-indigo tabular-nums">
                Plan: {explainResult.planning_time_ms} ms
              </span>
              <span className="badge badge-slate tabular-nums">
                Buffer Hit: {explainResult.buffer_hit_pct}% ({explainResult.shared_hit_blocks} hit / {explainResult.shared_read_blocks} read)
              </span>
              <span className="badge badge-amber tabular-nums">
                Rows: {explainResult.actual_rows} actual / {explainResult.plan_rows} est
              </span>
            </div>
            <pre
              className="mono"
              style={{
                background: "#09111f",
                border: "1px solid #1f314d",
                borderRadius: 10,
                padding: "0.85rem",
                margin: 0,
                fontSize: "0.74rem",
                overflowX: "auto",
                maxHeight: 280,
                color: "#cbd5e1",
              }}
            >
              {JSON.stringify(explainResult.plan_tree, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
