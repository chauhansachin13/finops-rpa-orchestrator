package com.finops.rpa.dto;

import com.finops.rpa.domain.ExternalFeedItem;
import com.finops.rpa.domain.LedgerEntry;
import com.finops.rpa.domain.RpaBatch;
import com.finops.rpa.domain.RpaBotRun;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class ApiDtos {

    private ApiDtos() {}

    public record FeedItemIngestDto(
            @NotBlank String feedRef,
            String expectedLedgerRef,
            @NotBlank String accountId,
            @NotBlank String counterparty,
            @NotBlank String rail,
            @NotBlank @Size(min = 3, max = 3) String currency,
            @NotNull @DecimalMin("0.01") BigDecimal amount,
            BigDecimal fxRateToUsd,
            Instant feedTimestamp,
            String discrepancyProfile
    ) {}

    public record BatchIngestRequest(
            String batchCode,
            String idempotencyKey,
            @NotBlank String sourceSystem,
            Integer slaMinutes,
            String createdBy,
            @NotEmpty @Valid List<FeedItemIngestDto> items
    ) {}

    public record SimulateBatchRequest(
            @Min(1) @Max(100) int count,
            String sourceSystem,
            Integer seed,
            boolean autoRunRpa
    ) {}

    public record BatchIngestResponse(
            RpaBatch batch,
            boolean idempotentReplay,
            List<ExternalFeedItem> feedItems
    ) {}

    public record BatchDetailResponse(
            RpaBatch batch,
            List<RpaBotRun> botRuns,
            List<ExternalFeedItem> feedItems,
            List<ExceptionCaseView> exceptions
    ) {}

    public record RunRpaResponse(
            RpaBatch batch,
            RpaBotRun botRun,
            boolean idempotentReplay,
            boolean deadLettered,
            List<WorkerDtos.WorkerPipelineStep> pipelineSteps,
            List<ExceptionCaseView> exceptions
    ) {}

    public record ExceptionCaseView(
            Long id,
            String caseCode,
            Long batchId,
            String batchCode,
            String severity,
            String predictedCategory,
            BigDecimal mlConfidence,
            String ruleMatched,
            BigDecimal amountDeltaUsd,
            BigDecimal bpsVariance,
            BigDecimal dateLagHours,
            String resolutionMode,
            boolean slaBreached,
            Instant slaDeadline,
            long minutesToSla,
            String slaRiskTier,
            String resolutionNotes,
            String resolvedBy,
            Instant resolvedAt,
            Long version,
            Instant createdAt,
            ExternalFeedItem feedItem,
            LedgerEntry ledgerEntry
    ) {}

    public record ResolveExceptionRequest(
            @NotBlank String action,
            @NotBlank String resolvedBy,
            String resolutionNotes,
            Long expectedVersion
    ) {}

    public record CircuitBreakerStatusDto(
            String state,
            int consecutiveFailures,
            int failureThreshold,
            Instant openedAt,
            long cooldownRemainingMs
    ) {}

    public record RoiAnalyticsResponse(
            long totalBatches,
            long totalFeedItems,
            long totalAutoMatched,
            long totalAutoResolved,
            long totalStpItems,
            long totalHitlRequired,
            long totalDlqItems,
            double stpRatePct,
            double estimatedHoursSaved,
            double slaCompliancePct,
            long slaBreachedOpenCount,
            double avgBotDurationMs,
            Map<String, Long> categoryBreakdown,
            CircuitBreakerStatusDto circuitBreaker
    ) {}

    public record InvestigateExceptionRequest(
            String question,
            String requestedBy
    ) {}

    public record AgentInvestigationView(
            Long id,
            Long exceptionCaseId,
            String caseCode,
            boolean blockedByGuardrail,
            String rootCauseSummary,
            String recommendedAction,
            boolean requiresCheckerApproval,
            BigDecimal faithfulnessScore,
            List<String> citedPolicies,
            List<Map<String, Object>> agentTrace,
            List<Map<String, Object>> guardrailChecks,
            String llmMode,
            String requestedBy,
            Instant createdAt,
            Double anomalyScore,
            String anomalyTier,
            boolean thinkingUsed
    ) {}

    public record SqlExplainApiRequest(
            @NotBlank String sql
    ) {}

    public record CsvUploadResponse(
            RpaBatch batch,
            int ingestedItems,
            boolean autoExecutedRpa,
            RunRpaResponse rpaRun
    ) {}
}
