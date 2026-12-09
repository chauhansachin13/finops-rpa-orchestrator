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
    label: "Q1: Batch + Status Filter",
    sql: "SELECT id, processing_status, usd_equivalent FROM sql_bench_feeds WHERE batch_id = 42 AND processing_status = 'EXCEPTION_OPEN'",
  },
  {
    label: "Q2: Fast Covering Index",
    sql: "SELECT processing_status, usd_equivalent FROM sql_bench_feeds WHERE account_id = 'CUST-BENCH-0042'",
  },
  {
    label: "Q3: Retry Queue Lookup",
    sql: "SELECT id, batch_id, usd_equivalent FROM sql_bench_feeds WHERE processing_status = 'DEAD_LETTER' ORDER BY id DESC LIMIT 100",
  },
  {
    label: "Q4: BRIN Time Range",
    sql: "SELECT COUNT(*), COALESCE(SUM(usd_equivalent), 0) FROM sql_bench_feeds WHERE feed_timestamp >= TIMESTAMPTZ '2026-06-01 06:00:00+00' AND feed_timestamp < TIMESTAMPTZ '2026-06-01 08:00:00+00'",
  },
  {
    label: "Security Test: Blocked DELETE",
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
    <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">PostgreSQL Query Speedup Benchmarks ({benchmarks ? benchmarks.benchmark_rows.toLocaleString() : "120,000"} Rows)</h2>
            <p className="panel-subtitle">
              Real query speed comparisons before and after adding PostgreSQL indexes (Composite B-Tree, Covering INCLUDE, Partial, and space-saving BRIN).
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
                <th>Query Purpose</th>
                <th>Index Strategy</th>
                <th>Plan Improvement</th>
                <th>Before ms</th>
                <th>After ms</th>
                <th>Speedup</th>
                <th>Disk Reads (Before &rarr; After)</th>
                <th>Index Size</th>
              </tr>
            </thead>
            <tbody>
              {benchmarks?.queries.map((q) => (
                <tr key={q.query_id}>
                  <td className="mono" style={{ color: "var(--ink)", fontWeight: 600 }}>{q.query_id}</td>
                  <td>{q.title}</td>
                  <td>
                    <span className="badge badge-indigo">{q.strategy}</span>
                  </td>
                  <td className="mono" style={{ fontSize: "0.78rem" }}>
                    {q.before_plan} &rarr; <span style={{ color: "var(--accent-emerald)", fontWeight: 700 }}>{q.after_plan}</span>
                  </td>
                  <td className="mono tabular-nums">{q.before_ms.toFixed(3)} ms</td>
                  <td className="mono tabular-nums" style={{ color: "var(--accent-emerald)", fontWeight: 700 }}>
                    {q.after_ms.toFixed(3)} ms
                  </td>
                  <td className="mono tabular-nums" style={{ color: "var(--ink)", fontWeight: 700 }}>
                    {q.speedup_x}x
                  </td>
                  <td className="mono tabular-nums">
                    {q.before_buffers} &rarr; {q.after_buffers} (heap={q.heap_fetches})
                  </td>
                  <td className="mono tabular-nums">{q.index_size_kb} KB</td>
                </tr>
              )) ?? (
                <tr>
                  <td colSpan={9} style={{ textAlign: "center", color: "var(--ink-soft)", padding: "1.5rem" }}>
                    Loading PostgreSQL benchmark report from worker...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel panel-lime">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Interactive Read-Only SQL Query Plan Tester</h2>
            <p className="panel-subtitle">
              Pick a sample SQL query below and click <strong>Run EXPLAIN</strong> to inspect the PostgreSQL execution plan. Unsafe <span className="mono">DELETE/UPDATE</span> queries are blocked automatically.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={running}
            onClick={() => void handleRunExplain()}
          >
            <Play size={15} />
            {running ? "Testing Plan..." : "Run EXPLAIN (ANALYZE, BUFFERS)"}
          </button>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
          {PRESET_QUERIES.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="btn"
              style={{ fontSize: "0.76rem", padding: "0.36rem 0.72rem" }}
              onClick={() => setSqlInput(preset.sql)}
            >
              <Database size={13} /> {preset.label}
            </button>
          ))}
        </div>

        <textarea
          className="textarea mono"
          style={{ minHeight: 84, fontSize: "0.8rem", background: "var(--card)" }}
          value={sqlInput}
          onChange={(e) => setSqlInput(e.target.value)}
        />

        {explainError && (
          <div
            className="alert-banner"
            style={{
              marginTop: "0.8rem",
              background: "#fce4e6",
              border: "1px solid rgba(180,35,44,0.3)",
              color: "#8f1d24",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontWeight: 600 }}>
              <ShieldAlert size={16} color="#b4232c" />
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
                Cache Hit: {explainResult.buffer_hit_pct}% ({explainResult.shared_hit_blocks} hit / {explainResult.shared_read_blocks} read)
              </span>
              <span className="badge badge-amber tabular-nums">
                Rows: {explainResult.actual_rows} actual / {explainResult.plan_rows} est
              </span>
            </div>
            <pre
              className="mono"
              style={{
                background: "var(--ink)",
                border: "1px solid var(--border-strong)",
                borderRadius: 18,
                padding: "1rem",
                margin: 0,
                fontSize: "0.74rem",
                overflowX: "auto",
                maxHeight: 280,
                color: "#faf8f4",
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
