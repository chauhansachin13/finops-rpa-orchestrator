from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

ExceptionCategory = Literal[
    "EXACT_MATCH",
    "FX_ROUNDING",
    "TIMING_LAG",
    "FEE_VARIANCE",
    "DUPLICATE_ENTRY",
    "CRITICAL_BREAK",
]

ResolutionMode = Literal[
    "AUTO_SETTLED",
    "AUTO_RECONCILED",
    "HITL_REQUIRED",
    "DEAD_LETTER",
]

SeverityLevel = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]


class LedgerContext(BaseModel):
    ledger_ref: str
    account_id: str
    counterparty: str
    rail: str
    currency: str
    amount: float
    usd_equivalent: float
    value_date: datetime


class FeedItemInput(BaseModel):
    feed_ref: str
    expected_ledger_ref: str | None = None
    account_id: str
    counterparty: str
    rail: str
    currency: str = Field(min_length=3, max_length=3)
    amount: float
    fx_rate_to_usd: float = 1.0
    feed_timestamp: datetime
    ledger_match: LedgerContext | None = None
    seen_duplicate_count: int = 1
    counterparty_hist_break_rate: float = 0.04


class ProcessBatchRequest(BaseModel):
    batch_code: str
    idempotency_key: str
    source_system: str = "CUSTODY_MT940_GATEWAY"
    items: list[FeedItemInput]


class PipelineStepResult(BaseModel):
    step: str
    status: Literal["COMPLETED", "COMPLETED_WITH_WARNINGS", "FAILED"]
    duration_ms: int
    records_in: int
    records_out: int
    notes: str


class ItemReconciliationResult(BaseModel):
    feed_ref: str
    expected_ledger_ref: str | None
    matched_ledger_ref: str | None
    discrepancy_profile: str
    predicted_category: ExceptionCategory
    ml_confidence: float
    class_probabilities: dict[str, float]
    rule_matched: str
    severity: SeverityLevel
    resolution_mode: ResolutionMode
    usd_equivalent: float
    amount_delta_usd: float
    bps_variance: float
    date_lag_hours: float
    notes: str


class BatchSummary(BaseModel):
    total_items: int
    auto_matched_count: int
    auto_resolved_count: int
    hitl_required_count: int
    dlq_count: int
    stp_rate_pct: float
    estimated_hours_saved: float


class ProcessBatchResponse(BaseModel):
    batch_code: str
    worker_node: str
    pipeline_steps: list[PipelineStepResult]
    processing_duration_ms: int
    results: list[ItemReconciliationResult]
    summary: BatchSummary


class ClassifyExceptionRequest(BaseModel):
    item: FeedItemInput


class ClassifyExceptionResponse(BaseModel):
    feed_ref: str
    predicted_category: ExceptionCategory
    ml_confidence: float
    class_probabilities: dict[str, float]
    engineered_features: dict[str, float]
    recommended_resolution: ResolutionMode
    severity: SeverityLevel


class SimulateFeedRequest(BaseModel):
    count: int = Field(default=12, ge=1, le=200)
    source_system: str = "CUSTODY_MT940_GATEWAY"
    seed: int | None = None
    ledger_entries: list[LedgerContext] = Field(default_factory=list)


class SimulateFeedResponse(BaseModel):
    batch_code: str
    source_system: str
    items: list[FeedItemInput]


class HealthResponse(BaseModel):
    status: str
    worker_node: str
    model_loaded: bool
    model_type: str
    uptime_seconds: float
