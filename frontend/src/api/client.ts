import type {
  AgentInvestigationView,
  AuditTrailEntry,
  BatchDetailResponse,
  CircuitBreakerStatus,
  CsvUploadResponse,
  ExceptionCaseView,
  FinOpsRole,
  LedgerEntry,
  MlopsDriftReport,
  RagEvalReport,
  RoiAnalytics,
  RpaBatch,
  RunRpaResponse,
  SqlBenchmarkReport,
  SqlExplainResponse,
} from "../types/finops";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8083";

let currentRole: FinOpsRole = "OPS_CHECKER";

async function parseErrorMessage(res: Response): Promise<string> {
  let message = `HTTP ${res.status}`;
  try {
    const body = (await res.json()) as { message?: string; detail?: string };
    message = body.message ?? body.detail ?? message;
  } catch {
    // ignore json parse error
  }
  return message;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-FinOps-Role": currentRole,
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  return (await res.json()) as T;
}

export const apiClient = {
  setRole: (role: FinOpsRole): void => {
    currentRole = role;
  },
  getRole: (): FinOpsRole => currentRole,

  getRoiAnalytics: (): Promise<RoiAnalytics> => requestJson("/api/v1/analytics/roi"),
  getSqlBenchmarks: (): Promise<SqlBenchmarkReport> => requestJson("/api/v1/analytics/sql-benchmarks"),
  explainSql: (sql: string): Promise<SqlExplainResponse> =>
    requestJson("/api/v1/analytics/sql-explain", {
      method: "POST",
      body: JSON.stringify({ sql }),
    }),
  getMlopsDrift: (): Promise<MlopsDriftReport> => requestJson("/api/v1/analytics/mlops-drift"),
  getRagEval: (): Promise<RagEvalReport> => requestJson("/api/v1/analytics/rag-eval"),
  runSqlBenchmarks: (): Promise<SqlBenchmarkReport> =>
    requestJson("/api/v1/analytics/sql-benchmarks/run", { method: "POST" }),
  runMlopsDrift: (): Promise<MlopsDriftReport> =>
    requestJson("/api/v1/analytics/mlops-drift/run", { method: "POST" }),
  runRagEval: (): Promise<RagEvalReport> =>
    requestJson("/api/v1/analytics/rag-eval/run", { method: "POST" }),
  resetCircuitBreaker: (): Promise<CircuitBreakerStatus> =>
    requestJson("/api/v1/analytics/circuit-breaker/reset", { method: "POST" }),
  triggerSlaScan: (): Promise<{ escalatedCount: number }> =>
    requestJson("/api/v1/analytics/sla-scan", { method: "POST" }),

  listBatches: (): Promise<RpaBatch[]> => requestJson("/api/v1/batches"),
  getBatchDetail: (id: number): Promise<BatchDetailResponse> => requestJson(`/api/v1/batches/${id}`),

  uploadCsvBatch: async (
    file: File,
    sourceSystem: string,
    autoRunRpa = true
  ): Promise<CsvUploadResponse> => {
    const form = new FormData();
    form.append("file", file);
    form.append("sourceSystem", sourceSystem);
    form.append("autoRunRpa", String(autoRunRpa));
    const res = await fetch(`${API_BASE}/api/v1/batches/upload-csv`, {
      method: "POST",
      headers: {
        "X-FinOps-Role": currentRole,
      },
      body: form,
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return (await res.json()) as CsvUploadResponse;
  },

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

  investigateException: (
    id: number,
    payload: { question: string; requestedBy: string }
  ): Promise<AgentInvestigationView> =>
    requestJson(`/api/v1/exceptions/${id}/investigate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listInvestigations: (id: number): Promise<AgentInvestigationView[]> =>
    requestJson(`/api/v1/exceptions/${id}/investigations`),

  listLedger: (): Promise<LedgerEntry[]> => requestJson("/api/v1/ledger"),
  listAudit: (entityType?: string): Promise<AuditTrailEntry[]> =>
    requestJson(`/api/v1/audit${entityType ? `?entityType=${encodeURIComponent(entityType)}` : ""}`),
};
