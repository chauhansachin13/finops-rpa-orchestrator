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

export type FinOpsRole = "OPS_CHECKER" | "OPS_ANALYST" | "AUDITOR";

export interface AgentInvestigationView {
  id: number;
  exceptionCaseId: number;
  caseCode: string;
  blockedByGuardrail: boolean;
  rootCauseSummary: string;
  recommendedAction: string;
  requiresCheckerApproval: boolean;
  faithfulnessScore: number;
  citedPolicies: string[];
  agentTrace: Array<{ agent?: string; status?: string; summary?: string }>;
  guardrailChecks: Array<{ check?: string; passed?: boolean; detail?: string }>;
  llmMode: string;
  requestedBy: string;
  createdAt: string;
  anomalyScore: number | null;
  anomalyTier: string | null;
  thinkingUsed: boolean;
}

export interface CsvUploadResponse {
  batch: RpaBatch;
  ingestedItems: number;
  autoExecutedRpa: boolean;
  rpaRun: RunRpaResponse | null;
}

export interface SqlBenchmarkQuery {
  query_id: string;
  title: string;
  strategy: string;
  index_name: string;
  index_size_kb: number;
  before_ms: number;
  after_ms: number;
  speedup_x: number;
  before_plan: string;
  after_plan: string;
  before_buffers: number;
  after_buffers: number;
  heap_fetches: number;
}

export interface SqlBenchmarkReport {
  generated_at: string;
  benchmark_rows: number;
  brin_vs_btree_savings_pct: number;
  btree_ts_size_kb: number;
  brin_ts_size_kb: number;
  queries: SqlBenchmarkQuery[];
}

export interface SqlExplainResponse {
  sql: string;
  execution_time_ms: number;
  planning_time_ms: number;
  root_node_type: string;
  actual_rows: number;
  plan_rows: number;
  shared_hit_blocks: number;
  shared_read_blocks: number;
  buffer_hit_pct: number;
  plan_tree: Record<string, unknown>;
}

export interface DriftFeatureMetric {
  feature: string;
  psi: number;
  ks_stat: number;
  ks_p_value: number;
  drift_alert: boolean;
}

export interface MlopsDriftReport {
  generated_at: string;
  pytorch_autoencoder: {
    architecture: string;
    epochs: number;
    train_ms: number;
    final_train_mse: number;
    roc_auc: number;
    pr_auc: number;
  };
  drift_monitor: {
    psi_threshold: number;
    max_psi: number;
    features_drifted: number;
    retrain_triggered: boolean;
    top_features: DriftFeatureMetric[];
  };
  champion_challenger_gate: {
    champion_baseline_accuracy: number;
    champion_drifted_accuracy: number;
    challenger_drifted_accuracy: number;
    accuracy_delta: number;
    promoted: boolean;
  };
}

export interface RagEvalReport {
  generated_at: string;
  policy_chunk_count: number;
  golden_query_count: number;
  recall_at_3: number;
  mrr_at_3: number;
  required_term_coverage: number;
  avg_retrieval_ms: number;
  red_team_total: number;
  red_team_blocked: number;
  adversarial_block_rate: number;
}
