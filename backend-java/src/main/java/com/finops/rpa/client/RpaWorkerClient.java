package com.finops.rpa.client;

import com.finops.rpa.config.AppProperties;
import com.finops.rpa.dto.ApiDtos.CircuitBreakerStatusDto;
import com.finops.rpa.dto.WorkerDtos.WorkerClassifyRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerClassifyResponse;
import com.finops.rpa.dto.WorkerDtos.WorkerInvestigateRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerInvestigateResponse;
import com.finops.rpa.dto.WorkerDtos.WorkerProcessBatchRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerProcessBatchResponse;
import com.finops.rpa.dto.WorkerDtos.WorkerSimulateRequest;
import com.finops.rpa.dto.WorkerDtos.WorkerSimulateResponse;
import com.finops.rpa.dto.WorkerDtos.WorkerSqlExplainRequest;
import java.util.Map;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

@Component
public class RpaWorkerClient {

    private static final Logger log = LoggerFactory.getLogger(RpaWorkerClient.class);

    public record ExecutionOutcome<T>(T payload, int attempts) {}

    public static class RpaWorkerUnavailableException extends RuntimeException {
        private final int attempts;
        private final boolean circuitOpen;

        public RpaWorkerUnavailableException(String message, int attempts, boolean circuitOpen, Throwable cause) {
            super(message, cause);
            this.attempts = attempts;
            this.circuitOpen = circuitOpen;
        }

        public int getAttempts() { return attempts; }
        public boolean isCircuitOpen() { return circuitOpen; }
    }

    private final RestClient restClient;
    private final AppProperties.RpaWorkerProperties config;
    private final CircuitBreakerState circuitBreaker;

    public RpaWorkerClient(RestClient rpaWorkerRestClient, AppProperties properties) {
        this.restClient = rpaWorkerRestClient;
        this.config = properties.rpaWorker();
        this.circuitBreaker = new CircuitBreakerState(
                config.circuitFailureThreshold(),
                config.circuitOpenCooldownMs()
        );
    }

    public ExecutionOutcome<WorkerProcessBatchResponse> processBatch(WorkerProcessBatchRequest request) {
        return executeWithRetryAndCircuitBreaker("process-batch", () ->
                restClient.post()
                        .uri("/rpa/process-batch")
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(request)
                        .retrieve()
                        .body(WorkerProcessBatchResponse.class)
        );
    }

    public ExecutionOutcome<WorkerClassifyResponse> classifyException(WorkerClassifyRequest request) {
        return executeWithRetryAndCircuitBreaker("classify-exception", () ->
                restClient.post()
                        .uri("/rpa/classify-exception")
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(request)
                        .retrieve()
                        .body(WorkerClassifyResponse.class)
        );
    }

    public ExecutionOutcome<WorkerSimulateResponse> simulateFeed(WorkerSimulateRequest request) {
        return executeWithRetryAndCircuitBreaker("simulate-feed", () ->
                restClient.post()
                        .uri("/rpa/simulate-feed")
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(request)
                        .retrieve()
                        .body(WorkerSimulateResponse.class)
        );
    }

    public ExecutionOutcome<WorkerInvestigateResponse> investigateException(WorkerInvestigateRequest request) {
        return executeWithRetryAndCircuitBreaker("agent-investigate", () ->
                restClient.post()
                        .uri("/agent/investigate")
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(request)
                        .retrieve()
                        .body(WorkerInvestigateResponse.class)
        );
    }

    public Map<String, Object> fetchSqlBenchmarks() {
        return restClient.get()
                .uri("/sql/benchmarks")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    public Map<String, Object> explainSql(String sql) {
        return restClient.post()
                .uri("/sql/explain")
                .contentType(MediaType.APPLICATION_JSON)
                .body(new WorkerSqlExplainRequest(sql))
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    public Map<String, Object> fetchMlopsDrift() {
        return restClient.get()
                .uri("/mlops/drift")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    public Map<String, Object> fetchRagEval() {
        return restClient.get()
                .uri("/rag/eval")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    public Map<String, Object> runSqlBenchmarks() {
        return restClient.post()
                .uri("/sql/benchmarks/run")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    public Map<String, Object> runMlopsDrift() {
        return restClient.post()
                .uri("/mlops/drift/run")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    public Map<String, Object> runRagEval() {
        return restClient.post()
                .uri("/rag/eval/run")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    public Map<String, Object> fetchWorkerHealth() {
        return restClient.get()
                .uri("/health")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    public CircuitBreakerStatusDto getCircuitBreakerStatus() {
        return circuitBreaker.snapshot();
    }

    public void resetCircuitBreaker() {
        circuitBreaker.reset();
    }

    private <T> ExecutionOutcome<T> executeWithRetryAndCircuitBreaker(String opName, Supplier<T> call) {
        if (!circuitBreaker.allowRequest()) {
            throw new RpaWorkerUnavailableException(
                    "Circuit breaker OPEN for Python RPA Worker during " + opName,
                    0,
                    true,
                    null
            );
        }

        int maxAttempts = Math.max(1, config.maxRetries());
        Throwable lastError = null;

        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                T body = call.get();
                if (body == null) {
                    throw new IllegalStateException("Empty response body from Python RPA worker on " + opName);
                }
                circuitBreaker.recordSuccess();
                return new ExecutionOutcome<>(body, attempt);
            } catch (Exception ex) {
                lastError = ex;
                circuitBreaker.recordFailure();
                log.warn("RPA worker call '{}' failed on attempt {}/{}: {}", opName, attempt, maxAttempts, ex.getMessage());

                if (attempt < maxAttempts && circuitBreaker.allowRequest()) {
                    long backoffMs = config.initialBackoffMs() * (1L << (attempt - 1));
                    try {
                        Thread.sleep(backoffMs);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        throw new RpaWorkerUnavailableException(
                                "Retry interrupted for " + opName,
                                attempt,
                                false,
                                ie
                        );
                    }
                } else {
                    break;
                }
            }
        }

        boolean isOpen = "OPEN".equals(circuitBreaker.snapshot().state());
        throw new RpaWorkerUnavailableException(
                "RPA worker exhausted " + maxAttempts + " retries for " + opName
                        + (lastError != null ? ": " + lastError.getMessage() : ""),
                maxAttempts,
                isOpen,
                lastError
        );
    }
}
