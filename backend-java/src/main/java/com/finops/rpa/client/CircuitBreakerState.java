package com.finops.rpa.client;

import com.finops.rpa.dto.ApiDtos.CircuitBreakerStatusDto;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

public class CircuitBreakerState {

    public enum State {
        CLOSED,
        OPEN,
        HALF_OPEN
    }

    private final int failureThreshold;
    private final long openCooldownMs;
    private final AtomicReference<State> state = new AtomicReference<>(State.CLOSED);
    private final AtomicInteger consecutiveFailures = new AtomicInteger(0);
    private final AtomicReference<Instant> openedAt = new AtomicReference<>(null);

    public CircuitBreakerState(int failureThreshold, long openCooldownMs) {
        this.failureThreshold = Math.max(1, failureThreshold);
        this.openCooldownMs = Math.max(100, openCooldownMs);
    }

    public synchronized boolean allowRequest() {
        State current = state.get();
        if (current == State.CLOSED) {
            return true;
        }
        if (current == State.OPEN) {
            Instant opened = openedAt.get();
            if (opened != null && Instant.now().toEpochMilli() - opened.toEpochMilli() >= openCooldownMs) {
                state.set(State.HALF_OPEN);
                return true;
            }
            return false;
        }
        return true;
    }

    public synchronized void recordSuccess() {
        consecutiveFailures.set(0);
        openedAt.set(null);
        state.set(State.CLOSED);
    }

    public synchronized void recordFailure() {
        int failures = consecutiveFailures.incrementAndGet();
        if (state.get() == State.HALF_OPEN || failures >= failureThreshold) {
            state.set(State.OPEN);
            openedAt.set(Instant.now());
        }
    }

    public synchronized void reset() {
        consecutiveFailures.set(0);
        openedAt.set(null);
        state.set(State.CLOSED);
    }

    public CircuitBreakerStatusDto snapshot() {
        State current = state.get();
        Instant opened = openedAt.get();
        long remaining = 0L;
        if (current == State.OPEN && opened != null) {
            long elapsed = Instant.now().toEpochMilli() - opened.toEpochMilli();
            remaining = Math.max(0L, openCooldownMs - elapsed);
        }
        return new CircuitBreakerStatusDto(
                current.name(),
                consecutiveFailures.get(),
                failureThreshold,
                opened,
                remaining
        );
    }
}
