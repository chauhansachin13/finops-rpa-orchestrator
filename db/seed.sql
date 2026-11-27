-- FinOps RPA Orchestrator - Idempotent Institutional Seed Dataset
-- Represents custody settlements, FX wires, DTCC trades, and ERP AP invoices

INSERT INTO ledger_entries (
    ledger_ref, account_id, counterparty, rail, instrument_or_invoice,
    currency, amount, usd_equivalent, value_date, settlement_status
) VALUES
('LDG-2026-0001', 'CUST-US-EQ-101', 'State Street Bank & Trust', 'SWIFT_MT940', 'US0378331005-AAPL', 'USD', 1250000.0000, 1250000.0000, NOW() - INTERVAL '18 hours', 'SETTLED'),
('LDG-2026-0002', 'CUST-EU-FI-204', 'Euroclear Bank SA/NV', 'SEPA_ISO20022', 'XS2154336102-BUND', 'EUR', 845000.0000, 916825.0000, NOW() - INTERVAL '22 hours', 'MATCHED'),
('LDG-2026-0003', 'CUST-UK-FX-309', 'BNY Mellon Custody', 'SWIFT_MT940', 'GB00B03MLX29-RDSA', 'GBP', 420000.0000, 535500.0000, NOW() - INTERVAL '14 hours', 'EXCEPTION'),
('LDG-2026-0004', 'AP-CORP-900', 'Bloomberg Finance L.P.', 'ERP_AP_INVOICE', 'INV-BBG-88421', 'USD', 48500.0000, 48500.0000, NOW() - INTERVAL '30 hours', 'EXCEPTION'),
('LDG-2026-0005', 'CUST-JP-EQ-512', 'Nomura Trust & Banking', 'SWIFT_MT940', 'JP3633400001-TM', 'JPY', 92000000.0000, 616400.0000, NOW() - INTERVAL '9 hours', 'SETTLED'),
('LDG-2026-0006', 'CASH-USD-001', 'JPMorgan Chase Clearing', 'FEDWIRE', 'FW-2026-99104', 'USD', 3100000.0000, 3100000.0000, NOW() - INTERVAL '6 hours', 'EXCEPTION'),
('LDG-2026-0007', 'AP-CORP-902', 'Snowflake Computing Inc.', 'ACH_NACHA', 'INV-SNOW-44109', 'USD', 62400.0000, 62400.0000, NOW() - INTERVAL '26 hours', 'EXCEPTION'),
('LDG-2026-0008', 'CUST-US-DTCC-440', 'DTCC Institutional Clearing', 'CUSTODY_DTCC', 'US5949181045-MSFT', 'USD', 1875000.0000, 1875000.0000, NOW() - INTERVAL '12 hours', 'SETTLED'),
('LDG-2026-0009', 'CUST-CH-FX-610', 'UBS Switzerland AG', 'SWIFT_MT940', 'CH0012032048-ROG', 'CHF', 310000.0000, 353400.0000, NOW() - INTERVAL '40 hours', 'OPEN'),
('LDG-2026-0010', 'AP-CORP-905', 'Refinitiv US LLC', 'ERP_AP_INVOICE', 'INV-REFI-30912', 'USD', 29800.0000, 29800.0000, NOW() - INTERVAL '15 hours', 'SETTLED'),
('LDG-2026-0011', 'CASH-EUR-004', 'Citibank N.A. London', 'SWIFT_MT940', 'FX-SPOT-EURUSD-77', 'EUR', 600000.0000, 651000.0000, NOW() - INTERVAL '5 hours', 'MATCHED'),
('LDG-2026-0012', 'CUST-CA-EQ-720', 'RBC Investor Services', 'SWIFT_MT940', 'CA7800871021-RY', 'CAD', 515000.0000, 375950.0000, NOW() - INTERVAL '32 hours', 'EXCEPTION')
ON CONFLICT (ledger_ref) DO NOTHING;

INSERT INTO rpa_batches (
    batch_code, idempotency_key, source_system, status,
    total_items, auto_matched_count, auto_resolved_count, hitl_required_count, dlq_count,
    stp_rate_pct, sla_deadline, created_by, completed_at
) VALUES
('BATCH-2026-0001', 'idem-seed-batch-2026-0001', 'CUSTODY_MT940_GATEWAY', 'COMPLETED',
 8, 4, 2, 2, 0, 75.00, NOW() + INTERVAL '3 hours', 'rpa-scheduler', NOW() - INTERVAL '2 hours'),
