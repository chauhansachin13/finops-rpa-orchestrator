package com.finops.rpa.config;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "finops")
public record AppProperties(
        RpaWorkerProperties rpaWorker,
        SlaProperties sla,
        CorsProperties cors
) {
    public record RpaWorkerProperties(
            String baseUrl,
            int connectTimeoutMs,
            int readTimeoutMs,
            int maxRetries,
            long initialBackoffMs,
            int circuitFailureThreshold,
            long circuitOpenCooldownMs,
            String apiKey
    ) {}

    public record SlaProperties(
            long scanIntervalMs,
            int defaultBatchSlaMinutes,
            double manualMinutesPerItem
    ) {}

    public record CorsProperties(
            List<String> allowedOrigins
    ) {}
}
