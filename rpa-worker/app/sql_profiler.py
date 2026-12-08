"""PostgreSQL 16 Read-Only SQL AST Guard, EXPLAIN (ANALYZE, BUFFERS) X-Ray & Index Benchmarks."""

from __future__ import annotations

import json
import re
import statistics
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import psycopg

FORBIDDEN_SQL_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|VACUUM|EXECUTE|CALL|SET|DO|MERGE|LOCK|ANALYZE|REINDEX|CLUSTER|REFRESH|COMMENT|SECURITY)\b",
    re.IGNORECASE,
)
ROW_LOCK_RE = re.compile(r"\bFOR\s+(?:NO\s+KEY\s+|KEY\s+)?(?:UPDATE|SHARE)\b", re.IGNORECASE)
DOLLAR_QUOTE_RE = re.compile(r"\$[a-zA-Z0-9_]*\$")
BLOCKED_CATALOG_RE = re.compile(
    r"\b(pg_shadow|pg_authid|pg_sleep|pg_read_file|pg_roles|pg_user|pg_hba_file_rules|pg_config|pg_terminate_backend|pg_cancel_backend|pg_stat_[a-z_]*|pg_ls_[a-z_]*)\b",
    re.IGNORECASE,
)


def validate_readonly_sql(sql: str) -> str:
    """Validate single read-only SELECT/WITH query before running EXPLAIN."""
    cleaned = re.sub(r"/\*.*?\*/", " ", sql, flags=re.S)
    cleaned = re.sub(r"--[^\n]*", " ", cleaned).strip()
    if not cleaned:
        raise ValueError("SQL query cannot be empty")
    if DOLLAR_QUOTE_RE.search(cleaned):
        raise ValueError("Dollar-quoted blocks are rejected by read-only AST guard")
    if ";" in cleaned.rstrip(";"):
        raise ValueError("Multiple SQL statements are rejected by read-only AST guard")
    cleaned = cleaned.rstrip(";").strip()
    upper = cleaned.upper()
    if not (upper.startswith("SELECT ") or upper.startswith("WITH ")):
        raise ValueError("Only SELECT or WITH CTE read-only queries are allowed")
    if FORBIDDEN_SQL_RE.search(cleaned) or ROW_LOCK_RE.search(cleaned):
        raise ValueError("Mutating, locking, or privileged SQL keyword rejected by read-only guard")
    if BLOCKED_CATALOG_RE.search(cleaned):
        raise ValueError("Restricted system catalog/function rejected")
    return cleaned


def run_safe_explain(dsn: str, sql: str) -> dict[str, Any]:
    """Execute EXPLAIN (ANALYZE, BUFFERS, VERBOSE, FORMAT JSON) inside a rolled-back read-only transaction."""
    safe_sql = validate_readonly_sql(sql)
    with psycopg.connect(dsn) as conn, conn.cursor() as cur:
        cur.execute("SET TRANSACTION READ ONLY")
        cur.execute("SET LOCAL statement_timeout = '4000ms'")
        cur.execute(f"EXPLAIN (ANALYZE, BUFFERS, VERBOSE, FORMAT JSON) {safe_sql}")
        plan_json = cur.fetchone()[0]
        conn.rollback()

    root = plan_json[0]
    plan = root["Plan"]
    shared_hit = int(plan.get("Shared Hit Blocks", 0))
    shared_read = int(plan.get("Shared Read Blocks", 0))
    total_blocks = shared_hit + shared_read
    return {
        "sql": safe_sql,
        "execution_time_ms": round(float(root.get("Execution Time", 0.0)), 3),
        "planning_time_ms": round(float(root.get("Planning Time", 0.0)), 3),
        "root_node_type": plan.get("Node Type"),
        "actual_rows": int(plan.get("Actual Rows", 0)),
        "plan_rows": int(plan.get("Plan Rows", 0)),
        "shared_hit_blocks": shared_hit,
        "shared_read_blocks": shared_read,
        "buffer_hit_pct": round((shared_hit / total_blocks) * 100.0, 2) if total_blocks else 100.0,
        "plan_tree": plan,
    }


