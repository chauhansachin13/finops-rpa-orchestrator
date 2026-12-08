package com.finops.rpa.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.finops.rpa.client.RpaWorkerClient;
import com.finops.rpa.domain.AgentInvestigation;
import com.finops.rpa.domain.ExceptionCase;
import com.finops.rpa.domain.ExternalFeedItem;
import com.finops.rpa.domain.LedgerEntry;
import com.finops.rpa.domain.RpaBatch;
import com.finops.rpa.dto.ApiDtos.AgentInvestigationView;
import com.finops.rpa.dto.ApiDtos.ExceptionCaseView;
import com.finops.rpa.dto.ApiDtos.InvestigateExceptionRequest;
import com.finops.rpa.dto.ApiDtos.ResolveExceptionRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerClassifyRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerClassifyResponse;
import com.finops.rpa.dto.WorkerDtos.WorkerFeedItem;
import com.finops.rpa.dto.WorkerDtos.WorkerInvestigateRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerInvestigateResponse;
import com.finops.rpa.dto.WorkerDtos.WorkerLedgerContext;
import com.finops.rpa.repository.AgentInvestigationRepository;
import com.finops.rpa.repository.ExceptionCaseRepository;
import com.finops.rpa.repository.ExternalFeedItemRepository;
import com.finops.rpa.repository.LedgerEntryRepository;
import com.finops.rpa.repository.RpaBatchRepository;
import io.micrometer.core.instrument.MeterRegistry;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ExceptionTriageService {

    private final ExceptionCaseRepository exceptionRepository;
    private final ExternalFeedItemRepository feedItemRepository;
    private final LedgerEntryRepository ledgerRepository;
    private final RpaBatchRepository batchRepository;
    private final AgentInvestigationRepository investigationRepository;
    private final AccessControlService accessControlService;
    private final RpaWorkerClient workerClient;
    private final AuditService auditService;
    private final ObjectMapper objectMapper;
    private final Optional<MeterRegistry> meterRegistry;

    public ExceptionTriageService(
            ExceptionCaseRepository exceptionRepository,
            ExternalFeedItemRepository feedItemRepository,
            LedgerEntryRepository ledgerRepository,
            RpaBatchRepository batchRepository,
            AgentInvestigationRepository investigationRepository,
            AccessControlService accessControlService,
            RpaWorkerClient workerClient,
            AuditService auditService,
            ObjectMapper objectMapper,
            Optional<MeterRegistry> meterRegistry
    ) {
        this.exceptionRepository = exceptionRepository;
        this.feedItemRepository = feedItemRepository;
        this.ledgerRepository = ledgerRepository;
        this.batchRepository = batchRepository;
        this.investigationRepository = investigationRepository;
        this.accessControlService = accessControlService;
        this.workerClient = workerClient;
        this.auditService = auditService;
        this.objectMapper = objectMapper;
        this.meterRegistry = meterRegistry;
    }

    public ExceptionCaseView getException(Long exceptionId) {
        ExceptionCase ec = exceptionRepository.findById(exceptionId)
                .orElseThrow(() -> new IllegalArgumentException("ExceptionCase not found: " + exceptionId));
        return toView(ec);
    }

    public List<ExceptionCaseView> listExceptions(String resolutionMode, String category, String severity) {
        List<ExceptionCase> filtered = exceptionRepository.findAllByOrderBySlaDeadlineAsc().stream()
                .filter(e -> resolutionMode == null || resolutionMode.isBlank()
                        || e.getResolutionMode().equalsIgnoreCase(resolutionMode))
                .filter(e -> category == null || category.isBlank()
                        || e.getPredictedCategory().equalsIgnoreCase(category))
                .filter(e -> severity == null || severity.isBlank()
                        || e.getSeverity().equalsIgnoreCase(severity))
                .toList();
        return toViews(filtered);
    }

    public List<ExceptionCaseView> listExceptionsForBatch(Long batchId) {
        return toViews(exceptionRepository.findByBatchIdOrderBySlaDeadlineAsc(batchId));
    }

    @Transactional
    public ExceptionCaseView resolveException(Long exceptionId, ResolveExceptionRequest request) {
        return resolveException(exceptionId, request, "OPS_CHECKER");
    }

    @Transactional
    public ExceptionCaseView resolveException(Long exceptionId, ResolveExceptionRequest request, String role) {
        ExceptionCase ec = exceptionRepository.findById(exceptionId)
                .orElseThrow(() -> new IllegalArgumentException("ExceptionCase not found: " + exceptionId));

        accessControlService.enforceExceptionResolutionAccess(role, ec.getAmountDeltaUsd(), ec.getPredictedCategory());

        if (request.expectedVersion() != null && !Objects.equals(request.expectedVersion(), ec.getVersion())) {
            throw new ObjectOptimisticLockingFailureException(ExceptionCase.class, exceptionId);
        }

        String prevMode = ec.getResolutionMode();
        String normalizedAction = request.action().trim().toUpperCase();
        String newMode = switch (normalizedAction) {
            case "APPROVE_POST", "AUTO_POST", "WRITE_OFF_FEE", "CONFIRM_TIMING" -> "APPROVED_BY_OPS";
            case "DISMISS_DUPLICATE" -> "APPROVED_BY_OPS";
            case "SEND_TO_DLQ" -> "DEAD_LETTER";
            default -> "APPROVED_BY_OPS";
        };

        ec.setResolutionMode(newMode);
        ec.setResolvedBy(request.resolvedBy());
        ec.setResolvedAt(Instant.now());
        if (request.resolutionNotes() != null && !request.resolutionNotes().isBlank()) {
            ec.setResolutionNotes(request.resolutionNotes());
        }
        ec = exceptionRepository.save(ec);

        ExternalFeedItem feedItem = feedItemRepository.findById(ec.getExternalFeedItemId()).orElse(null);
        if (feedItem != null) {
            feedItem.setProcessingStatus("DEAD_LETTER".equals(newMode) ? "DEAD_LETTER" : "RESOLVED");
            feedItemRepository.save(feedItem);
        }

        if (ec.getLedgerEntryId() != null && !"DEAD_LETTER".equals(newMode)) {
            ledgerRepository.findById(ec.getLedgerEntryId()).ifPresent(le -> {
                le.setSettlementStatus("SETTLED");
                ledgerRepository.save(le);
            });
        }

        recomputeBatchCounters(ec.getBatchId());

        auditService.record(
                "EXCEPTION_CASE",
                ec.getCaseCode(),
                "HITL_" + normalizedAction,
                request.resolvedBy(),
                prevMode,
                newMode,
                Map.of(
                        "exceptionId", ec.getId(),
                        "predictedCategory", ec.getPredictedCategory(),
                        "amountDeltaUsd", ec.getAmountDeltaUsd(),
                        "notes", ec.getResolutionNotes() != null ? ec.getResolutionNotes() : ""
                )
        );

        return toView(ec);
    }

    @Transactional
    public ExceptionCaseView replayDeadLetterException(Long exceptionId, String actor) {
        ExceptionCase ec = exceptionRepository.findById(exceptionId)
                .orElseThrow(() -> new IllegalArgumentException("ExceptionCase not found: " + exceptionId));

        ExternalFeedItem fi = feedItemRepository.findById(ec.getExternalFeedItemId())
                .orElseThrow(() -> new IllegalStateException("FeedItem missing for exception " + exceptionId));

        LedgerEntry matchedLedger = null;
        if (ec.getLedgerEntryId() != null) {
            matchedLedger = ledgerRepository.findById(ec.getLedgerEntryId()).orElse(null);
        } else if (fi.getExpectedLedgerRef() != null) {
            matchedLedger = ledgerRepository.findByLedgerRef(fi.getExpectedLedgerRef()).orElse(null);
        }

        WorkerLedgerContext ledgerCtx = matchedLedger != null
                ? new WorkerLedgerContext(
                matchedLedger.getLedgerRef(),
                matchedLedger.getAccountId(),
                matchedLedger.getCounterparty(),
                matchedLedger.getRail(),
                matchedLedger.getCurrency(),
                matchedLedger.getAmount().doubleValue(),
                matchedLedger.getUsdEquivalent().doubleValue(),
                matchedLedger.getValueDate()
        )
                : null;

        WorkerClassifyResponse classified = workerClient.classifyException(
                new WorkerClassifyRequest(
                        new WorkerFeedItem(
                                fi.getFeedRef(),
                                fi.getExpectedLedgerRef(),
                                fi.getAccountId(),
                                fi.getCounterparty(),
                                fi.getRail(),
                                fi.getCurrency(),
                                fi.getAmount().doubleValue(),
                                fi.getFxRateToUsd().doubleValue(),
                                fi.getFeedTimestamp(),
                                ledgerCtx,
                                1,
                                lookupCounterpartyBreakRate(fi.getCounterparty())
                        )
                )
        ).payload();

        String prevMode = ec.getResolutionMode();
        ec.setPredictedCategory(classified.predictedCategory());
        ec.setMlConfidence(BigDecimal.valueOf(classified.mlConfidence()).setScale(4, RoundingMode.HALF_UP));
        ec.setSeverity(classified.severity());

        String targetMode = ("AUTO_SETTLED".equals(classified.recommendedResolution())
                || "AUTO_RECONCILED".equals(classified.recommendedResolution()))
                ? "REPLAYED_FROM_DLQ"
                : "HITL_REQUIRED";
        ec.setResolutionMode(targetMode);
        ec.setResolutionNotes("Replayed from DLQ via ML Classifier (" + classified.predictedCategory()
                + ", conf=" + classified.mlConfidence() + ")");
        if ("REPLAYED_FROM_DLQ".equals(targetMode)) {
            ec.setResolvedBy(actor != null ? actor : "dlq-replay-bot");
            ec.setResolvedAt(Instant.now());
        }
        ec = exceptionRepository.save(ec);

        fi.setProcessingStatus("REPLAYED_FROM_DLQ".equals(targetMode) ? "RESOLVED" : "EXCEPTION_OPEN");
        feedItemRepository.save(fi);

        recomputeBatchCounters(ec.getBatchId());

        auditService.record(
                "EXCEPTION_CASE",
                ec.getCaseCode(),
                "DLQ_CASE_REPLAYED",
                actor != null ? actor : "dlq-replay-bot",
                prevMode,
                targetMode,
                Map.of(
                        "predictedCategory", classified.predictedCategory(),
                        "mlConfidence", classified.mlConfidence(),
                        "recommendedResolution", classified.recommendedResolution()
                )
        );

        return toView(ec);
    }

    private void recomputeBatchCounters(Long batchId) {
        RpaBatch batch = batchRepository.findById(batchId).orElse(null);
        if (batch == null) {
            return;
        }
        List<ExternalFeedItem> items = feedItemRepository.findByBatchIdOrderByIdAsc(batchId);
        List<ExceptionCase> cases = exceptionRepository.findByBatchIdOrderBySlaDeadlineAsc(batchId);

        int total = items.size();
        long openHitl = cases.stream().filter(c -> "HITL_REQUIRED".equals(c.getResolutionMode())).count();
        long dlq = cases.stream().filter(c -> "DEAD_LETTER".equals(c.getResolutionMode())).count();
        long resolvedOrAuto = items.stream()
                .filter(i -> "AUTO_SETTLED".equals(i.getProcessingStatus()) || "RESOLVED".equals(i.getProcessingStatus()))
                .count();

        batch.setHitlRequiredCount((int) openHitl);
        batch.setDlqCount((int) dlq);
        if (total > 0) {
            double stp = ((double) resolvedOrAuto / total) * 100.0;
            batch.setStpRatePct(BigDecimal.valueOf(stp).setScale(2, RoundingMode.HALF_UP));
        }
        batch.setStatus(openHitl == 0 && dlq == 0
                ? "COMPLETED"
                : (openHitl == 0 ? "DEAD_LETTER" : "PARTIAL_EXCEPTION"));
        batchRepository.save(batch);
    }

    @Transactional
    public AgentInvestigationView investigateWithAgent(
            Long exceptionId,
            InvestigateExceptionRequest request,
            String role
    ) {
        accessControlService.requireWriteAccess(role, "LangGraph AI break investigation");

        ExceptionCase ec = exceptionRepository.findById(exceptionId)
                .orElseThrow(() -> new IllegalArgumentException("ExceptionCase not found: " + exceptionId));
        ExternalFeedItem fi = feedItemRepository.findById(ec.getExternalFeedItemId())
                .orElseThrow(() -> new IllegalStateException("FeedItem missing for exception " + exceptionId));

        LedgerEntry matchedLedger = null;
        if (ec.getLedgerEntryId() != null) {
            matchedLedger = ledgerRepository.findById(ec.getLedgerEntryId()).orElse(null);
        } else if (fi.getExpectedLedgerRef() != null) {
            matchedLedger = ledgerRepository.findByLedgerRef(fi.getExpectedLedgerRef()).orElse(null);
        }

        String actor = (request != null && request.requestedBy() != null && !request.requestedBy().isBlank())
                ? request.requestedBy().trim()
                : "ops-workbench";
        String question = (request != null && request.question() != null) ? request.question().trim() : "";

        WorkerInvestigateResponse resp = workerClient.investigateException(
                new WorkerInvestigateRequest(
                        ec.getCaseCode(),
                        ec.getPredictedCategory(),
                        ec.getMlConfidence().doubleValue(),
                        ec.getAmountDeltaUsd().doubleValue(),
                        ec.getBpsVariance().doubleValue(),
                        ec.getDateLagHours().doubleValue(),
                        fi.getCounterparty(),
                        fi.getRail(),
                        fi.getCurrency(),
                        fi.getAmount().doubleValue(),
                        matchedLedger != null ? matchedLedger.getAmount().doubleValue() : null,
                        lookupCounterpartyBreakRate(fi.getCounterparty()),
                        1,
                        ec.getResolutionMode(),
                        question,
                        actor
                )
        ).payload();

        AgentInvestigation entity = new AgentInvestigation();
        entity.setExceptionCaseId(exceptionId);
        entity.setCaseCode(ec.getCaseCode());
        entity.setRootCauseSummary(resp.rootCauseSummary());
        entity.setRecommendedAction(resp.blockedByGuardrail() ? "BLOCKED_BY_GUARDRAIL" : resp.recommendedAction());
        entity.setRequiresCheckerApproval(resp.requiresCheckerApproval());
        entity.setFaithfulnessScore(BigDecimal.valueOf(resp.faithfulnessScore()).setScale(4, RoundingMode.HALF_UP));
        entity.setCitedPolicies(String.join(",", resp.citedPolicies()));
        entity.setAgentTraceJson(serializeSafely(resp.agentTrace()));
        entity.setGuardrailChecksJson(serializeSafely(resp.guardrailChecks()));
        entity.setLlmMode(resp.llmMode());
        entity.setRequestedBy(actor);
        entity = investigationRepository.save(entity);
        meterRegistry.ifPresent(r -> r.counter(
                "finops.rpa.agent.investigations",
                "blocked", String.valueOf(resp.blockedByGuardrail())
        ).increment());

        auditService.record(
                "AGENT_INVESTIGATION",
                ec.getCaseCode(),
                resp.blockedByGuardrail() ? "AGENT_GUARDRAIL_BLOCKED" : "LANGGRAPH_DIAGNOSIS_COMPLETED",
                actor,
                ec.getResolutionMode(),
                entity.getRecommendedAction(),
                Map.of(
                        "faithfulnessScore", resp.faithfulnessScore(),
                        "citedPolicies", resp.citedPolicies(),
                        "requiresCheckerApproval", resp.requiresCheckerApproval(),
                        "blockedByGuardrail", resp.blockedByGuardrail()
                )
        );

        return toInvestigationView(
                entity,
                resp.blockedByGuardrail(),
                resp.anomalyScore(),
                resp.anomalyTier(),
                Boolean.TRUE.equals(resp.thinkingUsed())
        );
    }

    public List<AgentInvestigationView> listInvestigations(Long exceptionId) {
        return investigationRepository.findByExceptionCaseIdOrderByCreatedAtDesc(exceptionId).stream()
                .map(inv -> toInvestigationView(
                        inv,
                        "BLOCKED_BY_GUARDRAIL".equals(inv.getRecommendedAction()),
                        null,
                        null,
                        inv.getLlmMode() != null && inv.getLlmMode().contains("+thinking")
                ))
                .toList();
    }

    public List<ExceptionCaseView> toViews(List<ExceptionCase> cases) {
        if (cases.isEmpty()) {
            return List.of();
        }
        Set<Long> batchIds = new HashSet<>();
        Set<Long> feedIds = new HashSet<>();
        Set<Long> ledgerIds = new HashSet<>();
        for (ExceptionCase ec : cases) {
            batchIds.add(ec.getBatchId());
            feedIds.add(ec.getExternalFeedItemId());
            if (ec.getLedgerEntryId() != null) {
                ledgerIds.add(ec.getLedgerEntryId());
            }
        }
        Map<Long, RpaBatch> batchMap = new HashMap<>();
        batchRepository.findAllById(batchIds).forEach(b -> batchMap.put(b.getId(), b));
        Map<Long, ExternalFeedItem> feedMap = new HashMap<>();
        feedItemRepository.findAllById(feedIds).forEach(f -> feedMap.put(f.getId(), f));
        Map<Long, LedgerEntry> ledgerMap = new HashMap<>();
        if (!ledgerIds.isEmpty()) {
            ledgerRepository.findAllById(ledgerIds).forEach(l -> ledgerMap.put(l.getId(), l));
        }
        return cases.stream()
                .map(ec -> buildView(
                        ec,
                        batchMap.get(ec.getBatchId()),
                        feedMap.get(ec.getExternalFeedItemId()),
                        ec.getLedgerEntryId() != null ? ledgerMap.get(ec.getLedgerEntryId()) : null
                ))
                .toList();
    }

    public ExceptionCaseView toView(ExceptionCase ec) {
        return toViews(List.of(ec)).get(0);
    }

    private ExceptionCaseView buildView(
            ExceptionCase ec,
            RpaBatch batch,
            ExternalFeedItem feedItem,
            LedgerEntry ledger
    ) {

        long minsToSla = Duration.between(Instant.now(), ec.getSlaDeadline()).toMinutes();
        String riskTier;
        if (ec.isSlaBreached() || minsToSla < 0) {
            riskTier = "BREACHED";
        } else if (minsToSla < 30) {
            riskTier = "CRITICAL_LT_30M";
        } else if (minsToSla < 120) {
            riskTier = "WARNING_LT_2H";
        } else {
            riskTier = "ON_TRACK";
        }

        return new ExceptionCaseView(
                ec.getId(),
                ec.getCaseCode(),
                ec.getBatchId(),
                batch != null ? batch.getBatchCode() : "UNKNOWN",
                ec.getSeverity(),
                ec.getPredictedCategory(),
                ec.getMlConfidence(),
                ec.getRuleMatched(),
                ec.getAmountDeltaUsd(),
                ec.getBpsVariance(),
                ec.getDateLagHours(),
                ec.getResolutionMode(),
                ec.isSlaBreached(),
                ec.getSlaDeadline(),
                minsToSla,
                riskTier,
                ec.getResolutionNotes(),
                ec.getResolvedBy(),
                ec.getResolvedAt(),
                ec.getVersion(),
                ec.getCreatedAt(),
                feedItem,
                ledger
        );
    }

    private double lookupCounterpartyBreakRate(String counterparty) {
        if (counterparty == null || counterparty.isBlank()) {
            return 0.04;
        }
        for (Object[] row : feedItemRepository.summarizeCounterpartyBreakRates()) {
            String cp = (String) row[0];
            if (counterparty.equalsIgnoreCase(cp)) {
                long totalCount = ((Number) row[1]).longValue();
                long breakCount = row[2] != null ? ((Number) row[2]).longValue() : 0L;
                if (totalCount > 0) {
                    return Math.round(((double) breakCount / totalCount) * 10000.0) / 10000.0;
                }
            }
        }
        return 0.04;
    }

    private AgentInvestigationView toInvestigationView(
            AgentInvestigation inv,
            boolean blocked,
            Double anomalyScore,
            String anomalyTier,
            boolean thinkingUsed
    ) {
        List<String> policies = (inv.getCitedPolicies() == null || inv.getCitedPolicies().isBlank())
                ? List.of()
                : Arrays.stream(inv.getCitedPolicies().split(","))
                        .map(String::trim)
                        .filter(s -> !s.isEmpty())
                        .toList();
        return new AgentInvestigationView(
                inv.getId(),
                inv.getExceptionCaseId(),
                inv.getCaseCode(),
                blocked,
                inv.getRootCauseSummary(),
                inv.getRecommendedAction(),
                inv.isRequiresCheckerApproval(),
                inv.getFaithfulnessScore(),
                policies,
                deserializeListMap(inv.getAgentTraceJson()),
                deserializeListMap(inv.getGuardrailChecksJson()),
                inv.getLlmMode(),
                inv.getRequestedBy(),
                inv.getCreatedAt(),
                anomalyScore,
                anomalyTier,
                thinkingUsed
        );
    }

    private String serializeSafely(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception ex) {
            return "[]";
        }
    }

    private List<Map<String, Object>> deserializeListMap(String rawJson) {
        if (rawJson == null || rawJson.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(rawJson, new TypeReference<>() {});
        } catch (Exception ex) {
            return List.of();
        }
    }
}
