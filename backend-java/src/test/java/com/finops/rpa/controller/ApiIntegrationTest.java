package com.finops.rpa.controller;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.finops.rpa.client.RpaWorkerClient;
import com.finops.rpa.client.RpaWorkerClient.ExecutionOutcome;
import com.finops.rpa.dto.ApiDtos.CircuitBreakerStatusDto;
import com.finops.rpa.dto.WorkerDtos.WorkerBatchSummary;
import com.finops.rpa.dto.WorkerDtos.WorkerItemResult;
import com.finops.rpa.dto.WorkerDtos.WorkerPipelineStep;
import com.finops.rpa.dto.WorkerDtos.WorkerProcessBatchResponse;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class ApiIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private RpaWorkerClient workerClient;

    @Test
    void fullApiLifecycleHealthIngestRunRpaAndAnalytics() throws Exception {
        when(workerClient.getCircuitBreakerStatus()).thenReturn(
                new CircuitBreakerStatusDto("CLOSED", 0, 3, null, 0L)
        );

        String ingestBody = """
                {
                  "batchCode": "BATCH-API-INT-1",
                  "sourceSystem": "SWIFT_MT940_API",
                  "items": [
                    {
                      "feedRef": "FEED-API-1",
                      "expectedLedgerRef": "LDG-NONE",
                      "accountId": "CUST-API-01",
                      "counterparty": "Euroclear Bank SA/NV",
                      "rail": "SWIFT_MT940",
                      "currency": "EUR",
                      "amount": 100000.00
                    }
                  ]
                }
                """;

        String createdJson = mockMvc.perform(post("/api/v1/batches")
                        .header("Idempotency-Key", "idem-api-int-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(ingestBody))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.batch.batchCode").value("BATCH-API-INT-1"))
                .andExpect(jsonPath("$.idempotentReplay").value(false))
                .andReturn()
                .getResponse()
                .getContentAsString();

        long batchId = objectMapper.readTree(createdJson).path("batch").path("id").asLong();

        // Duplicate Idempotency-Key returns HTTP 200 with idempotentReplay=true
        mockMvc.perform(post("/api/v1/batches")
                        .header("Idempotency-Key", "idem-api-int-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(ingestBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.idempotentReplay").value(true));

        WorkerProcessBatchResponse workerResp = new WorkerProcessBatchResponse(
                "BATCH-API-INT-1",
                "rpa-worker-mock",
                List.of(new WorkerPipelineStep("INGEST_FEED", "COMPLETED", 2, 1, 1, "OK")),
                15L,
                List.of(new WorkerItemResult(
                        "FEED-API-1", "LDG-NONE", null, "CRITICAL_BREAK",
                        "CRITICAL_BREAK", 0.985, Map.of("CRITICAL_BREAK", 0.985),
                        "RULE_UNMAPPED_HIGH_VALUE_ORPHAN", "CRITICAL", "DEAD_LETTER",
                        108500.0, 108500.0, 10000.0, 48.0, "Orphan item routed to DLQ"
                )),
                new WorkerBatchSummary(1, 0, 0, 0, 1, 0.0, 0.0)
        );
        when(workerClient.processBatch(any())).thenReturn(new ExecutionOutcome<>(workerResp, 1));

        mockMvc.perform(post("/api/v1/batches/" + batchId + "/run-rpa")
                        .header("Idempotency-Key", "run-api-int-1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.batch.dlqCount").value(1));

        mockMvc.perform(get("/api/v1/analytics/roi"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalBatches").value(1))
                .andExpect(jsonPath("$.circuitBreaker.state").value("CLOSED"));

        mockMvc.perform(get("/api/v1/exceptions"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].resolutionMode").value("DEAD_LETTER"));

        mockMvc.perform(get("/api/v1/audit"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].entityType").exists());

        mockMvc.perform(get("/actuator/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }
}
