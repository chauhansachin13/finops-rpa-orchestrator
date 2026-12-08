package com.finops.rpa.controller;

import com.finops.rpa.client.RpaWorkerClient;
import com.finops.rpa.dto.ApiDtos.CircuitBreakerStatusDto;
import com.finops.rpa.dto.ApiDtos.RoiAnalyticsResponse;
import com.finops.rpa.dto.ApiDtos.SqlExplainApiRequest;
import com.finops.rpa.service.AccessControlService;
import com.finops.rpa.service.AnalyticsService;
import com.finops.rpa.service.SlaEscalationScheduler;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/analytics")
public class AnalyticsController {

    private final AnalyticsService analyticsService;
    private final RpaWorkerClient workerClient;
    private final SlaEscalationScheduler slaEscalationScheduler;
    private final AccessControlService accessControlService;

    public AnalyticsController(
            AnalyticsService analyticsService,
            RpaWorkerClient workerClient,
            SlaEscalationScheduler slaEscalationScheduler,
            AccessControlService accessControlService
    ) {
        this.analyticsService = analyticsService;
        this.workerClient = workerClient;
        this.slaEscalationScheduler = slaEscalationScheduler;
        this.accessControlService = accessControlService;
    }

    @GetMapping("/roi")
    public RoiAnalyticsResponse getRoiAnalytics() {
        return analyticsService.computeRoiMetrics();
    }

    @GetMapping("/sql-benchmarks")
    public Map<String, Object> getSqlBenchmarks() {
        return workerClient.fetchSqlBenchmarks();
    }

    @PostMapping("/sql-explain")
    public Map<String, Object> explainSql(
            @Valid @RequestBody SqlExplainApiRequest request
    ) {
        return workerClient.explainSql(request.sql());
    }

    @GetMapping("/mlops-drift")
    public Map<String, Object> getMlopsDrift() {
        return workerClient.fetchMlopsDrift();
    }

    @GetMapping("/rag-eval")
    public Map<String, Object> getRagEval() {
        return workerClient.fetchRagEval();
    }

    @PostMapping("/sql-benchmarks/run")
    public Map<String, Object> runSqlBenchmarks(
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireCheckerAuthority(role, "live PostgreSQL SQL benchmark suite");
        return workerClient.runSqlBenchmarks();
    }

    @PostMapping("/mlops-drift/run")
    public Map<String, Object> runMlopsDrift(
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireCheckerAuthority(role, "PyTorch autoencoder & drift gate retrain");
        return workerClient.runMlopsDrift();
    }

    @PostMapping("/rag-eval/run")
    public Map<String, Object> runRagEval(
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireCheckerAuthority(role, "Policy RAG & red-team evaluation");
        return workerClient.runRagEval();
    }

    @PostMapping("/circuit-breaker/reset")
    public CircuitBreakerStatusDto resetCircuitBreaker(
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireCheckerAuthority(role, "circuit breaker reset");
        workerClient.resetCircuitBreaker();
        return workerClient.getCircuitBreakerStatus();
    }

    @PostMapping("/sla-scan")
    public Map<String, Object> triggerSlaScan(
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireWriteAccess(role, "SLA escalation scan");
        int escalated = slaEscalationScheduler.escalateBreachedExceptions();
        return Map.of("escalatedCount", escalated);
    }
}