('BATCH-2026-0002', 'idem-seed-batch-2026-0002', 'ERP_AP_CONCUR_FEED', 'PARTIAL_EXCEPTION',
 4, 1, 0, 2, 1, 25.00, NOW() + INTERVAL '45 minutes', 'rpa-scheduler', NOW() - INTERVAL '25 minutes')
ON CONFLICT (batch_code) DO NOTHING;

INSERT INTO external_feed_items (
    batch_id, feed_ref, expected_ledger_ref, account_id, counterparty, rail,
    currency, amount, fx_rate_to_usd, usd_equivalent, feed_timestamp,
    discrepancy_profile, processing_status
)
SELECT b.id, v.feed_ref, v.expected_ledger_ref, v.account_id, v.counterparty, v.rail,
       v.currency, v.amount, v.fx_rate_to_usd, v.usd_equivalent, v.feed_timestamp,
       v.discrepancy_profile, v.processing_status
FROM rpa_batches b
JOIN (VALUES
    ('BATCH-2026-0001', 'FEED-MT940-9001', 'LDG-2026-0001', 'CUST-US-EQ-101', 'State Street Bank & Trust', 'SWIFT_MT940', 'USD', 1250000.0000, 1.000000, 1250000.0000, NOW() - INTERVAL '17 hours', 'EXACT_MATCH', 'AUTO_SETTLED'),
    ('BATCH-2026-0001', 'FEED-SEPA-9002', 'LDG-2026-0002', 'CUST-EU-FI-204', 'Euroclear Bank SA/NV', 'SEPA_ISO20022', 'EUR', 845000.1200, 1.085000, 916825.1302, NOW() - INTERVAL '21 hours', 'FX_ROUNDING', 'AUTO_SETTLED'),
    ('BATCH-2026-0001', 'FEED-MT940-9003', 'LDG-2026-0003', 'CUST-UK-FX-309', 'BNY Mellon Custody', 'SWIFT_MT940', 'GBP', 419820.0000, 1.275000, 535270.5000, NOW() - INTERVAL '13 hours', 'FEE_VARIANCE', 'EXCEPTION_OPEN'),
    ('BATCH-2026-0001', 'FEED-MT940-9005', 'LDG-2026-0005', 'CUST-JP-EQ-512', 'Nomura Trust & Banking', 'SWIFT_MT940', 'JPY', 92000000.0000, 0.006700, 616400.0000, NOW() - INTERVAL '8 hours', 'EXACT_MATCH', 'AUTO_SETTLED'),
    ('BATCH-2026-0001', 'FEED-FED-9006', 'LDG-2026-0006', 'CASH-USD-001', 'JPMorgan Chase Clearing', 'FEDWIRE', 'USD', 3100000.0000, 1.000000, 3100000.0000, NOW() + INTERVAL '14 hours', 'TIMING_LAG', 'EXCEPTION_OPEN'),
    ('BATCH-2026-0001', 'FEED-DTCC-9008', 'LDG-2026-0008', 'CUST-US-DTCC-440', 'DTCC Institutional Clearing', 'CUSTODY_DTCC', 'USD', 1875000.0000, 1.000000, 1875000.0000, NOW() - INTERVAL '11 hours', 'EXACT_MATCH', 'AUTO_SETTLED'),
    ('BATCH-2026-0001', 'FEED-MT940-9011', 'LDG-2026-0011', 'CASH-EUR-004', 'Citibank N.A. London', 'SWIFT_MT940', 'EUR', 599999.8800, 1.085000, 650999.8698, NOW() - INTERVAL '4 hours', 'FX_ROUNDING', 'AUTO_SETTLED'),
    ('BATCH-2026-0001', 'FEED-MT940-9012', 'LDG-2026-0012', 'CUST-CA-EQ-720', 'RBC Investor Services', 'SWIFT_MT940', 'CAD', 515000.0000, 0.730000, 375950.0000, NOW() - INTERVAL '32 hours', 'EXACT_MATCH', 'AUTO_SETTLED'),
    ('BATCH-2026-0002', 'FEED-AP-9104', 'LDG-2026-0004', 'AP-CORP-900', 'Bloomberg Finance L.P.', 'ERP_AP_INVOICE', 'USD', 48500.0000, 1.000000, 48500.0000, NOW() - INTERVAL '29 hours', 'DUPLICATE_ENTRY', 'EXCEPTION_OPEN'),
    ('BATCH-2026-0002', 'FEED-ACH-9107', 'LDG-2026-0007', 'AP-CORP-902', 'Snowflake Computing Inc.', 'ACH_NACHA', 'USD', 74900.0000, 1.000000, 74900.0000, NOW() - INTERVAL '25 hours', 'CRITICAL_BREAK', 'EXCEPTION_OPEN'),
    ('BATCH-2026-0002', 'FEED-AP-9110', 'LDG-2026-0010', 'AP-CORP-905', 'Refinitiv US LLC', 'ERP_AP_INVOICE', 'USD', 29800.0000, 1.000000, 29800.0000, NOW() - INTERVAL '14 hours', 'EXACT_MATCH', 'AUTO_SETTLED'),
    ('BATCH-2026-0002', 'FEED-ORPHAN-9999', NULL, 'CUST-CH-FX-610', 'Unknown Clearing Proxy', 'SWIFT_MT940', 'USD', 198500.0000, 1.000000, 198500.0000, NOW() - INTERVAL '3 hours', 'CRITICAL_BREAK', 'DEAD_LETTER')
) AS v(batch_code, feed_ref, expected_ledger_ref, account_id, counterparty, rail, currency, amount, fx_rate_to_usd, usd_equivalent, feed_timestamp, discrepancy_profile, processing_status)
ON b.batch_code = v.batch_code
WHERE NOT EXISTS (
    SELECT 1 FROM external_feed_items f WHERE f.feed_ref = v.feed_ref
);

