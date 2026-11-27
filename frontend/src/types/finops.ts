export interface CircuitBreakerStatus {
  state: "CLOSED" | "OPEN" | "HALF_OPEN";
  consecutiveFailures: number;
  failureThreshold: number;
  openedAt: string | null;
  cooldownRemainingMs: number;
}

export interface RoiAnalytics {
  totalBatches: number;
  totalFeedItems: number;
  totalAutoMatched: number;
  totalAutoResolved: number;
  totalStpItems: number;
  totalHitlRequired: number;
  totalDlqItems: number;
  stpRatePct: number;
  estimatedHoursSaved: number;
  slaCompliancePct: number;
  slaBreachedOpenCount: number;
  avgBotDurationMs: number;
  categoryBreakdown: Record<string, number>;
  circuitBreaker: CircuitBreakerStatus;
}

export interface RpaBatch {
  id: number;
  batchCode: string;
  idempotencyKey: string;
  sourceSystem: string;
  status: string;
  totalItems: number;
  autoMatchedCount: number;
  autoResolvedCount: number;
  hitlRequiredCount: number;
  dlqCount: number;
  stpRatePct: number;
  slaDeadline: string;
  createdBy: string;
  createdAt: string;
  completedAt: string | null;
}

export interface RpaBotRun {
  id: number;
  batchId: number;
  runIdempotencyKey: string;
  workerNode: string;
  state: string;
  currentStep: string;
  attemptCount: number;
  recordsProcessed: number;
  processingDurationMs: number;
  pipelineTraceJson: string | null;
  errorMessage: string | null;
  slaDeadline: string;
  startedAt: string;
  finishedAt: string | null;
}

export interface PipelineStep {
  step: string;
  status: string;
  duration_ms: number;
  records_in: number;
  records_out: number;
  notes: string;
}

export interface ExternalFeedItem {
  id: number;
  batchId: number;
  feedRef: string;
  expectedLedgerRef: string | null;
  accountId: string;
  counterparty: string;
  rail: string;
  currency: string;
  amount: number;
  fxRateToUsd: number;
  usdEquivalent: number;
  feedTimestamp: string;
  discrepancyProfile: string;
  processingStatus: string;
  createdAt: string;
}

export interface LedgerEntry {
  id: number;
  ledgerRef: string;
  accountId: string;
  counterparty: string;
  rail: string;
  instrumentOrInvoice: string;
  currency: string;
  amount: number;
  usdEquivalent: number;
  valueDate: string;
  settlementStatus: string;
  createdAt: string;
}

export interface ExceptionCaseView {
  id: number;
  caseCode: string;
  batchId: number;
  batchCode: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  predictedCategory: string;
  mlConfidence: number;
  ruleMatched: string | null;
  amountDeltaUsd: number;
  bpsVariance: number;
  dateLagHours: number;
  resolutionMode: string;
  slaBreached: boolean;
  slaDeadline: string;
  minutesToSla: number;
  slaRiskTier: "BREACHED" | "CRITICAL_LT_30M" | "WARNING_LT_2H" | "ON_TRACK";
  resolutionNotes: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  version: number;
  createdAt: string;
  feedItem: ExternalFeedItem | null;
  ledgerEntry: LedgerEntry | null;
}

export interface RunRpaResponse {
  batch: RpaBatch;
  botRun: RpaBotRun | null;
  idempotentReplay: boolean;
  deadLettered: boolean;
  pipelineSteps: PipelineStep[];
  exceptions: ExceptionCaseView[];
}

export interface BatchDetailResponse {
  batch: RpaBatch;
  botRuns: RpaBotRun[];
  feedItems: ExternalFeedItem[];
  exceptions: ExceptionCaseView[];
}

export interface AuditTrailEntry {
  id: number;
  eventUuid: string;
  entityType: string;
  entityId: string;
  action: string;
  actor: string;
  previousState: string | null;
  newState: string | null;
  detailsJson: string;
  createdAt: string;
}
