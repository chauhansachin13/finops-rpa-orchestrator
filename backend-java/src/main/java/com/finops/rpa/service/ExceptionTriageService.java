package com.finops.rpa.service;

import com.finops.rpa.client.RpaWorkerClient;
import com.finops.rpa.domain.ExceptionCase;
import com.finops.rpa.domain.ExternalFeedItem;
import com.finops.rpa.domain.LedgerEntry;
import com.finops.rpa.domain.RpaBatch;
import com.finops.rpa.dto.ApiDtos.ExceptionCaseView;
import com.finops.rpa.dto.ApiDtos.ResolveExceptionRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerClassifyRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerClassifyResponse;
import com.finops.rpa.dto.WorkerDtos.WorkerFeedItem;
import com.finops.rpa.dto.WorkerDtos.WorkerLedgerContext;
import com.finops.rpa.repository.ExceptionCaseRepository;
import com.finops.rpa.repository.ExternalFeedItemRepository;
import com.finops.rpa.repository.LedgerEntryRepository;
import com.finops.rpa.repository.RpaBatchRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ExceptionTriageService {

    private final ExceptionCaseRepository exceptionRepository;
    private final ExternalFeedItemRepository feedItemRepository;
    private final LedgerEntryRepository ledgerRepository;
    private final RpaBatchRepository batchRepository;
    private final RpaWorkerClient workerClient;
    private final AuditService auditService;

    public ExceptionTriageService(
            ExceptionCaseRepository exceptionRepository,
            ExternalFeedItemRepository feedItemRepository,
            LedgerEntryRepository ledgerRepository,
            RpaBatchRepository batchRepository,
            RpaWorkerClient workerClient,
            AuditService auditService
    ) {
        this.exceptionRepository = exceptionRepository;
        this.feedItemRepository = feedItemRepository;
        this.ledgerRepository = ledgerRepository;
        this.batchRepository = batchRepository;
        this.workerClient = workerClient;
        this.auditService = auditService;
    }

    public List<ExceptionCaseView> listExceptions(String resolutionMode, String category, String severity) {
        return exceptionRepository.findAllByOrderBySlaDeadlineAsc().stream()
                .filter(e -> resolutionMode == null || resolutionMode.isBlank()
                        || e.getResolutionMode().equalsIgnoreCase(resolutionMode))
                .filter(e -> category == null || category.isBlank()
                        || e.getPredictedCategory().equalsIgnoreCase(category))
                .filter(e -> severity == null || severity.isBlank()
                        || e.getSeverity().equalsIgnoreCase(severity))
                .map(this::toView)
                .toList();
    }

    public List<ExceptionCaseView> listExceptionsForBatch(Long batchId) {
        return exceptionRepository.findByBatchIdOrderBySlaDeadlineAsc(batchId).stream()
                .map(this::toView)
                .toList();
    }

    @Transactional
    public ExceptionCaseView resolveException(Long exceptionId, ResolveExceptionRequest request) {
        ExceptionCase ec = exceptionRepository.findById(exceptionId)
                .orElseThrow(() -> new IllegalArgumentException("ExceptionCase not found: " + exceptionId));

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
                                0.04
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
        batch.setStatus(openHitl == 0 && dlq == 0 ? "COMPLETED" : (dlq > 0 ? "PARTIAL_EXCEPTION" : "PARTIAL_EXCEPTION"));
        batchRepository.save(batch);
    }

    public ExceptionCaseView toView(ExceptionCase ec) {
        RpaBatch batch = batchRepository.findById(ec.getBatchId()).orElse(null);
        ExternalFeedItem feedItem = feedItemRepository.findById(ec.getExternalFeedItemId()).orElse(null);
        LedgerEntry ledger = ec.getLedgerEntryId() != null
                ? ledgerRepository.findById(ec.getLedgerEntryId()).orElse(null)
                : null;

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
}
