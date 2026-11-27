package com.finops.rpa.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.finops.rpa.client.RpaWorkerClient;
import com.finops.rpa.client.RpaWorkerClient.ExecutionOutcome;
import com.finops.rpa.client.RpaWorkerClient.RpaWorkerUnavailableException;
import com.finops.rpa.config.AppProperties;
import com.finops.rpa.domain.ExceptionCase;
import com.finops.rpa.domain.ExternalFeedItem;
import com.finops.rpa.domain.LedgerEntry;
import com.finops.rpa.domain.RpaBatch;
import com.finops.rpa.domain.RpaBotRun;
import com.finops.rpa.dto.ApiDtos.BatchDetailResponse;
import com.finops.rpa.dto.ApiDtos.BatchIngestRequest;
import com.finops.rpa.dto.ApiDtos.BatchIngestResponse;
import com.finops.rpa.dto.ApiDtos.ExceptionCaseView;
import com.finops.rpa.dto.ApiDtos.FeedItemIngestDto;
import com.finops.rpa.dto.ApiDtos.RunRpaResponse;
import com.finops.rpa.dto.ApiDtos.SimulateBatchRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerFeedItem;
import com.finops.rpa.dto.WorkerDtos.WorkerLedgerContext;
import com.finops.rpa.dto.WorkerDtos.WorkerPipelineStep;
import com.finops.rpa.dto.WorkerDtos.WorkerProcessBatchRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerProcessBatchResponse;
import com.finops.rpa.dto.WorkerDtos.WorkerSimulateRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerSimulateResponse;
import com.finops.rpa.repository.ExceptionCaseRepository;
import com.finops.rpa.repository.ExternalFeedItemRepository;
import com.finops.rpa.repository.LedgerEntryRepository;
import com.finops.rpa.repository.RpaBatchRepository;
import com.finops.rpa.repository.RpaBotRunRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BatchOrchestrationService {

    private static final Map<String, BigDecimal> FX_FALLBACK = Map.of(
            "USD", BigDecimal.ONE,
            "EUR", new BigDecimal("1.085000"),
            "GBP", new BigDecimal("1.275000"),
            "JPY", new BigDecimal("0.006700"),
            "CHF", new BigDecimal("1.140000"),
            "CAD", new BigDecimal("0.730000"),
            "AUD", new BigDecimal("0.650000"),
            "SGD", new BigDecimal("0.745000")
    );

    private final RpaBatchRepository batchRepository;
    private final ExternalFeedItemRepository feedItemRepository;
    private final LedgerEntryRepository ledgerRepository;
    private final RpaBotRunRepository botRunRepository;
    private final ExceptionCaseRepository exceptionRepository;
    private final ExceptionTriageService exceptionTriageService;
    private final RpaWorkerClient workerClient;
    private final AuditService auditService;
    private final AppProperties properties;
    private final ObjectMapper objectMapper;

    public BatchOrchestrationService(
            RpaBatchRepository batchRepository,
            ExternalFeedItemRepository feedItemRepository,
            LedgerEntryRepository ledgerRepository,
            RpaBotRunRepository botRunRepository,
            ExceptionCaseRepository exceptionRepository,
            ExceptionTriageService exceptionTriageService,
            RpaWorkerClient workerClient,
            AuditService auditService,
            AppProperties properties,
            ObjectMapper objectMapper
    ) {
        this.batchRepository = batchRepository;
        this.feedItemRepository = feedItemRepository;
        this.ledgerRepository = ledgerRepository;
        this.botRunRepository = botRunRepository;
        this.exceptionRepository = exceptionRepository;
        this.exceptionTriageService = exceptionTriageService;
        this.workerClient = workerClient;
        this.auditService = auditService;
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    public List<RpaBatch> listBatches() {
        return batchRepository.findAllByOrderByCreatedAtDesc();
    }

    public BatchDetailResponse getBatchDetail(Long batchId) {
        RpaBatch batch = batchRepository.findById(batchId)
                .orElseThrow(() -> new IllegalArgumentException("Batch not found: " + batchId));
        List<RpaBotRun> runs = botRunRepository.findByBatchIdOrderByStartedAtDesc(batchId);
        List<ExternalFeedItem> items = feedItemRepository.findByBatchIdOrderByIdAsc(batchId);
        List<ExceptionCaseView> exceptions = exceptionTriageService.listExceptionsForBatch(batchId);
        return new BatchDetailResponse(batch, runs, items, exceptions);
    }

    @Transactional
    public BatchIngestResponse ingestBatch(BatchIngestRequest request, String headerIdempotencyKey) {
        String idemKey = firstNonBlank(headerIdempotencyKey, request.idempotencyKey(), "idem-" + UUID.randomUUID());

        Optional<RpaBatch> existing = batchRepository.findByIdempotencyKey(idemKey);
        if (existing.isPresent()) {
            RpaBatch batch = existing.get();
            List<ExternalFeedItem> existingItems = feedItemRepository.findByBatchIdOrderByIdAsc(batch.getId());
            return new BatchIngestResponse(batch, true, existingItems);
        }

        Instant now = Instant.now();
        int slaMins = request.slaMinutes() != null ? request.slaMinutes() : properties.sla().defaultBatchSlaMinutes();
        String batchCode = firstNonBlank(request.batchCode(), null, "BATCH-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());

        RpaBatch batch = new RpaBatch();
        batch.setBatchCode(batchCode);
        batch.setIdempotencyKey(idemKey);
        batch.setSourceSystem(request.sourceSystem());
        batch.setStatus("INGESTED");
        batch.setTotalItems(request.items().size());
        batch.setSlaDeadline(now.plus(slaMins, ChronoUnit.MINUTES));
        batch.setCreatedBy(firstNonBlank(request.createdBy(), null, "finops-api"));
        batch = batchRepository.save(batch);

        List<ExternalFeedItem> savedItems = new ArrayList<>();
        for (FeedItemIngestDto dto : request.items()) {
            ExternalFeedItem item = new ExternalFeedItem();
            item.setBatchId(batch.getId());
            item.setFeedRef(dto.feedRef());
            item.setExpectedLedgerRef(dto.expectedLedgerRef());
            item.setAccountId(dto.accountId());
            item.setCounterparty(dto.counterparty());
            item.setRail(dto.rail());
            String currency = dto.currency().toUpperCase();
            item.setCurrency(currency);
            item.setAmount(dto.amount().setScale(4, RoundingMode.HALF_UP));

            BigDecimal fxRate = dto.fxRateToUsd() != null
                    ? dto.fxRateToUsd().setScale(6, RoundingMode.HALF_UP)
                    : FX_FALLBACK.getOrDefault(currency, BigDecimal.ONE);
            item.setFxRateToUsd(fxRate);
            item.setUsdEquivalent(item.getAmount().multiply(fxRate).setScale(4, RoundingMode.HALF_UP));
            item.setFeedTimestamp(dto.feedTimestamp() != null ? dto.feedTimestamp() : now);
            item.setDiscrepancyProfile(firstNonBlank(dto.discrepancyProfile(), null, "UNCLASSIFIED"));
            item.setProcessingStatus("PENDING");
            savedItems.add(feedItemRepository.save(item));
        }

        auditService.record(
                "RPA_BATCH",
                batch.getBatchCode(),
                "BATCH_INGESTED",
                batch.getCreatedBy(),
                null,
                "INGESTED",
                Map.of(
                        "batchId", batch.getId(),
                        "idempotencyKey", idemKey,
                        "totalItems", savedItems.size(),
                        "sourceSystem", batch.getSourceSystem()
                )
        );

        return new BatchIngestResponse(batch, false, savedItems);
    }

    @Transactional
    public RunRpaResponse simulateAndRun(SimulateBatchRequest request) {
        List<LedgerEntry> ledgerRows = ledgerRepository.findAllByOrderByValueDateDesc();
        List<WorkerLedgerContext> ledgerContexts = ledgerRows.stream()
                .limit(20)
                .map(l -> new WorkerLedgerContext(
                        l.getLedgerRef(),
                        l.getAccountId(),
                        l.getCounterparty(),
                        l.getRail(),
                        l.getCurrency(),
                        l.getAmount().doubleValue(),
                        l.getUsdEquivalent().doubleValue(),
                        l.getValueDate()
                ))
                .toList();

        String sourceSys = firstNonBlank(request.sourceSystem(), null, "CUSTODY_MT940_GATEWAY");
        WorkerSimulateResponse simulated = workerClient.simulateFeed(
                new WorkerSimulateRequest(request.count(), sourceSys, request.seed(), ledgerContexts)
        ).payload();

        List<FeedItemIngestDto> ingestDtos = simulated.items().stream()
                .map(item -> new FeedItemIngestDto(
                        item.feedRef(),
                        item.expectedLedgerRef(),
                        item.accountId(),
                        item.counterparty(),
                        item.rail(),
                        item.currency(),
                        BigDecimal.valueOf(item.amount()),
                        BigDecimal.valueOf(item.fxRateToUsd()),
                        item.feedTimestamp(),
                        "SIMULATED"
                ))
                .toList();

        BatchIngestResponse ingested = ingestBatch(
                new BatchIngestRequest(
                        simulated.batchCode(),
                        "idem-sim-" + simulated.batchCode(),
                        sourceSys,
                        properties.sla().defaultBatchSlaMinutes(),
                        "ops-workbench",
                        ingestDtos
                ),
                null
        );

        if (request.autoRunRpa()) {
            return runRpaOnBatch(ingested.batch().getId(), "run-sim-" + simulated.batchCode(), false);
        }

        return new RunRpaResponse(
                ingested.batch(),
                null,
                false,
                false,
                List.of(),
                List.of()
        );
    }

    @Transactional
    public RunRpaResponse runRpaOnBatch(Long batchId, String headerIdempotencyKey, boolean forceReplay) {
        RpaBatch batch = batchRepository.findById(batchId)
                .orElseThrow(() -> new IllegalArgumentException("Batch not found: " + batchId));

        String runIdemKey = firstNonBlank(headerIdempotencyKey, null, "run-batch-" + batch.getBatchCode());
        if (!forceReplay) {
            Optional<RpaBotRun> existingRun = botRunRepository.findByRunIdempotencyKey(runIdemKey);
            if (existingRun.isPresent()) {
                return new RunRpaResponse(
                        batch,
                        existingRun.get(),
                        true,
                        "DEAD_LETTER".equals(existingRun.get().getState()),
                        List.of(),
                        exceptionTriageService.listExceptionsForBatch(batchId)
                );
            }
        } else {
            runIdemKey = "replay-" + UUID.randomUUID();
        }

        List<ExternalFeedItem> feedItems = feedItemRepository.findByBatchIdOrderByIdAsc(batchId);
        if (feedItems.isEmpty()) {
            throw new IllegalStateException("Batch " + batch.getBatchCode() + " has no feed items to process");
        }

        Map<String, LedgerEntry> ledgerCache = new HashMap<>();
        ledgerRepository.findAll().forEach(l -> ledgerCache.put(l.getLedgerRef(), l));

        Map<String, Long> refCounts = new HashMap<>();
        for (ExternalFeedItem fi : feedItems) {
            String key = (fi.getExpectedLedgerRef() != null ? fi.getExpectedLedgerRef() : fi.getFeedRef())
                    + "|" + fi.getAmount().setScale(2, RoundingMode.HALF_UP) + "|" + fi.getCurrency();
            refCounts.merge(key, 1L, Long::sum);
        }

        List<WorkerFeedItem> workerItems = new ArrayList<>();
        for (ExternalFeedItem fi : feedItems) {
            LedgerEntry matchedLedger = fi.getExpectedLedgerRef() != null
                    ? ledgerCache.get(fi.getExpectedLedgerRef())
                    : null;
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

            String dupKey = (fi.getExpectedLedgerRef() != null ? fi.getExpectedLedgerRef() : fi.getFeedRef())
                    + "|" + fi.getAmount().setScale(2, RoundingMode.HALF_UP) + "|" + fi.getCurrency();

            workerItems.add(new WorkerFeedItem(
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
                    refCounts.getOrDefault(dupKey, 1L).intValue(),
                    0.04
            ));
        }

        RpaBotRun botRun = new RpaBotRun();
        botRun.setBatchId(batchId);
        botRun.setRunIdempotencyKey(runIdemKey);
        botRun.setWorkerNode("pending-dispatch");
        botRun.setState("RUNNING");
        botRun.setCurrentStep("INGEST_FEED");
        botRun.setSlaDeadline(batch.getSlaDeadline());
        botRun = botRunRepository.save(botRun);

        String prevBatchStatus = batch.getStatus();
        batch.setStatus("PROCESSING");
        batchRepository.save(batch);

        try {
            ExecutionOutcome<WorkerProcessBatchResponse> outcome = workerClient.processBatch(
                    new WorkerProcessBatchRequest(batch.getBatchCode(), runIdemKey, batch.getSourceSystem(), workerItems)
            );
            WorkerProcessBatchResponse workerResp = outcome.payload();
            Instant finishedAt = Instant.now();

            botRun.setWorkerNode(workerResp.workerNode());
            botRun.setState("SUCCEEDED");
            botRun.setCurrentStep("AUTO_SETTLE_OR_ESCALATE");
            botRun.setAttemptCount(outcome.attempts());
            botRun.setRecordsProcessed(workerResp.summary().totalItems());
            botRun.setProcessingDurationMs(workerResp.processingDurationMs());
            botRun.setPipelineTraceJson(serializeJson(workerResp.pipelineSteps()));
            botRun.setFinishedAt(finishedAt);
            botRunRepository.save(botRun);

            Map<String, ExternalFeedItem> itemByRef = new HashMap<>();
            feedItems.forEach(fi -> itemByRef.put(fi.getFeedRef(), fi));

            for (var res : workerResp.results()) {
                ExternalFeedItem fi = itemByRef.get(res.feedRef());
                if (fi == null) {
                    continue;
                }
                fi.setDiscrepancyProfile(res.predictedCategory());
                fi.setUsdEquivalent(BigDecimal.valueOf(res.usdEquivalent()).setScale(4, RoundingMode.HALF_UP));

                if ("AUTO_SETTLED".equals(res.resolutionMode()) || "AUTO_RECONCILED".equals(res.resolutionMode())) {
                    fi.setProcessingStatus("AUTO_SETTLED");
                    if (res.matchedLedgerRef() != null) {
                        LedgerEntry le = ledgerCache.get(res.matchedLedgerRef());
                        if (le != null) {
                            le.setSettlementStatus("SETTLED");
                            ledgerRepository.save(le);
                        }
                    }
                } else if ("DEAD_LETTER".equals(res.resolutionMode())) {
                    fi.setProcessingStatus("DEAD_LETTER");
                } else {
                    fi.setProcessingStatus("EXCEPTION_OPEN");
                    if (res.matchedLedgerRef() != null) {
                        LedgerEntry le = ledgerCache.get(res.matchedLedgerRef());
                        if (le != null) {
                            le.setSettlementStatus("EXCEPTION");
                            ledgerRepository.save(le);
                        }
                    }
                }
                feedItemRepository.save(fi);

                if (!"AUTO_SETTLED".equals(res.resolutionMode())) {
                    ExceptionCase ec = new ExceptionCase();
                    ec.setCaseCode("EXC-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
                    ec.setBatchId(batchId);
                    ec.setExternalFeedItemId(fi.getId());
                    if (res.matchedLedgerRef() != null && ledgerCache.containsKey(res.matchedLedgerRef())) {
                        ec.setLedgerEntryId(ledgerCache.get(res.matchedLedgerRef()).getId());
                    }
                    ec.setSeverity(res.severity());
                    ec.setPredictedCategory(res.predictedCategory());
                    ec.setMlConfidence(BigDecimal.valueOf(res.mlConfidence()).setScale(4, RoundingMode.HALF_UP));
                    ec.setRuleMatched(res.ruleMatched());
                    ec.setAmountDeltaUsd(BigDecimal.valueOf(res.amountDeltaUsd()).setScale(4, RoundingMode.HALF_UP));
                    ec.setBpsVariance(BigDecimal.valueOf(res.bpsVariance()).setScale(4, RoundingMode.HALF_UP));
                    ec.setDateLagHours(BigDecimal.valueOf(res.dateLagHours()).setScale(2, RoundingMode.HALF_UP));
                    ec.setResolutionMode(res.resolutionMode());
                    ec.setSlaDeadline(batch.getSlaDeadline());
                    ec.setResolutionNotes(res.notes());
                    exceptionRepository.save(ec);
                }
            }

            var s = workerResp.summary();
            batch.setAutoMatchedCount(s.autoMatchedCount());
            batch.setAutoResolvedCount(s.autoResolvedCount());
            batch.setHitlRequiredCount(s.hitlRequiredCount());
            batch.setDlqCount(s.dlqCount());
            batch.setStpRatePct(BigDecimal.valueOf(s.stpRatePct()).setScale(2, RoundingMode.HALF_UP));
            batch.setCompletedAt(finishedAt);
            batch.setStatus(s.hitlRequiredCount() == 0 && s.dlqCount() == 0 ? "COMPLETED" : "PARTIAL_EXCEPTION");
            batchRepository.save(batch);

            auditService.record(
                    "RPA_BOT_RUN",
                    batch.getBatchCode(),
                    forceReplay ? "DLQ_BATCH_REPLAYED" : "PIPELINE_COMPLETED",
                    workerResp.workerNode(),
                    prevBatchStatus,
                    batch.getStatus(),
                    Map.of(
                            "attempts", outcome.attempts(),
                            "durationMs", workerResp.processingDurationMs(),
                            "stpRatePct", s.stpRatePct(),
                            "hitlRequired", s.hitlRequiredCount(),
                            "dlqCount", s.dlqCount()
                    )
            );

            return new RunRpaResponse(
                    batch,
                    botRun,
                    false,
                    false,
                    workerResp.pipelineSteps(),
                    exceptionTriageService.listExceptionsForBatch(batchId)
            );

        } catch (RpaWorkerUnavailableException ex) {
            Instant failedAt = Instant.now();
            botRun.setState("DEAD_LETTER");
            botRun.setCurrentStep("CIRCUIT_BREAKER_FALLBACK");
            botRun.setAttemptCount(ex.getAttempts());
            botRun.setErrorMessage(ex.getMessage());
            botRun.setFinishedAt(failedAt);
            botRunRepository.save(botRun);

            for (ExternalFeedItem fi : feedItems) {
                fi.setProcessingStatus("DEAD_LETTER");
                feedItemRepository.save(fi);
            }

            // Route failed worker dispatch into replayable DEAD_LETTER exception case on first item
            ExternalFeedItem firstItem = feedItems.get(0);
            ExceptionCase dlqCase = new ExceptionCase();
            dlqCase.setCaseCode("DLQ-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
            dlqCase.setBatchId(batchId);
            dlqCase.setExternalFeedItemId(firstItem.getId());
            dlqCase.setSeverity("CRITICAL");
            dlqCase.setPredictedCategory("CRITICAL_BREAK");
            dlqCase.setMlConfidence(BigDecimal.ONE.setScale(4, RoundingMode.HALF_UP));
            dlqCase.setRuleMatched("CIRCUIT_BREAKER_DLQ");
            dlqCase.setAmountDeltaUsd(firstItem.getUsdEquivalent());
            dlqCase.setBpsVariance(BigDecimal.ZERO);
            dlqCase.setDateLagHours(BigDecimal.ZERO);
            dlqCase.setResolutionMode("DEAD_LETTER");
            dlqCase.setSlaDeadline(batch.getSlaDeadline());
            dlqCase.setResolutionNotes("Worker dispatch failed (" + ex.getMessage() + "); queued for DLQ replay");
            exceptionRepository.save(dlqCase);

            batch.setStatus("DEAD_LETTER");
            batch.setDlqCount(feedItems.size());
            batch.setStpRatePct(BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP));
            batchRepository.save(batch);

            auditService.record(
                    "CIRCUIT_BREAKER",
                    batch.getBatchCode(),
                    "ROUTED_TO_DEAD_LETTER",
                    "java-orchestrator",
                    prevBatchStatus,
                    "DEAD_LETTER",
                    Map.of(
                            "attempts", ex.getAttempts(),
                            "circuitOpen", ex.isCircuitOpen(),
                            "reason", ex.getMessage()
                    )
            );

            return new RunRpaResponse(
                    batch,
                    botRun,
                    false,
                    true,
                    List.of(new WorkerPipelineStep(
                            "CIRCUIT_BREAKER_DLQ",
                            "FAILED",
                            0,
                            feedItems.size(),
                            0,
                            ex.getMessage()
                    )),
                    exceptionTriageService.listExceptionsForBatch(batchId)
            );
        }
    }

    private String serializeJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            return "[]";
        }
    }

    private static String firstNonBlank(String first, String second, String fallback) {
        if (first != null && !first.isBlank()) {
            return first.trim();
        }
        if (second != null && !second.isBlank()) {
            return second.trim();
        }
        return fallback;
    }
}
