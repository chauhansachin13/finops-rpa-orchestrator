package com.finops.rpa.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.finops.rpa.client.RpaWorkerClient;
import com.finops.rpa.client.RpaWorkerClient.ExecutionOutcome;
import com.finops.rpa.domain.ExceptionCase;
import com.finops.rpa.domain.ExternalFeedItem;
import com.finops.rpa.domain.RpaBatch;
import com.finops.rpa.dto.WorkerDtos.WorkerBatchSummary;
import com.finops.rpa.dto.WorkerDtos.WorkerInvestigateResponse;
import com.finops.rpa.dto.WorkerDtos.WorkerItemResult;
import com.finops.rpa.dto.WorkerDtos.WorkerPipelineStep;
import com.finops.rpa.dto.WorkerDtos.WorkerProcessBatchResponse;
import com.finops.rpa.repository.ExceptionCaseRepository;
import com.finops.rpa.repository.ExternalFeedItemRepository;
import com.finops.rpa.repository.RpaBatchRepository;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class MakerCheckerAndAgentTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private RpaBatchRepository batchRepository;

    @Autowired
    private ExternalFeedItemRepository feedItemRepository;

    @Autowired
    private ExceptionCaseRepository exceptionRepository;

    @MockitoBean
    private RpaWorkerClient workerClient;

    private ExceptionCase seedException(BigDecimal deltaUsd, String category, String mode) {
        RpaBatch batch = new RpaBatch();
        batch.setBatchCode("BATCH-RBAC-" + System.nanoTime());
        batch.setIdempotencyKey("idem-rbac-" + System.nanoTime());
        batch.setSourceSystem("SWIFT_MT940");
        batch.setStatus("PARTIAL_EXCEPTION");
        batch.setTotalItems(1);
        batch.setHitlRequiredCount("HITL_REQUIRED".equals(mode) ? 1 : 0);
        batch.setDlqCount("DEAD_LETTER".equals(mode) ? 1 : 0);
        batch.setSlaDeadline(Instant.now().plusSeconds(3600));
        batch = batchRepository.save(batch);

        ExternalFeedItem fi = new ExternalFeedItem();
        fi.setBatchId(batch.getId());
        fi.setFeedRef("FEED-RBAC-" + System.nanoTime());
        fi.setAccountId("CUST-01");
        fi.setCounterparty("JPMorgan Chase Custody");
        fi.setRail("SWIFT_MT940");
        fi.setCurrency("USD");
        fi.setAmount(new BigDecimal("100000.0000"));
        fi.setUsdEquivalent(new BigDecimal("100000.0000"));
        fi.setFeedTimestamp(Instant.now());
        fi.setDiscrepancyProfile(category);
        fi.setProcessingStatus("EXCEPTION_OPEN");
        fi = feedItemRepository.save(fi);

        ExceptionCase ec = new ExceptionCase();
        ec.setCaseCode("EXC-RBAC-" + System.nanoTime());
        ec.setBatchId(batch.getId());
        ec.setExternalFeedItemId(fi.getId());
        ec.setSeverity("HIGH");
        ec.setPredictedCategory(category);
        ec.setMlConfidence(new BigDecimal("0.9750"));
        ec.setAmountDeltaUsd(deltaUsd);
        ec.setBpsVariance(new BigDecimal("5.0000"));
        ec.setDateLagHours(new BigDecimal("1.00"));
        ec.setResolutionMode(mode);
        ec.setSlaDeadline(Instant.now().plusSeconds(3600));
        return exceptionRepository.save(ec);
    }

    @Test
    void enforcesMakerCheckerAndAuditorReadOnlyAcrossEndpoints() throws Exception {
        ExceptionCase highValueCase = seedException(new BigDecimal("12500.0000"), "FEE_VARIANCE", "HITL_REQUIRED");
        ExceptionCase lowValueCase = seedException(new BigDecimal("42.5000"), "FX_ROUNDING", "HITL_REQUIRED");

        // AUDITOR cannot resolve exceptions, reset circuit breaker, or ingest CSV
        mockMvc.perform(post("/api/v1/exceptions/" + lowValueCase.getId() + "/resolve")
                        .header("X-FinOps-Role", "AUDITOR")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"APPROVE_POST","resolvedBy":"audit-user","resolutionNotes":"read only test"}
                                """))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value("FORBIDDEN_MAKER_CHECKER"));

        mockMvc.perform(post("/api/v1/analytics/circuit-breaker/reset")
                        .header("X-FinOps-Role", "AUDITOR"))
                .andExpect(status().isForbidden());

        // OPS_ANALYST is blocked from high-value > $5,000 breaks
        mockMvc.perform(post("/api/v1/exceptions/" + highValueCase.getId() + "/resolve")
                        .header("X-FinOps-Role", "OPS_ANALYST")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"APPROVE_POST","resolvedBy":"analyst-1","resolutionNotes":"attempt override"}
                                """))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value("FORBIDDEN_MAKER_CHECKER"));

        // OPS_ANALYST CAN approve low-value FX_ROUNDING (<= $5,000)
        mockMvc.perform(post("/api/v1/exceptions/" + lowValueCase.getId() + "/resolve")
                        .header("X-FinOps-Role", "OPS_ANALYST")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"APPROVE_POST","resolvedBy":"analyst-1","resolutionNotes":"Within threshold"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resolutionMode").value("APPROVED_BY_OPS"));

        // OPS_CHECKER approves high-value > $5,000 break
        mockMvc.perform(post("/api/v1/exceptions/" + highValueCase.getId() + "/resolve")
                        .header("X-FinOps-Role", "OPS_CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"APPROVE_POST","resolvedBy":"checker-1","resolutionNotes":"Checker sign-off"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resolutionMode").value("APPROVED_BY_OPS"));
    }

    @Test
    void supportsCsvUploadAndLangGraphInvestigationPersistence() throws Exception {
        String csv = """
                feed_ref,expected_ledger_ref,account_id,counterparty,rail,currency,amount,fx_rate_to_usd
                FEED-CSV-1,LDG-CSV-1,CUST-CSV-1,Euroclear Bank SA/NV,SWIFT_MT940,EUR,10000.00,1.085000
                """;
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "statement.csv",
                "text/csv",
                csv.getBytes(StandardCharsets.UTF_8)
        );

        WorkerProcessBatchResponse workerResp = new WorkerProcessBatchResponse(
                "CSV-TEST",
                "rpa-worker-mock",
                List.of(new WorkerPipelineStep("INGEST_FEED", "COMPLETED", 3, 1, 1, "DQ passed")),
                14L,
                List.of(new WorkerItemResult(
                        "FEED-CSV-1", "LDG-CSV-1", "LDG-CSV-1", "FEE_VARIANCE",
                        "FEE_VARIANCE", 0.94, Map.of("FEE_VARIANCE", 0.94),
                        "RULE_CORRESPONDENT_FEE_DRIFT", "MEDIUM", "HITL_REQUIRED",
                        10850.0, 45.0, 4.15, 1.5, "Correspondent wire uplift"
                )),
                new WorkerBatchSummary(1, 0, 0, 1, 0, 0.0, 0.0)
        );
        when(workerClient.processBatch(any())).thenReturn(new ExecutionOutcome<>(workerResp, 1));

        mockMvc.perform(multipart("/api/v1/batches/upload-csv")
                        .file(file)
                        .param("sourceSystem", "CSV_TEST_PORTAL")
                        .param("autoRunRpa", "true")
                        .header("X-FinOps-Role", "OPS_ANALYST"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.ingestedItems").value(1))
                .andExpect(jsonPath("$.autoExecutedRpa").value(true))
                .andExpect(jsonPath("$.rpaRun.exceptions", hasSize(1)));

        List<ExceptionCase> createdCases = exceptionRepository.findAllByOrderBySlaDeadlineAsc();
        assertThat(createdCases).isNotEmpty();
        long caseId = createdCases.get(0).getId();

        WorkerInvestigateResponse invResp = new WorkerInvestigateResponse(
                createdCases.get(0).getCaseCode(),
                false,
                "POL-FEE-03 confirms $45.00 correspondent wire deduction within threshold.",
                "WRITE_OFF_FEE",
                false,
                0.96,
                List.of("POL-FEE-03_correspondent_wire_fees.md"),
                List.of(Map.of("policy", "POL-FEE-03", "excerpt", "Wire uplift up to $75...")),
                List.of(Map.of("agent", "SynthesisVerifierAgent", "status", "COMPLETED", "summary", "Verified")),
                List.of(Map.of("check", "FAITHFULNESS_GROUNDED", "passed", true, "detail", "score=0.96")),
                "offline-deterministic"
        );
        when(workerClient.investigateException(any())).thenReturn(new ExecutionOutcome<>(invResp, 1));

        mockMvc.perform(post("/api/v1/exceptions/" + caseId + "/investigate")
                        .header("X-FinOps-Role", "OPS_ANALYST")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"question":"Why did Euroclear wire fee differ?","requestedBy":"analyst-1"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.recommendedAction").value("WRITE_OFF_FEE"))
                .andExpect(jsonPath("$.faithfulnessScore").value(0.96))
                .andExpect(jsonPath("$.citedPolicies[0]").value("POL-FEE-03_correspondent_wire_fees.md"));

        mockMvc.perform(get("/api/v1/exceptions/" + caseId + "/investigations"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].recommendedAction").value("WRITE_OFF_FEE"));

        mockMvc.perform(get("/api/v1/exceptions/" + caseId)
                        .header("X-Correlation-ID", "corr-test-001"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(caseId));
    }

    @Test
    void sanitizesCsvFormulaInjectionStripsUtf8BomAndEnforcesLiveRunRbac() throws Exception {
        String bomCsv = "\uFEFFfeed_ref,expected_ledger_ref,account_id,counterparty,rail,currency,amount\n"
                + "=CMD('calc'),LDG-2026-0001,+ACC-1,=EVIL_CP,SWIFT_MT940,USD,500.00\n";
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "bom_formula.csv",
                "text/csv",
                bomCsv.getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(multipart("/api/v1/batches/upload-csv")
                        .file(file)
                        .param("autoRunRpa", "false")
                        .header("X-FinOps-Role", "OPS_ANALYST"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.ingestedItems").value(1));

        var uploadedItems = feedItemRepository.findAll();
        assertThat(uploadedItems).anyMatch(f -> "'=CMD('calc')".equals(f.getFeedRef())
                && "'+ACC-1".equals(f.getAccountId())
                && "'=EVIL_CP".equals(f.getCounterparty()));

        // Only OPS_CHECKER can trigger heavy live MLOps retrain / SQL benchmark runs
        mockMvc.perform(post("/api/v1/analytics/mlops-drift/run")
                        .header("X-FinOps-Role", "OPS_ANALYST"))
                .andExpect(status().isForbidden());

        when(workerClient.runMlopsDrift()).thenReturn(Map.of("retrained", true));
        mockMvc.perform(post("/api/v1/analytics/mlops-drift/run")
                        .header("X-FinOps-Role", "OPS_CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.retrained").value(true));
    }
}
