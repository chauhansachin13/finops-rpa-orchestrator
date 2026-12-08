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
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class AnalyticsService {

    private final RpaBatchRepository batchRepository;
    private final RpaBotRunRepository botRunRepository;
    private final ExceptionCaseRepository exceptionRepository;
    private final RpaWorkerClient workerClient;
    private final AppProperties properties;
    private final JdbcTemplate jdbcTemplate;

    public AnalyticsService(
            RpaBatchRepository batchRepository,
            RpaBotRunRepository botRunRepository,
            ExceptionCaseRepository exceptionRepository,
            RpaWorkerClient workerClient,
            AppProperties properties,
            JdbcTemplate jdbcTemplate
    ) {
        this.batchRepository = batchRepository;
        this.botRunRepository = botRunRepository;
        this.exceptionRepository = exceptionRepository;
        this.workerClient = workerClient;
        this.properties = properties;
        this.jdbcTemplate = jdbcTemplate;
    }

    public RoiAnalyticsResponse computeRoiMetrics() {
        List<ExceptionCase> allExceptions = exceptionRepository.findAll();

        long totalBatches;
        long totalItems;
        long totalAutoMatched;
        long totalAutoResolved;
        long totalStp;
        double stpRatePct;
        double hoursSaved;
        double avgDurationMs;

        Map<String, Object> pgViewRow = tryReadStpView();
        if (pgViewRow != null) {
            totalBatches = ((Number) pgViewRow.get("total_batches")).longValue();
            totalItems = ((Number) pgViewRow.get("total_feed_items")).longValue();
            totalAutoMatched = ((Number) pgViewRow.get("total_auto_matched")).longValue();
            totalAutoResolved = ((Number) pgViewRow.get("total_auto_resolved")).longValue();
            totalStp = ((Number) pgViewRow.get("total_stp_items")).longValue();
            stpRatePct = ((Number) pgViewRow.get("stp_pct")).doubleValue();
            hoursSaved = ((Number) pgViewRow.get("estimated_hours_saved")).doubleValue();
            avgDurationMs = ((Number) pgViewRow.get("avg_bot_duration_ms")).doubleValue();
        } else {
            List<RpaBatch> batches = batchRepository.findAll();
            List<RpaBotRun> succeededRuns = botRunRepository.findByState("SUCCEEDED");
            totalBatches = batches.size();
            totalItems = batches.stream().mapToLong(RpaBatch::getTotalItems).sum();
            totalAutoMatched = batches.stream().mapToLong(RpaBatch::getAutoMatchedCount).sum();
            totalAutoResolved = batches.stream().mapToLong(RpaBatch::getAutoResolvedCount).sum();
            totalStp = totalAutoMatched + totalAutoResolved;
            stpRatePct = totalItems > 0 ? round2(((double) totalStp / totalItems) * 100.0) : 0.0;
            hoursSaved = round2(totalStp * (properties.sla().manualMinutesPerItem() / 60.0));
            avgDurationMs = succeededRuns.isEmpty()
                    ? 0.0
                    : round2(succeededRuns.stream().mapToLong(RpaBotRun::getProcessingDurationMs).average().orElse(0.0));
        }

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

        long totalOpenOrResolvedCases = allExceptions.size();
        long nonBreachedCases = allExceptions.stream().filter(e -> !e.isSlaBreached()).count();
        double slaCompliancePct = totalOpenOrResolvedCases > 0
                ? round2(((double) nonBreachedCases / totalOpenOrResolvedCases) * 100.0)
                : 100.0;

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

    private Map<String, Object> tryReadStpView() {
        try {
            return jdbcTemplate.queryForMap(
                    "SELECT total_batches, total_feed_items, total_auto_matched, total_auto_resolved, "
                            + "total_stp_items, stp_pct, estimated_hours_saved, avg_bot_duration_ms "
                            + "FROM v_stp_kpis"
            );
        } catch (DataAccessException ex) {
            return null;
        }
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
