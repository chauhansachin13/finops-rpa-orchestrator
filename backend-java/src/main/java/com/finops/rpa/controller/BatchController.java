package com.finops.rpa.controller;

import com.finops.rpa.domain.RpaBatch;
import com.finops.rpa.dto.ApiDtos.BatchDetailResponse;
import com.finops.rpa.dto.ApiDtos.BatchIngestRequest;
import com.finops.rpa.dto.ApiDtos.BatchIngestResponse;
import com.finops.rpa.dto.ApiDtos.RunRpaResponse;
import com.finops.rpa.dto.ApiDtos.SimulateBatchRequest;
import com.finops.rpa.service.BatchOrchestrationService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/batches")
public class BatchController {

    private final BatchOrchestrationService batchService;

    public BatchController(BatchOrchestrationService batchService) {
        this.batchService = batchService;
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
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey
    ) {
        BatchIngestResponse response = batchService.ingestBatch(request, idempotencyKey);
        HttpStatus status = response.idempotentReplay() ? HttpStatus.OK : HttpStatus.CREATED;
        return ResponseEntity.status(status).body(response);
    }

    @PostMapping("/simulate")
    public ResponseEntity<RunRpaResponse> simulateBatch(@Valid @RequestBody SimulateBatchRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(batchService.simulateAndRun(request));
    }

    @PostMapping("/{id}/run-rpa")
    public RunRpaResponse runRpa(
            @PathVariable Long id,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey
    ) {
        return batchService.runRpaOnBatch(id, idempotencyKey, false);
    }

    @PostMapping("/{id}/replay-dlq")
    public RunRpaResponse replayDeadLetterBatch(@PathVariable Long id) {
        return batchService.runRpaOnBatch(id, null, true);
    }
}