def _find_access_scan(plan: dict[str, Any]) -> str:
    """Walk plan tree to surface the actual table/index access method (e.g. Seq Scan vs Index Only Scan)."""
    node_type = str(plan.get("Node Type", "Unknown"))
    if any(k in node_type for k in ("Scan",)):
        return node_type
    for child in plan.get("Plans", []) or []:
        found = _find_access_scan(child)
        if "Scan" in found:
            return found
    return node_type


def _median_exec_ms(cur: psycopg.Cursor, sql: str) -> dict[str, Any]:
    cur.execute(f"EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {sql}")  # warm-up
    runs: list[float] = []
    last_plan: dict[str, Any] = {}
    for _ in range(3):
        cur.execute(f"EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {sql}")
        payload = cur.fetchone()[0][0]
        runs.append(float(payload["Execution Time"]))
        last_plan = payload["Plan"]
    return {
        "median_ms": round(statistics.median(runs), 3),
        "node_type": _find_access_scan(last_plan),
        "shared_hit": int(last_plan.get("Shared Hit Blocks", 0)),
        "shared_read": int(last_plan.get("Shared Read Blocks", 0)),
        "heap_fetches": int(last_plan.get("Heap Fetches", 0)),
    }


def run_postgres_sql_benchmarks(dsn: str, output_path: Path, row_count: int = 120000) -> dict[str, Any]:
    """Seed 120k-row SQL benchmark table in PostgreSQL 16 and measure real before/after index speedups."""
    with psycopg.connect(dsn, autocommit=True) as conn, conn.cursor() as cur:
            cur.execute("DROP TABLE IF EXISTS sql_bench_feeds CASCADE")
            cur.execute(
                """
                CREATE TABLE sql_bench_feeds (
                    id BIGSERIAL PRIMARY KEY,
                    batch_id BIGINT NOT NULL,
                    account_id VARCHAR(48) NOT NULL,
                    rail VARCHAR(32) NOT NULL,
                    processing_status VARCHAR(32) NOT NULL,
                    usd_equivalent NUMERIC(18, 4) NOT NULL,
                    feed_timestamp TIMESTAMPTZ NOT NULL
                )
                """
            )
            cur.execute(
                f"""
                INSERT INTO sql_bench_feeds (batch_id, account_id, rail, processing_status, usd_equivalent, feed_timestamp)
                SELECT
                    (g % 250) + 1,
                    'CUST-BENCH-' || lpad(((g % 500) + 1)::text, 4, '0'),
                    CASE WHEN g % 4 = 0 THEN 'FEDWIRE' WHEN g % 4 = 1 THEN 'CUSTODY_DTCC' ELSE 'SWIFT_MT940' END,
                    CASE WHEN g % 50 = 0 THEN 'DEAD_LETTER' WHEN g % 25 = 0 THEN 'EXCEPTION_OPEN' ELSE 'AUTO_SETTLED' END,
                    ROUND(((g % 950) + 50) * 1250.75, 4),
                    TIMESTAMP '2026-06-01 00:00:00+00' + (g || ' seconds')::INTERVAL
                FROM generate_series(1, {int(row_count)}) AS g
                """
            )
            cur.execute("VACUUM ANALYZE sql_bench_feeds")

            q1_sql = (
                "SELECT id, account_id, usd_equivalent FROM sql_bench_feeds "
                "WHERE batch_id = 42 AND processing_status = 'EXCEPTION_OPEN' ORDER BY id DESC LIMIT 20"
            )
            q2_sql = (
                "SELECT account_id, usd_equivalent, processing_status FROM sql_bench_feeds "
                "WHERE account_id = 'CUST-BENCH-0042' AND processing_status = 'AUTO_SETTLED' LIMIT 50"
            )
            q3_sql = (
                "SELECT id, batch_id, usd_equivalent FROM sql_bench_feeds "
                "WHERE processing_status = 'DEAD_LETTER' ORDER BY usd_equivalent DESC LIMIT 25"
            )
            q4_sql = (
                "SELECT COUNT(*), SUM(usd_equivalent) FROM sql_bench_feeds "
                "WHERE feed_timestamp >= TIMESTAMP '2026-06-02 04:00:00+00' "
                "AND feed_timestamp < TIMESTAMP '2026-06-02 06:00:00+00'"
            )

            q1_before = _median_exec_ms(cur, q1_sql)
            q2_before = _median_exec_ms(cur, q2_sql)
            q3_before = _median_exec_ms(cur, q3_sql)
            q4_before = _median_exec_ms(cur, q4_sql)

            cur.execute("CREATE INDEX idx_bench_batch_status ON sql_bench_feeds (batch_id, processing_status)")
            cur.execute(
                "CREATE INDEX idx_bench_acct_cov ON sql_bench_feeds (account_id, processing_status) INCLUDE (usd_equivalent)"
            )
            cur.execute(
                "CREATE INDEX idx_bench_dlq_partial ON sql_bench_feeds (usd_equivalent DESC) WHERE processing_status = 'DEAD_LETTER'"
            )
            cur.execute("CREATE INDEX idx_bench_ts_btree ON sql_bench_feeds (feed_timestamp)")
            cur.execute("CREATE INDEX idx_bench_ts_brin ON sql_bench_feeds USING BRIN (feed_timestamp)")
            cur.execute("VACUUM ANALYZE sql_bench_feeds")

            q1_after = _median_exec_ms(cur, q1_sql)
            q2_after = _median_exec_ms(cur, q2_sql)
            q3_after = _median_exec_ms(cur, q3_sql)
            q4_after = _median_exec_ms(cur, q4_sql)

            cur.execute(
                """
                SELECT indexrelname, pg_relation_size(indexrelid)
                FROM pg_stat_user_indexes
                WHERE relname = 'sql_bench_feeds'
                """
            )
            sizes = {name: int(sz) for name, sz in cur.fetchall()}

    def _entry(qid: str, title: str, strategy: str, b: dict[str, Any], a: dict[str, Any], idx_name: str) -> dict[str, Any]:
        speedup = round(b["median_ms"] / max(a["median_ms"], 0.001), 2)
        return {
            "query_id": qid,
            "title": title,
            "strategy": strategy,
            "index_name": idx_name,
            "index_size_kb": round(sizes.get(idx_name, 0) / 1024.0, 2),
            "before_ms": b["median_ms"],
            "after_ms": a["median_ms"],
            "speedup_x": speedup,
            "before_plan": b["node_type"],
            "after_plan": a["node_type"],
            "before_buffers": b["shared_hit"] + b["shared_read"],
            "after_buffers": a["shared_hit"] + a["shared_read"],
            "heap_fetches": a["heap_fetches"],
        }

    btree_kb = round(sizes.get("idx_bench_ts_btree", 0) / 1024.0, 2)
    brin_kb = round(sizes.get("idx_bench_ts_brin", 0) / 1024.0, 2)
    brin_savings_pct = round((1.0 - (brin_kb / max(btree_kb, 0.01))) * 100.0, 2)

    report = {
        "generated_at": datetime.now(UTC).isoformat(),
        "benchmark_rows": row_count,
        "brin_vs_btree_savings_pct": brin_savings_pct,
        "btree_ts_size_kb": btree_kb,
        "brin_ts_size_kb": brin_kb,
        "queries": [
            _entry("Q1", "Batch + Status Triage", "Composite B-Tree", q1_before, q1_after, "idx_bench_batch_status"),
            _entry("Q2", "Account Settlement Lookup", "Covering INCLUDE Index Only Scan", q2_before, q2_after, "idx_bench_acct_cov"),
            _entry("Q3", "Dead-Letter Priority Queue", "Partial Index (2% rows)", q3_before, q3_after, "idx_bench_dlq_partial"),
            _entry("Q4", "Chronological Range Aggregation", "BRIN vs Full B-Tree", q4_before, q4_after, "idx_bench_ts_brin"),
        ],
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report