INSERT INTO rpa_bot_runs (
    batch_id, run_idempotency_key, worker_node, state, current_step,
    attempt_count, records_processed, processing_duration_ms, pipeline_trace_json,
    sla_deadline, started_at, finished_at
)
SELECT b.id,
       'run-' || b.idempotency_key,
       'rpa-worker-seed-01',
       CASE WHEN b.batch_code = 'BATCH-2026-0001' THEN 'SUCCEEDED' ELSE 'SUCCEEDED' END,
       'AUTO_SETTLE_OR_ESCALATE',
       1,
       b.total_items,
       CASE WHEN b.batch_code = 'BATCH-2026-0001' THEN 184 ELSE 142 END,
       '["INGEST_FEED","SCHEMA_VALIDATE","FX_NORMALIZE","DETERMINISTIC_RULE_MATCH","ML_EXCEPTION_CLASSIFY","AUTO_SETTLE_OR_ESCALATE"]',
       b.sla_deadline,
       NOW() - INTERVAL '2 hours',
       NOW() - INTERVAL '2 hours' + INTERVAL '184 milliseconds'
FROM rpa_batches b
ON CONFLICT (run_idempotency_key) DO NOTHING;

INSERT INTO exception_cases (
    case_code, batch_id, external_feed_item_id, ledger_entry_id,
    severity, predicted_category, ml_confidence, rule_matched,
    amount_delta_usd, bps_variance, date_lag_hours,
    resolution_mode, sla_breached, sla_deadline, resolution_notes
)
SELECT v.case_code, f.batch_id, f.id, l.id,
       v.severity, v.predicted_category, v.ml_confidence, v.rule_matched,
       v.amount_delta_usd, v.bps_variance, v.date_lag_hours,
       v.resolution_mode, v.sla_breached, v.sla_deadline, v.resolution_notes
