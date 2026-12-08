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
import com.finops.rpa.dto.ApiDtos.CsvUploadResponse;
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
import io.micrometer.core.instrument.MeterRegistry;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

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
    private final Optional<MeterRegistry> meterRegistry;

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
            ObjectMapper objectMapper,
            Optional<MeterRegistry> meterRegistry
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
        this.meterRegistry = meterRegistry;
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
    public CsvUploadResponse ingestCsvBatch(
            MultipartFile file,
            String sourceSystem,
            String idempotencyKey,
            boolean autoRunRpa,
            String actor
    ) {
        if (file == null || file.isEmpty()) {
            throw new IllegalStateException("Uploaded CSV file is empty");
        }
        List<FeedItemIngestDto> items = new ArrayList<>();
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(file.getInputStream(), StandardCharsets.UTF_8))) {
            String headerLine = reader.readLine();
            if (headerLine == null || headerLine.isBlank()) {
                throw new IllegalStateException("CSV file is missing a header row");
            }
            if (headerLine.startsWith("\uFEFF")) {
                headerLine = headerLine.substring(1);
            }
            List<String> headers = parseCsvLine(headerLine);
            Map<String, Integer> colIdx = new HashMap<>();
            for (int i = 0; i < headers.size(); i++) {
                colIdx.put(headers.get(i).trim().toLowerCase(), i);
            }

            String line;
            int rowNum = 1;
            while ((line = reader.readLine()) != null) {
                if (line.isBlank()) {
                    continue;
                }
                rowNum++;
                List<String> cols = parseCsvLine(line);
                String feedRef = sanitizeCsvText(csvCol(cols, colIdx, "feed_ref", "feedref"));
                if (feedRef == null || feedRef.isBlank()) {
                    feedRef = "CSV-ROW-" + rowNum + "-" + UUID.randomUUID().toString().substring(0, 4).toUpperCase();
                }
                String expectedLedgerRef = sanitizeCsvText(csvCol(cols, colIdx, "expected_ledger_ref", "expectedledgerref"));
                String accountId = sanitizeCsvText(firstNonBlank(csvCol(cols, colIdx, "account_id", "accountid"), null, "CUST-CSV-01"));
                String counterparty = sanitizeCsvText(firstNonBlank(csvCol(cols, colIdx, "counterparty", "cp"), null, "State Street Bank & Trust"));
                String rail = sanitizeCsvText(firstNonBlank(csvCol(cols, colIdx, "rail", "payment_rail"), null, "SWIFT_MT940"));
                String currency = firstNonBlank(csvCol(cols, colIdx, "currency", "ccy"), null, "USD").toUpperCase();
                if (currency.length() != 3) {
                    throw new IllegalStateException("Invalid 3-letter currency on CSV row " + rowNum + ": " + currency);
                }
                String amountRaw = csvCol(cols, colIdx, "amount", "amt");
                if (amountRaw == null || amountRaw.isBlank()) {
                    throw new IllegalStateException("Missing amount on CSV row " + rowNum);
                }
                BigDecimal amount = new BigDecimal(amountRaw.trim());
                if (amount.compareTo(new BigDecimal("0.01")) < 0) {
                    throw new IllegalStateException("Amount must be positive on CSV row " + rowNum);
                }
                String fxRaw = csvCol(cols, colIdx, "fx_rate_to_usd", "fxrate");
                BigDecimal fxRate = (fxRaw != null && !fxRaw.isBlank()) ? new BigDecimal(fxRaw.trim()) : null;
                String tsRaw = csvCol(cols, colIdx, "feed_timestamp", "feedtimestamp");
                Instant ts = (tsRaw != null && !tsRaw.isBlank()) ? Instant.parse(tsRaw.trim()) : Instant.now();
                String profile = firstNonBlank(csvCol(cols, colIdx, "discrepancy_profile", "profile"), null, "CSV_UPLOAD");

                items.add(new FeedItemIngestDto(
                        feedRef,
                        (expectedLedgerRef != null && !expectedLedgerRef.isBlank()) ? expectedLedgerRef : null,
                        accountId,
                        counterparty,
                        rail,
                        currency,
                        amount,
                        fxRate,
                        ts,
                        profile
                ));
            }
        } catch (IllegalStateException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to parse statement CSV: " + ex.getMessage());
        }

        if (items.isEmpty()) {
            throw new IllegalStateException("CSV file contains zero data rows");
        }

        String srcSys = firstNonBlank(sourceSystem, null, "CUSTODY_CSV_UPLOAD");
        String batchCode = "CSV-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        BatchIngestResponse ingest = ingestBatch(
                new BatchIngestRequest(
                        batchCode,
                        idempotencyKey,
                        srcSys,
                        properties.sla().defaultBatchSlaMinutes(),
                        firstNonBlank(actor, null, "csv-upload"),
                        items
                ),
                idempotencyKey
        );

        RunRpaResponse runResp = autoRunRpa
                ? runRpaOnBatch(ingest.batch().getId(), "run-csv-" + ingest.batch().getBatchCode(), false)
                : null;
        return new CsvUploadResponse(ingest.batch(), ingest.feedItems().size(), autoRunRpa, runResp);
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

        Set<String> expectedRefs = new HashSet<>();
        for (ExternalFeedItem fi : feedItems) {
            if (fi.getExpectedLedgerRef() != null && !fi.getExpectedLedgerRef().isBlank()) {
                expectedRefs.add(fi.getExpectedLedgerRef());
            }
        }
        Map<String, LedgerEntry> ledgerCache = new HashMap<>();
        if (!expectedRefs.isEmpty()) {
            ledgerRepository.findByLedgerRefIn(expectedRefs).forEach(l -> ledgerCache.put(l.getLedgerRef(), l));
        }

        Map<String, Double> cpBreakRateMap = new HashMap<>();
        for (Object[] row : feedItemRepository.summarizeCounterpartyBreakRates()) {
            String cp = (String) row[0];
            long totalCount = ((Number) row[1]).longValue();
            long breakCount = row[2] != null ? ((Number) row[2]).longValue() : 0L;
            if (cp != null && totalCount > 0) {
                cpBreakRateMap.put(cp, Math.round(((double) breakCount / totalCount) * 10000.0) / 10000.0);
            }
        }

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
                    cpBreakRateMap.getOrDefault(fi.getCounterparty(), 0.04)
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

            if (forceReplay) {
                List<ExceptionCase> priorCases = exceptionRepository.findByBatchIdOrderBySlaDeadlineAsc(batchId);
                for (ExceptionCase prior : priorCases) {
                    if ("HITL_REQUIRED".equals(prior.getResolutionMode())
                            || "DEAD_LETTER".equals(prior.getResolutionMode())) {
                        prior.setResolutionMode("SUPERSEDED_BY_REPLAY");
                        prior.setResolvedBy("dlq-batch-replay");
                        prior.setResolvedAt(finishedAt);
                        prior.setResolutionNotes("Superseded by replay run " + runIdemKey);
                        exceptionRepository.save(prior);
                    }
                }
            }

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
            batch.setStatus(s.hitlRequiredCount() == 0 && s.dlqCount() == 0
                    ? "COMPLETED"
                    : (s.hitlRequiredCount() == 0 ? "DEAD_LETTER" : "PARTIAL_EXCEPTION"));
            batchRepository.save(batch);
            meterRegistry.ifPresent(r -> r.counter("finops.rpa.batches.executed", "status", batch.getStatus()).increment());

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
            meterRegistry.ifPresent(r -> r.counter("finops.rpa.batches.executed", "status", batch.getStatus()).increment());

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

    private static String csvCol(List<String> cols, Map<String, Integer> colIdx, String primary, String alias) {
        Integer idx = colIdx.getOrDefault(primary, colIdx.get(alias));
        if (idx == null || idx < 0 || idx >= cols.size()) {
            return null;
        }
        return cols.get(idx).trim();
    }

    private static List<String> parseCsvLine(String line) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean inQuotes = false;
        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);
            if (ch == '"') {
                inQuotes = !inQuotes;
            } else if (ch == ',' && !inQuotes) {
                out.add(cur.toString());
                cur.setLength(0);
            } else {
                cur.append(ch);
            }
        }
        out.add(cur.toString());
        return out;
    }

    private static String sanitizeCsvText(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (!trimmed.isEmpty()) {
            char first = trimmed.charAt(0);
            if (first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' || first == '\r') {
                return "'" + trimmed;
            }
        }
        return trimmed;
    }
}
