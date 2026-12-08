package com.finops.rpa.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class WorkerDtos {

    private WorkerDtos() {}

    public record WorkerLedgerContext(
            @JsonProperty("ledger_ref") String ledgerRef,
            @JsonProperty("account_id") String accountId,
            @JsonProperty("counterparty") String counterparty,
            @JsonProperty("rail") String rail,
            @JsonProperty("currency") String currency,
            @JsonProperty("amount") double amount,
            @JsonProperty("usd_equivalent") double usdEquivalent,
            @JsonProperty("value_date") Instant valueDate
    ) {}

    public record WorkerFeedItem(
            @JsonProperty("feed_ref") String feedRef,
            @JsonProperty("expected_ledger_ref") String expectedLedgerRef,
            @JsonProperty("account_id") String accountId,
            @JsonProperty("counterparty") String counterparty,
            @JsonProperty("rail") String rail,
            @JsonProperty("currency") String currency,
            @JsonProperty("amount") double amount,
            @JsonProperty("fx_rate_to_usd") double fxRateToUsd,
            @JsonProperty("feed_timestamp") Instant feedTimestamp,
            @JsonProperty("ledger_match") WorkerLedgerContext ledgerMatch,
            @JsonProperty("seen_duplicate_count") int seenDuplicateCount,
            @JsonProperty("counterparty_hist_break_rate") double counterpartyHistBreakRate
    ) {}

    public record WorkerProcessBatchRequest(
            @JsonProperty("batch_code") String batchCode,
            @JsonProperty("idempotency_key") String idempotencyKey,
            @JsonProperty("source_system") String sourceSystem,
            @JsonProperty("items") List<WorkerFeedItem> items
    ) {}

    public record WorkerPipelineStep(
            @JsonProperty("step") String step,
            @JsonProperty("status") String status,
            @JsonProperty("duration_ms") int durationMs,
            @JsonProperty("records_in") int recordsIn,
            @JsonProperty("records_out") int recordsOut,
            @JsonProperty("notes") String notes
    ) {}

    public record WorkerItemResult(
            @JsonProperty("feed_ref") String feedRef,
            @JsonProperty("expected_ledger_ref") String expectedLedgerRef,
            @JsonProperty("matched_ledger_ref") String matchedLedgerRef,
            @JsonProperty("discrepancy_profile") String discrepancyProfile,
            @JsonProperty("predicted_category") String predictedCategory,
            @JsonProperty("ml_confidence") double mlConfidence,
            @JsonProperty("class_probabilities") Map<String, Double> classProbabilities,
            @JsonProperty("rule_matched") String ruleMatched,
            @JsonProperty("severity") String severity,
            @JsonProperty("resolution_mode") String resolutionMode,
            @JsonProperty("usd_equivalent") double usdEquivalent,
            @JsonProperty("amount_delta_usd") double amountDeltaUsd,
            @JsonProperty("bps_variance") double bpsVariance,
            @JsonProperty("date_lag_hours") double dateLagHours,
            @JsonProperty("notes") String notes
    ) {}

    public record WorkerBatchSummary(
            @JsonProperty("total_items") int totalItems,
            @JsonProperty("auto_matched_count") int autoMatchedCount,
            @JsonProperty("auto_resolved_count") int autoResolvedCount,
            @JsonProperty("hitl_required_count") int hitlRequiredCount,
            @JsonProperty("dlq_count") int dlqCount,
            @JsonProperty("stp_rate_pct") double stpRatePct,
            @JsonProperty("estimated_hours_saved") double estimatedHoursSaved
    ) {}

    public record WorkerProcessBatchResponse(
            @JsonProperty("batch_code") String batchCode,
            @JsonProperty("worker_node") String workerNode,
            @JsonProperty("pipeline_steps") List<WorkerPipelineStep> pipelineSteps,
            @JsonProperty("processing_duration_ms") long processingDurationMs,
            @JsonProperty("results") List<WorkerItemResult> results,
            @JsonProperty("summary") WorkerBatchSummary summary
    ) {}

    public record WorkerClassifyRequest(
            @JsonProperty("item") WorkerFeedItem item
    ) {}

    public record WorkerClassifyResponse(
            @JsonProperty("feed_ref") String feedRef,
            @JsonProperty("predicted_category") String predictedCategory,
            @JsonProperty("ml_confidence") double mlConfidence,
            @JsonProperty("class_probabilities") Map<String, Double> classProbabilities,
            @JsonProperty("engineered_features") Map<String, Double> engineeredFeatures,
            @JsonProperty("recommended_resolution") String recommendedResolution,
            @JsonProperty("severity") String severity
    ) {}

    public record WorkerSimulateRequest(
            @JsonProperty("count") int count,
            @JsonProperty("source_system") String sourceSystem,
            @JsonProperty("seed") Integer seed,
            @JsonProperty("ledger_entries") List<WorkerLedgerContext> ledgerEntries
    ) {}

    public record WorkerSimulateResponse(
            @JsonProperty("batch_code") String batchCode,
            @JsonProperty("source_system") String sourceSystem,
            @JsonProperty("items") List<WorkerFeedItem> items
    ) {}

    public record WorkerInvestigateRequest(
            @JsonProperty("case_code") String caseCode,
            @JsonProperty("predicted_category") String predictedCategory,
            @JsonProperty("ml_confidence") double mlConfidence,
            @JsonProperty("amount_delta_usd") double amountDeltaUsd,
            @JsonProperty("bps_variance") double bpsVariance,
            @JsonProperty("date_lag_hours") double dateLagHours,
            @JsonProperty("counterparty") String counterparty,
            @JsonProperty("rail") String rail,
            @JsonProperty("currency") String currency,
            @JsonProperty("feed_amount") double feedAmount,
            @JsonProperty("ledger_amount") Double ledgerAmount,
            @JsonProperty("counterparty_hist_break_rate") double counterpartyHistBreakRate,
            @JsonProperty("seen_duplicate_count") int seenDuplicateCount,
            @JsonProperty("resolution_mode") String resolutionMode,
            @JsonProperty("operator_question") String operatorQuestion,
            @JsonProperty("requested_by") String requestedBy
    ) {}

    public record WorkerInvestigateResponse(
            @JsonProperty("case_code") String caseCode,
            @JsonProperty("blocked_by_guardrail") boolean blockedByGuardrail,
            @JsonProperty("root_cause_summary") String rootCauseSummary,
            @JsonProperty("recommended_action") String recommendedAction,
            @JsonProperty("requires_checker_approval") boolean requiresCheckerApproval,
            @JsonProperty("faithfulness_score") double faithfulnessScore,
            @JsonProperty("cited_policies") List<String> citedPolicies,
            @JsonProperty("evidence_snippets") List<Map<String, String>> evidenceSnippets,
            @JsonProperty("agent_trace") List<Map<String, Object>> agentTrace,
            @JsonProperty("guardrail_checks") List<Map<String, Object>> guardrailChecks,
            @JsonProperty("llm_mode") String llmMode,
            @JsonProperty("anomaly_score") Double anomalyScore,
            @JsonProperty("anomaly_tier") String anomalyTier,
            @JsonProperty("thinking_used") Boolean thinkingUsed
    ) {
        public WorkerInvestigateResponse(
                String caseCode,
                boolean blockedByGuardrail,
                String rootCauseSummary,
                String recommendedAction,
                boolean requiresCheckerApproval,
                double faithfulnessScore,
                List<String> citedPolicies,
                List<Map<String, String>> evidenceSnippets,
                List<Map<String, Object>> agentTrace,
                List<Map<String, Object>> guardrailChecks,
                String llmMode
        ) {
            this(caseCode, blockedByGuardrail, rootCauseSummary, recommendedAction, requiresCheckerApproval,
                    faithfulnessScore, citedPolicies, evidenceSnippets, agentTrace, guardrailChecks, llmMode, null, null, false);
        }
    }

    public record WorkerSqlExplainRequest(
            @JsonProperty("sql") String sql
    ) {}
}
