package com.finops.rpa.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.finops.rpa.client.RpaWorkerClient.RpaWorkerUnavailableException;
import com.finops.rpa.config.AppProperties;
import com.finops.rpa.dto.WorkerDtos.WorkerClassifyRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerFeedItem;
import com.sun.net.httpserver.HttpServer;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;

class RpaWorkerClientTest {

    @Test
    void retriesWithBackoffAndOpensCircuitAfterThresholdFailures() throws Exception {
        AtomicInteger callCount = new AtomicInteger(0);
        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/rpa/classify-exception", exchange -> {
            int n = callCount.incrementAndGet();
            if (n <= 2) {
                byte[] err = "{\"detail\":\"transient failure\"}".getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(503, err.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(err);
                }
            } else {
                String ok = """
                        {
                          "feed_ref": "FEED-1",
                          "predicted_category": "FX_ROUNDING",
                          "ml_confidence": 0.96,
                          "class_probabilities": {"FX_ROUNDING": 0.96},
                          "engineered_features": {"bps_variance": 1.2},
                          "recommended_resolution": "AUTO_RECONCILED",
                          "severity": "LOW"
                        }
                        """;
                byte[] bytes = ok.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, bytes.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(bytes);
                }
            }
        });
        server.start();

        try {
            int port = server.getAddress().getPort();
            AppProperties props = new AppProperties(
                    new AppProperties.RpaWorkerProperties(
                            "http://localhost:" + port,
                            500, 1000, 3, 10, 2, 10000, ""
                    ),
                    new AppProperties.SlaProperties(30000, 120, 6.5),
                    new AppProperties.CorsProperties(List.of("http://localhost:5183"))
            );
            RestClient restClient = RestClient.builder().baseUrl("http://localhost:" + port).build();
            RpaWorkerClient client = new RpaWorkerClient(restClient, props);

            WorkerClassifyRequest req = new WorkerClassifyRequest(
                    new WorkerFeedItem(
                            "FEED-1", "LDG-1", "ACC-1", "State Street", "SWIFT_MT940",
                            "EUR", 1000.0, 1.085, Instant.now(), null, 1, 0.02
                    )
            );

            // First call fails twice -> circuit breaker opens after threshold=2
            assertThatThrownBy(() -> client.classifyException(req))
                    .isInstanceOf(RpaWorkerUnavailableException.class);
            assertThat(client.getCircuitBreakerStatus().state()).isEqualTo("OPEN");
            assertThat(callCount.get()).isEqualTo(2);

            // While OPEN, call is blocked immediately without hitting server
            assertThatThrownBy(() -> client.classifyException(req))
                    .isInstanceOf(RpaWorkerUnavailableException.class)
                    .hasMessageContaining("Circuit breaker OPEN");
            assertThat(callCount.get()).isEqualTo(2);

            // Resetting circuit breaker allows recovery call
            client.resetCircuitBreaker();
            var outcome = client.classifyException(req);
            assertThat(outcome.payload().predictedCategory()).isEqualTo("FX_ROUNDING");
            assertThat(client.getCircuitBreakerStatus().state()).isEqualTo("CLOSED");
        } finally {
            server.stop(0);
        }
    }
}
