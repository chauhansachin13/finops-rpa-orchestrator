package com.finops.rpa.service;

import com.finops.rpa.client.RpaWorkerClient;
import com.finops.rpa.config.AppProperties;
import com.finops.rpa.domain.ExceptionCase;
import com.finops.rpa.domain.RpaBatch;
import com.finops.rpa.domain.RpaBotRun;
import com.finops.rpa.dto.ApiDtos.RoiAnalyticsResponse;
import com.finops.rpa.repository.ExceptionCaseRepository;
import com.finops.rpa.repository.RpaBatchRepository;
import com.finops.rpa.repository.RpaBotRunRepository;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

@Service
public class AnalyticsService {

    private final RpaBatchRepository batchRepository;
    private final RpaBotRunRepository botRunRepository;
    private final ExceptionCaseRepository exceptionRepository;
    private final RpaWorkerClient workerClient;
    private final AppProperties properties;

    public AnalyticsService(
            RpaBatchRepository batchRepository,
            RpaBotRunRepository botRunRepository,
            ExceptionCaseRepository exceptionRepository,
            RpaWorkerClient workerClient,
            AppProperties properties
    ) {
        this.batchRepository = batchRepository;
        this.botRunRepository = botRunRepository;
        this.exceptionRepository = exceptionRepository;
        this.workerClient = workerClient;
        this.properties = properties;
    }

    public RoiAnalyticsResponse computeRoiMetrics() {
        List<RpaBatch> batches = batchRepository.findAll();
        List<ExceptionCase> allExceptions = exceptionRepository.findAll();
        List<RpaBotRun> succeededRuns = botRunRepository.findByState("SUCCEEDED");

        long totalBatches = batches.size();
        long totalItems = batches.stream().mapToLong(RpaBatch::getTotalItems).sum();
        long totalAutoMatched = batches.stream().mapToLong(RpaBatch::getAutoMatchedCount).sum();
        long totalAutoResolved = batches.stream().mapToLong(RpaBatch::getAutoResolvedCount).sum();
        long totalStp = totalAutoMatched + totalAutoResolved;

        long openHitl = allExceptions.stream()
                .filter(e -> "HITL_REQUIRED".equals(e.getResolutionMode()))
                .count();
        long openDlq = allExceptions.stream()
                .filter(e -> "DEAD_LETTER".equals(e.getResolutionMode()))
                .count();
        long slaBreachedOpen = allExceptions.stream()
                .filter(e -> ("HITL_REQUIRED".equals(e.getResolutionMode()) || "DEAD_LETTER".equals(e.getResolutionMode()))
                        && e.isSlaBreached())
                .count();

        double stpRatePct = totalItems > 0 ? round2(((double) totalStp / totalItems) * 100.0) : 0.0;
        double hoursSaved = round2(totalStp * (properties.sla().manualMinutesPerItem() / 60.0));

        long totalOpenOrResolvedCases = allExceptions.size();
        long nonBreachedCases = allExceptions.stream().filter(e -> !e.isSlaBreached()).count();
        double slaCompliancePct = totalOpenOrResolvedCases > 0
                ? round2(((double) nonBreachedCases / totalOpenOrResolvedCases) * 100.0)
                : 100.0;

        double avgDurationMs = succeededRuns.isEmpty()
                ? 0.0
                : round2(succeededRuns.stream().mapToLong(RpaBotRun::getProcessingDurationMs).average().orElse(0.0));

        Map<String, Long> categoryBreakdown = new LinkedHashMap<>();
        for (ExceptionCase ec : allExceptions) {
            categoryBreakdown.merge(ec.getPredictedCategory(), 1L, Long::sum);
        }

        return new RoiAnalyticsResponse(
                totalBatches,
                totalItems,
                totalAutoMatched,
                totalAutoResolved,
                totalStp,
                openHitl,
                openDlq,
                stpRatePct,
                hoursSaved,
                slaCompliancePct,
                slaBreachedOpen,
                avgDurationMs,
                categoryBreakdown,
                workerClient.getCircuitBreakerStatus()
        );
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
