package com.finops.rpa.controller;

import com.finops.rpa.domain.RpaBatch;
import com.finops.rpa.dto.ApiDtos.BatchDetailResponse;
import com.finops.rpa.dto.ApiDtos.BatchIngestRequest;
import com.finops.rpa.dto.ApiDtos.BatchIngestResponse;
import com.finops.rpa.dto.ApiDtos.CsvUploadResponse;
import com.finops.rpa.dto.ApiDtos.RunRpaResponse;
import com.finops.rpa.dto.ApiDtos.SimulateBatchRequest;
import com.finops.rpa.service.AccessControlService;
import com.finops.rpa.service.BatchOrchestrationService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/batches")
public class BatchController {

    private final BatchOrchestrationService batchService;
    private final AccessControlService accessControlService;

    public BatchController(
            BatchOrchestrationService batchService,
            AccessControlService accessControlService
    ) {
        this.batchService = batchService;
        this.accessControlService = accessControlService;
    }

    @GetMapping
    public List<RpaBatch> listBatches() {
        return batchService.listBatches();
    }

    @GetMapping("/{id}")
    public BatchDetailResponse getBatchDetail(@PathVariable Long id) {
        return batchService.getBatchDetail(id);
    }

    @PostMapping
    public ResponseEntity<BatchIngestResponse> ingestBatch(
            @Valid @RequestBody BatchIngestRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireWriteAccess(role, "batch ingestion");
        BatchIngestResponse response = batchService.ingestBatch(request, idempotencyKey);
        HttpStatus status = response.idempotentReplay() ? HttpStatus.OK : HttpStatus.CREATED;
        return ResponseEntity.status(status).body(response);
    }

    @PostMapping(value = "/upload-csv", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<CsvUploadResponse> uploadCsvBatch(
            @RequestParam("file") MultipartFile file,
            @RequestParam(defaultValue = "CUSTODY_CSV_UPLOAD") String sourceSystem,
            @RequestParam(defaultValue = "true") boolean autoRunRpa,
            @RequestParam(defaultValue = "csv-workbench") String actor,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireWriteAccess(role, "CSV batch upload");
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(batchService.ingestCsvBatch(file, sourceSystem, idempotencyKey, autoRunRpa, actor));
    }

    @PostMapping("/simulate")
    public ResponseEntity<RunRpaResponse> simulateBatch(
            @Valid @RequestBody SimulateBatchRequest request,
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireWriteAccess(role, "simulated feed ingestion");
        return ResponseEntity.status(HttpStatus.CREATED).body(batchService.simulateAndRun(request));
    }

    @PostMapping("/{id}/run-rpa")
    public RunRpaResponse runRpa(
            @PathVariable Long id,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireWriteAccess(role, "RPA bot execution");
        return batchService.runRpaOnBatch(id, idempotencyKey, false);
    }

    @PostMapping("/{id}/replay-dlq")
    public RunRpaResponse replayDeadLetterBatch(
            @PathVariable Long id,
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireCheckerAuthority(role, "batch DLQ replay");
        return batchService.runRpaOnBatch(id, null, true);
    }
}
