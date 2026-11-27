import type {
  AuditTrailEntry,
  BatchDetailResponse,
  CircuitBreakerStatus,
  ExceptionCaseView,
  LedgerEntry,
  RoiAnalytics,
  RpaBatch,
  RunRpaResponse,
} from "../types/finops";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8083";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { message?: string; detail?: string };
      message = body.message ?? body.detail ?? message;
    } catch {
      // ignore json parse error
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const apiClient = {
  getRoiAnalytics: (): Promise<RoiAnalytics> => requestJson("/api/v1/analytics/roi"),
  resetCircuitBreaker: (): Promise<CircuitBreakerStatus> =>
    requestJson("/api/v1/analytics/circuit-breaker/reset", { method: "POST" }),
  triggerSlaScan: (): Promise<{ escalatedCount: number }> =>
    requestJson("/api/v1/analytics/sla-scan", { method: "POST" }),

  listBatches: (): Promise<RpaBatch[]> => requestJson("/api/v1/batches"),
  getBatchDetail: (id: number): Promise<BatchDetailResponse> => requestJson(`/api/v1/batches/${id}`),

  simulateBatch: (payload: {
    count: number;
    sourceSystem: string;
    autoRunRpa: boolean;
  }): Promise<RunRpaResponse> =>
    requestJson("/api/v1/batches/simulate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  ingestCustomBatch: (payload: {
    batchCode?: string;
    idempotencyKey?: string;
    sourceSystem: string;
    items: Array<{
      feedRef: string;
      expectedLedgerRef?: string | null;
      accountId: string;
      counterparty: string;
      rail: string;
      currency: string;
      amount: number;
      fxRateToUsd?: number;
    }>;
  }): Promise<{ batch: RpaBatch; idempotentReplay: boolean }> =>
    requestJson("/api/v1/batches", {
      method: "POST",
      headers: payload.idempotencyKey ? { "Idempotency-Key": payload.idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    }),

  runRpaOnBatch: (id: number): Promise<RunRpaResponse> =>
    requestJson(`/api/v1/batches/${id}/run-rpa`, { method: "POST" }),

  replayDlqBatch: (id: number): Promise<RunRpaResponse> =>
    requestJson(`/api/v1/batches/${id}/replay-dlq`, { method: "POST" }),

  listExceptions: (filters?: {
    resolutionMode?: string;
    category?: string;
    severity?: string;
  }): Promise<ExceptionCaseView[]> => {
    const params = new URLSearchParams();
    if (filters?.resolutionMode) params.set("resolutionMode", filters.resolutionMode);
    if (filters?.category) params.set("category", filters.category);
    if (filters?.severity) params.set("severity", filters.severity);
    const qs = params.toString();
    return requestJson(`/api/v1/exceptions${qs ? `?${qs}` : ""}`);
  },

  resolveException: (
    id: number,
    payload: {
      action: string;
      resolvedBy: string;
      resolutionNotes: string;
      expectedVersion: number;
    }
  ): Promise<ExceptionCaseView> =>
    requestJson(`/api/v1/exceptions/${id}/resolve`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  replayException: (id: number, actor = "ops-workbench"): Promise<ExceptionCaseView> =>
    requestJson(`/api/v1/exceptions/${id}/replay?actor=${encodeURIComponent(actor)}`, {
      method: "POST",
    }),

  listLedger: (): Promise<LedgerEntry[]> => requestJson("/api/v1/ledger"),
  listAudit: (entityType?: string): Promise<AuditTrailEntry[]> =>
    requestJson(`/api/v1/audit${entityType ? `?entityType=${encodeURIComponent(entityType)}` : ""}`),
};
