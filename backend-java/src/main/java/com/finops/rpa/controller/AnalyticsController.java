package com.finops.rpa.controller;

import com.finops.rpa.client.RpaWorkerClient;
import com.finops.rpa.dto.ApiDtos.CircuitBreakerStatusDto;
import com.finops.rpa.dto.ApiDtos.RoiAnalyticsResponse;
import com.finops.rpa.service.AnalyticsService;
import com.finops.rpa.service.SlaEscalationScheduler;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/analytics")
public class AnalyticsController {

    private final AnalyticsService analyticsService;
    private final RpaWorkerClient workerClient;
    private final SlaEscalationScheduler slaEscalationScheduler;

    public AnalyticsController(
            AnalyticsService analyticsService,
            RpaWorkerClient workerClient,
            SlaEscalationScheduler slaEscalationScheduler
    ) {
        this.analyticsService = analyticsService;
        this.workerClient = workerClient;
        this.slaEscalationScheduler = slaEscalationScheduler;
    }

    @GetMapping("/roi")
    public RoiAnalyticsResponse getRoiAnalytics() {
        return analyticsService.computeRoiMetrics();
    }

    @PostMapping("/circuit-breaker/reset")
    public CircuitBreakerStatusDto resetCircuitBreaker() {
        workerClient.resetCircuitBreaker();
        return workerClient.getCircuitBreakerStatus();
    }

    @PostMapping("/sla-scan")
    public Map<String, Object> triggerSlaScan() {
        int escalated = slaEscalationScheduler.escalateBreachedExceptions();
        return Map.of("escalatedCount", escalated);
    }
}
