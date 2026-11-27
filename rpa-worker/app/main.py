from __future__ import annotations

import json
import time
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException

from app.benchmark import run_training_and_benchmark
from app.config import settings
from app.data_generator import simulate_messy_feed_batch
from app.ml_classifier import ExceptionTriageModel
from app.pipeline import determine_routing, execute_rpa_pipeline
from app.schemas import (
    ClassifyExceptionRequest,
    ClassifyExceptionResponse,
    HealthResponse,
    ProcessBatchRequest,
    ProcessBatchResponse,
    SimulateFeedRequest,
    SimulateFeedResponse,
)

START_TIME = time.monotonic()


class WorkerState:
    model: ExceptionTriageModel | None = None
    batches_processed: int = 0
    items_processed: int = 0
    classifications_served: int = 0


state = WorkerState()


def ensure_model_loaded() -> ExceptionTriageModel:
    if state.model is None:
        if settings.model_path.exists():
            state.model = ExceptionTriageModel.load(settings.model_path)
        else:
            run_training_and_benchmark()
            state.model = ExceptionTriageModel.load(settings.model_path)
    return state.model


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_model_loaded()
    yield


app = FastAPI(
    title="FinOps RPA & ML Exception Triage Worker",
    version="1.0.0",
    description="Intelligent Robotic Process Automation & Scikit-learn Financial Break Classifier",
    lifespan=lifespan,
)


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    model = ensure_model_loaded()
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
    sev = "CRITICAL" if pred_cat == "CRITICAL_BREAK" or resolution_mode == "DEAD_LETTER" else (
        "HIGH" if pred_cat == "DUPLICATE_ENTRY" else (
            "MEDIUM" if pred_cat in {"FEE_VARIANCE", "TIMING_LAG"} else "LOW"
        )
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
            "uptime_seconds": round(time.monotonic() - START_TIME, 2),
        },
        "ml_evaluation": model.training_metrics,
        "benchmark": benchmark_data.get("rpa_pipeline_benchmark", {}),
    }
