-- FinOps RPA Orchestrator v2.0 - PostgreSQL 16 Schema
-- Institutional 3-Way Reconciliation, RPA Execution, Agentic RAG Investigations & SQL Performance

CREATE TABLE IF NOT EXISTS ledger_entries (
    id BIGSERIAL PRIMARY KEY,
    ledger_ref VARCHAR(64) NOT NULL UNIQUE,
    account_id VARCHAR(48) NOT NULL,
    counterparty VARCHAR(120) NOT NULL,
    rail VARCHAR(32) NOT NULL,
    instrument_or_invoice VARCHAR(80) NOT NULL,
    currency VARCHAR(3) NOT NULL,
    amount NUMERIC(18, 4) NOT NULL,
    usd_equivalent NUMERIC(18, 4) NOT NULL,
    value_date TIMESTAMPTZ NOT NULL,
    settlement_status VARCHAR(32) NOT NULL DEFAULT 'OPEN',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_account_date ON ledger_entries (account_id, value_date DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_status ON ledger_entries (settlement_status);
CREATE INDEX IF NOT EXISTS idx_ledger_counterparty ON ledger_entries (counterparty);
CREATE INDEX IF NOT EXISTS idx_ledger_ref_cov ON ledger_entries (ledger_ref) INCLUDE (account_id, counterparty, currency, amount, usd_equivalent, value_date, settlement_status);

CREATE TABLE IF NOT EXISTS rpa_batches (
    id BIGSERIAL PRIMARY KEY,
    batch_code VARCHAR(64) NOT NULL UNIQUE,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    source_system VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'INGESTED',
    total_items INTEGER NOT NULL DEFAULT 0,
    auto_matched_count INTEGER NOT NULL DEFAULT 0,
    auto_resolved_count INTEGER NOT NULL DEFAULT 0,
    hitl_required_count INTEGER NOT NULL DEFAULT 0,
    dlq_count INTEGER NOT NULL DEFAULT 0,
    stp_rate_pct NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
    sla_deadline TIMESTAMPTZ NOT NULL,
    created_by VARCHAR(64) NOT NULL DEFAULT 'rpa-orchestrator',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_batches_status ON rpa_batches (status);
CREATE INDEX IF NOT EXISTS idx_batches_created_at ON rpa_batches (created_at DESC);

CREATE TABLE IF NOT EXISTS external_feed_items (
    id BIGSERIAL PRIMARY KEY,
    batch_id BIGINT NOT NULL REFERENCES rpa_batches(id) ON DELETE CASCADE,
    feed_ref VARCHAR(64) NOT NULL,
    expected_ledger_ref VARCHAR(64),
    account_id VARCHAR(48) NOT NULL,
    counterparty VARCHAR(120) NOT NULL,
    rail VARCHAR(32) NOT NULL,
    currency VARCHAR(3) NOT NULL,
    amount NUMERIC(18, 4) NOT NULL,
    fx_rate_to_usd NUMERIC(14, 6) NOT NULL DEFAULT 1.000000,
    usd_equivalent NUMERIC(18, 4) NOT NULL,
    feed_timestamp TIMESTAMPTZ NOT NULL,
    discrepancy_profile VARCHAR(40) NOT NULL,
    processing_status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feed_batch_id ON external_feed_items (batch_id);
CREATE INDEX IF NOT EXISTS idx_feed_expected_ref ON external_feed_items (expected_ledger_ref);
CREATE INDEX IF NOT EXISTS idx_feed_status ON external_feed_items (processing_status);
CREATE INDEX IF NOT EXISTS idx_feed_batch_status ON external_feed_items (batch_id, processing_status);
CREATE INDEX IF NOT EXISTS idx_feed_ts_brin ON external_feed_items USING BRIN (feed_timestamp);

CREATE TABLE IF NOT EXISTS rpa_bot_runs (
    id BIGSERIAL PRIMARY KEY,
    batch_id BIGINT NOT NULL REFERENCES rpa_batches(id) ON DELETE CASCADE,
    run_idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    worker_node VARCHAR(64) NOT NULL,
    state VARCHAR(32) NOT NULL,
    current_step VARCHAR(48) NOT NULL,
    attempt_count INTEGER NOT NULL DEFAULT 1,
    records_processed INTEGER NOT NULL DEFAULT 0,
    processing_duration_ms BIGINT NOT NULL DEFAULT 0,
    pipeline_trace_json TEXT,
    error_message TEXT,
    sla_deadline TIMESTAMPTZ NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_bot_runs_batch ON rpa_bot_runs (batch_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_runs_state ON rpa_bot_runs (state);

CREATE TABLE IF NOT EXISTS exception_cases (
    id BIGSERIAL PRIMARY KEY,
    case_code VARCHAR(64) NOT NULL UNIQUE,
    batch_id BIGINT NOT NULL REFERENCES rpa_batches(id) ON DELETE CASCADE,
    external_feed_item_id BIGINT NOT NULL REFERENCES external_feed_items(id) ON DELETE CASCADE,
    ledger_entry_id BIGINT REFERENCES ledger_entries(id) ON DELETE SET NULL,
    severity VARCHAR(16) NOT NULL,
    predicted_category VARCHAR(40) NOT NULL,
    ml_confidence NUMERIC(6, 4) NOT NULL,
    rule_matched VARCHAR(80),
    amount_delta_usd NUMERIC(18, 4) NOT NULL DEFAULT 0.0000,
    bps_variance NUMERIC(12, 4) NOT NULL DEFAULT 0.0000,
    date_lag_hours NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    resolution_mode VARCHAR(32) NOT NULL,
    sla_breached BOOLEAN NOT NULL DEFAULT FALSE,
    sla_deadline TIMESTAMPTZ NOT NULL,
    resolution_notes TEXT,
    resolved_by VARCHAR(64),
    resolved_at TIMESTAMPTZ,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exc_batch ON exception_cases (batch_id);
CREATE INDEX IF NOT EXISTS idx_exc_mode_sla ON exception_cases (resolution_mode, sla_deadline);
CREATE INDEX IF NOT EXISTS idx_exc_category ON exception_cases (predicted_category);
CREATE INDEX IF NOT EXISTS idx_exc_open_partial ON exception_cases (sla_deadline ASC, amount_delta_usd DESC)
    WHERE resolution_mode IN ('HITL_REQUIRED', 'DEAD_LETTER');

CREATE TABLE IF NOT EXISTS agent_investigations (
    id BIGSERIAL PRIMARY KEY,
    exception_case_id BIGINT NOT NULL REFERENCES exception_cases(id) ON DELETE CASCADE,
    case_code VARCHAR(64) NOT NULL,
    root_cause_summary TEXT NOT NULL,
    recommended_action VARCHAR(48) NOT NULL,
    requires_checker_approval BOOLEAN NOT NULL DEFAULT FALSE,
    faithfulness_score NUMERIC(5, 4) NOT NULL DEFAULT 1.0000,
    cited_policies TEXT NOT NULL,
    agent_trace_json TEXT NOT NULL,
    guardrail_checks_json TEXT NOT NULL,
    llm_mode VARCHAR(40) NOT NULL DEFAULT 'offline-deterministic',
    requested_by VARCHAR(64) NOT NULL DEFAULT 'ops-workbench',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_inv_case ON agent_investigations (exception_case_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_trail (
    id BIGSERIAL PRIMARY KEY,
    event_uuid VARCHAR(64) NOT NULL UNIQUE,
    entity_type VARCHAR(40) NOT NULL,
    entity_id VARCHAR(64) NOT NULL,
    action VARCHAR(64) NOT NULL,
    actor VARCHAR(64) NOT NULL,
    previous_state VARCHAR(40),
    new_state VARCHAR(40),
    details_json TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_trail (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_trail (created_at DESC);

-- Enforce immutability of audit_trail rows at the database layer
CREATE OR REPLACE FUNCTION prevent_audit_trail_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_trail is append-only and immutable; % is prohibited', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_trail_immutable ON audit_trail;
CREATE TRIGGER trg_audit_trail_immutable
    BEFORE UPDATE OR DELETE ON audit_trail
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_trail_mutation();

-- Analytical View 1: Straight-Through Processing (STP%) and Operational ROI KPIs
CREATE OR REPLACE VIEW v_stp_kpis AS
SELECT
    COUNT(DISTINCT b.id) AS total_batches,
    COALESCE(SUM(b.total_items), 0) AS total_feed_items,
    COALESCE(SUM(b.auto_matched_count), 0) AS total_auto_matched,
    COALESCE(SUM(b.auto_resolved_count), 0) AS total_auto_resolved,
    COALESCE(SUM(b.auto_matched_count + b.auto_resolved_count), 0) AS total_stp_items,
    COALESCE(SUM(b.hitl_required_count), 0) AS total_hitl_required,
    COALESCE(SUM(b.dlq_count), 0) AS total_dlq_items,
    CASE
        WHEN COALESCE(SUM(b.total_items), 0) = 0 THEN 0.00
        ELSE ROUND(
            (SUM(b.auto_matched_count + b.auto_resolved_count)::NUMERIC / SUM(b.total_items)::NUMERIC) * 100.0,
            2
        )
    END AS stp_pct,
    ROUND(
        COALESCE(SUM(b.auto_matched_count + b.auto_resolved_count), 0)::NUMERIC * (6.5 / 60.0),
        2
    ) AS estimated_hours_saved,
    COALESCE(
        (SELECT ROUND(AVG(r.processing_duration_ms), 2)
         FROM rpa_bot_runs r
         WHERE r.state = 'SUCCEEDED'),
        0.00
    ) AS avg_bot_duration_ms
FROM rpa_batches b;

-- Analytical View 2: SLA Risk Queue for Open HITL & Dead-Letter Exceptions
CREATE OR REPLACE VIEW v_sla_risk_queue AS
SELECT
    e.id AS exception_id,
    e.case_code,
    b.batch_code,
    e.severity,
    e.predicted_category,
    e.ml_confidence,
    e.amount_delta_usd,
    e.bps_variance,
    e.date_lag_hours,
    e.resolution_mode,
    e.sla_breached,
    e.sla_deadline,
    ROUND(EXTRACT(EPOCH FROM (e.sla_deadline - NOW())) / 60.0, 1) AS minutes_to_sla,
    CASE
        WHEN e.sla_breached OR e.sla_deadline < NOW() THEN 'BREACHED'
        WHEN e.sla_deadline < NOW() + INTERVAL '30 minutes' THEN 'CRITICAL_LT_30M'
        WHEN e.sla_deadline < NOW() + INTERVAL '2 hours' THEN 'WARNING_LT_2H'
        ELSE 'ON_TRACK'
    END AS sla_risk_tier,
    f.feed_ref,
    f.counterparty,
    f.rail,
    f.currency,
    f.usd_equivalent AS feed_usd_equivalent,
    l.ledger_ref,
    l.usd_equivalent AS ledger_usd_equivalent
FROM exception_cases e
JOIN rpa_batches b ON b.id = e.batch_id
JOIN external_feed_items f ON f.id = e.external_feed_item_id
LEFT JOIN ledger_entries l ON l.id = e.ledger_entry_id
WHERE e.resolution_mode IN ('HITL_REQUIRED', 'DEAD_LETTER')
ORDER BY e.sla_deadline ASC, e.amount_delta_usd DESC;

-- Analytical View 3: Live Historical Counterparty Break Rates for ML Feature Engineering
CREATE OR REPLACE VIEW v_counterparty_break_stats AS
SELECT
    f.counterparty,
    COUNT(*) AS total_feed_items,
    SUM(CASE WHEN f.processing_status IN ('EXCEPTION_OPEN', 'DEAD_LETTER', 'RESOLVED') THEN 1 ELSE 0 END) AS break_count,
    ROUND(
        SUM(CASE WHEN f.processing_status IN ('EXCEPTION_OPEN', 'DEAD_LETTER', 'RESOLVED') THEN 1 ELSE 0 END)::NUMERIC
        / GREATEST(COUNT(*), 1)::NUMERIC,
        4
    ) AS historical_break_rate
FROM external_feed_items f
GROUP BY f.counterparty;