FROM (VALUES
    ('EXC-2026-0001', 'FEED-SEPA-9002', 'LDG-2026-0002', 'LOW', 'FX_ROUNDING', 0.9840, 'RULE_FX_TOLERANCE_5BPS', 0.1302, 0.0142, 1.00, 'AUTO_RECONCILED', FALSE, NOW() + INTERVAL '4 hours', 'Auto-posted FX rounding variance within 5 bps tolerance'),
    ('EXC-2026-0002', 'FEED-MT940-9011', 'LDG-2026-0011', 'LOW', 'FX_ROUNDING', 0.9795, 'RULE_FX_TOLERANCE_5BPS', 0.1302, 0.0200, 1.00, 'AUTO_RECONCILED', FALSE, NOW() + INTERVAL '4 hours', 'Auto-posted FX rounding variance within 5 bps tolerance'),
    ('EXC-2026-0003', 'FEED-MT940-9003', 'LDG-2026-0003', 'MEDIUM', 'FEE_VARIANCE', 0.9410, 'RULE_CUSTODY_WIRE_FEE', 229.5000, 4.2857, 1.00, 'HITL_REQUIRED', FALSE, NOW() + INTERVAL '90 minutes', 'Custodian deducted GBP 180 correspondent wire fee; confirm fee schedule'),
    ('EXC-2026-0004', 'FEED-FED-9006', 'LDG-2026-0006', 'MEDIUM', 'TIMING_LAG', 0.9180, 'RULE_T1_CUTOFF_SKEW', 0.0000, 0.0000, 20.00, 'HITL_REQUIRED', FALSE, NOW() + INTERVAL '25 minutes', 'Fedwire settlement value date crosses T+1 cutoff boundary'),
    ('EXC-2026-0005', 'FEED-AP-9104', 'LDG-2026-0004', 'HIGH', 'DUPLICATE_ENTRY', 0.9620, 'RULE_DUPLICATE_INVOICE_REF', 48500.0000, 10000.0000, 1.00, 'HITL_REQUIRED', TRUE, NOW() - INTERVAL '15 minutes', 'Duplicate Bloomberg invoice reference detected across consecutive feeds'),
    ('EXC-2026-0006', 'FEED-ACH-9107', 'LDG-2026-0007', 'CRITICAL', 'CRITICAL_BREAK', 0.9735, 'RULE_VARIANCE_GT_500BPS', 12500.0000, 2003.2051, 1.00, 'HITL_REQUIRED', FALSE, NOW() + INTERVAL '20 minutes', 'Invoice overbilled by $12,500 (+2003 bps) vs contracted ledger schedule'),
    ('EXC-2026-0007', 'FEED-ORPHAN-9999', NULL, 'CRITICAL', 'CRITICAL_BREAK', 0.9910, 'RULE_UNMAPPED_ORPHAN_FEED', 198500.0000, 10000.0000, 48.00, 'DEAD_LETTER', TRUE, NOW() - INTERVAL '40 minutes', 'Unmapped custodian feed routed to DLQ after failed ledger correlation')
) AS v(case_code, feed_ref, ledger_ref, severity, predicted_category, ml_confidence, rule_matched, amount_delta_usd, bps_variance, date_lag_hours, resolution_mode, sla_breached, sla_deadline, resolution_notes)
JOIN external_feed_items f ON f.feed_ref = v.feed_ref
LEFT JOIN ledger_entries l ON l.ledger_ref = v.ledger_ref
ON CONFLICT (case_code) DO NOTHING;

INSERT INTO audit_trail (
    event_uuid, entity_type, entity_id, action, actor, previous_state, new_state, details_json
) VALUES
('seed-evt-0001', 'RPA_BATCH', 'BATCH-2026-0001', 'BATCH_INGESTED', 'rpa-scheduler', NULL, 'INGESTED', '{"sourceSystem":"CUSTODY_MT940_GATEWAY","totalItems":8}'),
('seed-evt-0002', 'RPA_BOT_RUN', 'BATCH-2026-0001', 'PIPELINE_COMPLETED', 'rpa-worker-seed-01', 'RUNNING', 'SUCCEEDED', '{"stpRatePct":75.00,"durationMs":184}'),
('seed-evt-0003', 'EXCEPTION_CASE', 'EXC-2026-0001', 'AUTO_RECONCILED_BY_ML', 'rpa-worker-seed-01', 'OPEN', 'AUTO_RECONCILED', '{"category":"FX_ROUNDING","confidence":0.9840,"bpsVariance":0.0142}'),
('seed-evt-0004', 'EXCEPTION_CASE', 'EXC-2026-0005', 'SLA_BREACH_FLAGGED', 'sla-escalator', 'HITL_REQUIRED', 'HITL_REQUIRED', '{"caseCode":"EXC-2026-0005","reason":"SLA deadline exceeded"}'),
('seed-evt-0005', 'EXCEPTION_CASE', 'EXC-2026-0007', 'ROUTED_TO_DEAD_LETTER', 'rpa-worker-seed-01', 'OPEN', 'DEAD_LETTER', '{"feedRef":"FEED-ORPHAN-9999","amountDeltaUsd":198500.0}')
ON CONFLICT (event_uuid) DO NOTHING;
