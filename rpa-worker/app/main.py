from __future__ import annotations

import hmac
import json
import time
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.agents.break_investigator import (
    InvestigationRequest,
    InvestigationResult,
    LangGraphBreakInvestigator,
)
from app.benchmark import run_training_and_benchmark
from app.config import settings
from app.data_generator import simulate_messy_feed_batch
from app.dq_governance import summarize_batch_dq
from app.ml_classifier import ExceptionTriageModel
from app.mlops_drift import ReconciliationAnomalyScorer, run_mlops_and_drift_pipeline
from app.pipeline import determine_routing, execute_rpa_pipeline
from app.rag.evaluator import evaluate_policy_rag
from app.schemas import (
    ClassifyExceptionRequest,
    ClassifyExceptionResponse,
    HealthResponse,
    ProcessBatchRequest,
    ProcessBatchResponse,
    SimulateFeedRequest,
    SimulateFeedResponse,
)
from app.sql_profiler import run_postgres_sql_benchmarks, run_safe_explain

START_TIME = time.monotonic()


class SqlExplainRequest(BaseModel):
    sql: str = Field(..., min_length=8, max_length=3000)


class WorkerState:
    model: ExceptionTriageModel | None = None
    scorer: ReconciliationAnomalyScorer | None = None
    investigator: LangGraphBreakInvestigator | None = None
    batches_processed: int = 0
    items_processed: int = 0
    classifications_served: int = 0
    investigations_served: int = 0


state = WorkerState()


def ensure_model_loaded() -> ExceptionTriageModel:
    if state.model is None:
        if settings.model_path.exists():
            state.model = ExceptionTriageModel.load(settings.model_path)
        else:
            run_training_and_benchmark()
            state.model = ExceptionTriageModel.load(settings.model_path)
    return state.model


def ensure_investigator_loaded() -> LangGraphBreakInvestigator:
    if state.scorer is None:
        state.scorer = ReconciliationAnomalyScorer.load_or_build(settings.artifacts_dir)
    if state.investigator is None:
        state.investigator = LangGraphBreakInvestigator(
            settings.policies_dir,
            anomaly_scorer=state.scorer,
        )
    return state.investigator


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_model_loaded()
    ensure_investigator_loaded()
    yield


