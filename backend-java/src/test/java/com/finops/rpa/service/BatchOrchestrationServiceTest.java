package com.finops.rpa.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.when;

import com.finops.rpa.client.RpaWorkerClient;
import com.finops.rpa.client.RpaWorkerClient.ExecutionOutcome;
import com.finops.rpa.client.RpaWorkerClient.RpaWorkerUnavailableException;
import com.finops.rpa.domain.LedgerEntry;
import com.finops.rpa.dto.ApiDtos.BatchIngestRequest;
import com.finops.rpa.dto.ApiDtos.FeedItemIngestDto;
import com.finops.rpa.dto.WorkerDtos.WorkerBatchSummary;
import com.finops.rpa.dto.WorkerDtos.WorkerItemResult;
import com.finops.rpa.dto.WorkerDtos.WorkerPipelineStep;
import com.finops.rpa.dto.WorkerDtos.WorkerProcessBatchResponse;
import com.finops.rpa.repository.ExceptionCaseRepository;
import com.finops.rpa.repository.LedgerEntryRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class BatchOrchestrationServiceTest {

    @Autowired
    private BatchOrchestrationService batchService;

    @Autowired
    private LedgerEntryRepository ledgerRepository;

    @Autowired
    private ExceptionCaseRepository exceptionRepository;

    @MockitoBean
    private RpaWorkerClient workerClient;

    @Test
    void enforcesIdempotencyAndRoutesFailuresToDeadLetterQueue() {
        LedgerEntry ledger = new LedgerEntry();
        ledger.setLedgerRef("LDG-UNIT-001");
        ledger.setAccountId("CUST-01");
        ledger.setCounterparty("State Street Bank & Trust");
        ledger.setRail("SWIFT_MT940");
        ledger.setInstrumentOrInvoice("ISIN-001");
        ledger.setCurrency("USD");
        ledger.setAmount(new BigDecimal("50000.0000"));
        ledger.setUsdEquivalent(new BigDecimal("50000.0000"));
        ledger.setValueDate(Instant.now().minusSeconds(3600));
        ledger.setSettlementStatus("OPEN");
        ledgerRepository.save(ledger);

        BatchIngestRequest ingestReq = new BatchIngestRequest(
                "BATCH-UNIT-001",
                "idem-unit-batch-1",
                "CUSTODY_GATEWAY",
                120,
                "unit-test",
                List.of(new FeedItemIngestDto(
                        "FEED-UNIT-001",
                        "LDG-UNIT-001",
                        "CUST-01",
                        "State Street Bank & Trust",
                        "SWIFT_MT940",
                        "USD",
                        new BigDecimal("50000.00"),
                        BigDecimal.ONE,
                        Instant.now(),
                        "EXACT_MATCH"
                ))
        );

        var first = batchService.ingestBatch(ingestReq, null);
        var replay = batchService.ingestBatch(ingestReq, null);
        assertThat(first.idempotentReplay()).isFalse();
        assertThat(replay.idempotentReplay()).isTrue();
        assertThat(replay.batch().getId()).isEqualTo(first.batch().getId());

        // Simulate Python RPA Worker outage -> routes to DEAD_LETTER
        when(workerClient.processBatch(any())).thenThrow(
                new RpaWorkerUnavailableException("Worker offline", 2, true, null)
        );
        var dlqRun = batchService.runRpaOnBatch(first.batch().getId(), "run-idem-1", false);
        assertThat(dlqRun.deadLettered()).isTrue();
        assertThat(dlqRun.batch().getStatus()).isEqualTo("DEAD_LETTER");
        assertThat(dlqRun.botRun().getState()).isEqualTo("DEAD_LETTER");

        // Replay once worker recovers
        WorkerProcessBatchResponse okResp = new WorkerProcessBatchResponse(
                first.batch().getBatchCode(),
                "rpa-worker-test",
                List.of(new WorkerPipelineStep("AUTO_SETTLE_OR_ESCALATE", "COMPLETED", 12, 1, 1, "OK")),
                18L,
                List.of(new WorkerItemResult(
                        "FEED-UNIT-001", "LDG-UNIT-001", "LDG-UNIT-001", "EXACT_MATCH",
                        "EXACT_MATCH", 0.998, Map.of("EXACT_MATCH", 0.998), "RULE_EXACT_3WAY_MATCH",
                        "LOW", "AUTO_SETTLED", 50000.0, 0.0, 0.0, 1.0, "Matched"
                )),
                new WorkerBatchSummary(1, 1, 0, 0, 0, 100.0, 0.11)
        );
        doReturn(new ExecutionOutcome<>(okResp, 1)).when(workerClient).processBatch(any());

        var recoveredRun = batchService.runRpaOnBatch(first.batch().getId(), null, true);
        assertThat(recoveredRun.deadLettered()).isFalse();
        assertThat(recoveredRun.batch().getStatus()).isEqualTo("COMPLETED");
        assertThat(recoveredRun.batch().getStpRatePct()).isEqualByComparingTo("100.00");
        assertThat(exceptionRepository.findByBatchIdOrderBySlaDeadlineAsc(first.batch().getId())).isNotEmpty();
    }
}