app = FastAPI(
    title="FinOps RPA, Agentic RAG & SQL Intelligence Worker",
    version="3.0.0",
    description="Intelligent Robotic Process Automation, LangGraph Multi-Agent Investigator, PyTorch MLOps & PostgreSQL Tuning Worker",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def enforce_worker_api_key(request: Request, call_next):
    if (
        settings.worker_api_key
        and request.method != "OPTIONS"
        and request.url.path not in {"/health", "/docs", "/openapi.json"}
    ):
        provided = request.headers.get("X-Worker-Api-Key", "")
        if not hmac.compare_digest(provided, settings.worker_api_key):
            return JSONResponse(status_code=401, content={"detail": "Unauthorized: invalid X-Worker-Api-Key"})
    return await call_next(request)


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    model = ensure_model_loaded()
    ensure_investigator_loaded()
    return HealthResponse(
        status="UP",
        worker_node=settings.worker_node,
        model_loaded=model.model is not None,
        model_type=model.training_metrics.get(
            "model_type", "CalibratedClassifierCV(HistGradientBoostingClassifier)"
        ),
        uptime_seconds=round(time.monotonic() - START_TIME, 2),
    )


@app.post("/rpa/process-batch", response_model=ProcessBatchResponse)
def process_batch(request: ProcessBatchRequest) -> ProcessBatchResponse:
    if not request.items:
        raise HTTPException(status_code=400, detail="Batch must contain at least one feed item")
    model = ensure_model_loaded()
    response = execute_rpa_pipeline(request, model)
    state.batches_processed += 1
    state.items_processed += len(request.items)
    return response


@app.post("/rpa/dq-audit")
def dq_audit(request: ProcessBatchRequest) -> dict[str, Any]:
    return summarize_batch_dq(request.items)


@app.post("/rpa/classify-exception", response_model=ClassifyExceptionResponse)
def classify_exception(request: ClassifyExceptionRequest) -> ClassifyExceptionResponse:
    model = ensure_model_loaded()
    pred_cat, conf, prob_map, feats = model.predict_item(request.item)
    resolution_mode, _, _ = determine_routing(
        item=request.item,
        predicted_category=pred_cat,
        ml_confidence=conf,
        amount_delta_usd=feats["abs_amount_delta_usd"],
        bps_variance=feats["bps_variance"],
        date_lag_hours=feats["date_lag_hours"],
        schema_valid=True,
    )
    sev = (
        "CRITICAL"
        if pred_cat == "CRITICAL_BREAK" or resolution_mode == "DEAD_LETTER"
        else ("HIGH" if pred_cat == "DUPLICATE_ENTRY" else ("MEDIUM" if pred_cat in {"FEE_VARIANCE", "TIMING_LAG"} else "LOW"))
    )
    state.classifications_served += 1
    return ClassifyExceptionResponse(
        feed_ref=request.item.feed_ref,
        predicted_category=pred_cat,  # type: ignore[arg-type]
        ml_confidence=conf,
        class_probabilities=prob_map,
        engineered_features=feats,
        recommended_resolution=resolution_mode,
        severity=sev,  # type: ignore[arg-type]
    )


@app.post("/rpa/simulate-feed", response_model=SimulateFeedResponse)
def simulate_feed(request: SimulateFeedRequest) -> SimulateFeedResponse:
    batch_code, items = simulate_messy_feed_batch(
        count=request.count,
        source_system=request.source_system,
        seed=request.seed,
        ledger_entries=request.ledger_entries or None,
    )
    return SimulateFeedResponse(
        batch_code=batch_code,
        source_system=request.source_system,
        items=items,
    )


@app.post("/agent/investigate", response_model=InvestigationResult)
def investigate_exception(request: InvestigationRequest) -> InvestigationResult:
    investigator = ensure_investigator_loaded()
    result = investigator.investigate(request)
    state.investigations_served += 1
    return result


@app.get("/rag/eval")
def get_rag_eval() -> dict[str, Any]:
    if settings.rag_eval_path.exists():
        return json.loads(settings.rag_eval_path.read_text(encoding="utf-8"))
    return evaluate_policy_rag(settings.policies_dir, settings.rag_eval_path)


@app.post("/rag/eval/run")
def run_rag_eval_live() -> dict[str, Any]:
    return evaluate_policy_rag(settings.policies_dir, settings.rag_eval_path)


@app.get("/mlops/drift")
def get_mlops_drift() -> dict[str, Any]:
    if settings.mlops_drift_path.exists():
        return json.loads(settings.mlops_drift_path.read_text(encoding="utf-8"))
    return run_mlops_and_drift_pipeline(settings.artifacts_dir)


@app.post("/mlops/drift/run")
def run_mlops_drift_live() -> dict[str, Any]:
    report = run_mlops_and_drift_pipeline(settings.artifacts_dir)
    state.scorer = ReconciliationAnomalyScorer.load_or_build(settings.artifacts_dir)
    if state.investigator is not None:
        state.investigator.anomaly_scorer = state.scorer
    return report


@app.get("/sql/benchmarks")
def get_sql_benchmarks() -> dict[str, Any]:
    if settings.sql_benchmark_path.exists():
        return json.loads(settings.sql_benchmark_path.read_text(encoding="utf-8"))
    return run_postgres_sql_benchmarks(settings.postgres_dsn, settings.sql_benchmark_path)


@app.post("/sql/benchmarks/run")
def run_sql_benchmarks_live() -> dict[str, Any]:
    return run_postgres_sql_benchmarks(settings.postgres_dsn, settings.sql_benchmark_path)


@app.post("/sql/explain")
def explain_sql(request: SqlExplainRequest) -> dict[str, Any]:
    try:
        return run_safe_explain(settings.postgres_dsn, request.sql)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err
    except Exception as err:
        raise HTTPException(status_code=500, detail=f"PostgreSQL EXPLAIN error: {err}") from err


@app.get("/rpa/metrics")
def metrics() -> dict[str, Any]:
    model = ensure_model_loaded()
    benchmark_data: dict[str, Any] = {}
    if settings.benchmark_path.exists():
        benchmark_data = json.loads(settings.benchmark_path.read_text(encoding="utf-8"))
    return {
        "worker_node": settings.worker_node,
        "runtime": {
            "batches_processed": state.batches_processed,
            "items_processed": state.items_processed,
            "classifications_served": state.classifications_served,
            "investigations_served": state.investigations_served,
            "uptime_seconds": round(time.monotonic() - START_TIME, 2),
        },
        "ml_evaluation": model.training_metrics,
        "benchmark": benchmark_data.get("rpa_pipeline_benchmark", {}),
    }
