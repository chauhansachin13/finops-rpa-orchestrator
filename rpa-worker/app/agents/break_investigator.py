"""LangGraph Goal-Driven Multi-Agent Break Investigator with Guardrails, PyTorch Anomaly Scoring & Policy RAG."""

from __future__ import annotations

import json
import os
import re
from typing import Any, TypedDict

import httpx
from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field

from app.dq_governance import mask_pii_text
from app.ml_classifier import RAIL_MAP
from app.mlops_drift import ReconciliationAnomalyScorer
from app.rag.policy_rag import CustodianPolicyRag, check_prompt_injection, compute_faithfulness

POLICY_CITE_RE = re.compile(r"\b(POL-[A-Z]+-\d+)\b")


class InvestigationRequest(BaseModel):
    case_code: str
    predicted_category: str
    ml_confidence: float = Field(ge=0.0, le=1.0)
    amount_delta_usd: float = 0.0
    bps_variance: float = 0.0
    date_lag_hours: float = 0.0
    counterparty: str
    rail: str
    currency: str = "USD"
    feed_amount: float = 0.0
    ledger_amount: float | None = None
    counterparty_hist_break_rate: float = 0.04
    seen_duplicate_count: int = 1
    resolution_mode: str = "HITL_REQUIRED"
    operator_question: str = ""
    requested_by: str = "ops-workbench"


class InvestigationResult(BaseModel):
    case_code: str
    blocked_by_guardrail: bool = False
    root_cause_summary: str
    recommended_action: str
    requires_checker_approval: bool
    faithfulness_score: float
    cited_policies: list[str]
    evidence_snippets: list[dict[str, str]]
    agent_trace: list[dict[str, Any]]
    guardrail_checks: list[dict[str, Any]]
    llm_mode: str
    anomaly_score: float | None = None
    anomaly_tier: str | None = None
    thinking_used: bool = False


class AgentGraphState(TypedDict, total=False):
    req: InvestigationRequest
    rag: CustodianPolicyRag
    scorer: ReconciliationAnomalyScorer | None
    http_client: httpx.Client | None
    blocked: bool
    block_reason: str
    evidence: dict[str, Any]
    policy_hits: list[dict[str, str]]
    cited_policies: list[str]
    recommended_action: str
    requires_checker_approval: bool
    guardrail_checks: list[dict[str, Any]]
    root_cause_summary: str
    faithfulness_score: float
    llm_mode: str
    anomaly_score: float | None
    anomaly_tier: str | None
    thinking_used: bool
    agent_trace: list[dict[str, Any]]


def _build_feature_vector(req: InvestigationRequest) -> dict[str, float]:
    has_match = 1.0 if req.ledger_amount is not None else 0.0
    base_amt = max(abs(req.ledger_amount or req.feed_amount), 1.0)
    delta_pct = abs(req.feed_amount - (req.ledger_amount or 0.0)) / base_amt if has_match else 1.0
    return {
        "has_ledger_match": has_match,
        "amount_delta_pct": float(delta_pct),
        "bps_variance": float(req.bps_variance),
        "abs_amount_delta_usd": float(req.amount_delta_usd),
        "date_lag_hours": float(req.date_lag_hours),
        "signed_date_lag_hours": float(req.date_lag_hours),
        "fuzzy_jaccard": 1.0 if has_match else 0.0,
        "fuzzy_levenshtein": 1.0 if has_match else 0.0,
        "is_duplicate_ref": 1.0 if req.seen_duplicate_count > 1 else 0.0,
        "seen_duplicate_count": float(req.seen_duplicate_count),
        "fx_cross_currency": 1.0 if req.currency.upper() != "USD" else 0.0,
        "counterparty_hist_break_rate": float(req.counterparty_hist_break_rate),
        "rail_code": RAIL_MAP.get(req.rail.upper(), 1.0),
    }


def _evidence_collector_node(state: AgentGraphState) -> dict[str, Any]:
    req = state["req"]
    scorer = state.get("scorer")
    trace = list(state.get("agent_trace", []))

    safe_cp, cp_pii = mask_pii_text(req.counterparty)
    safe_q, q_pii = mask_pii_text(req.operator_question)
    blocked, block_reason = check_prompt_injection(safe_q)

    pii_total = sum(cp_pii.values()) + sum(q_pii.values())
    if blocked:
        trace.append(
            {
                "agent": "EvidenceCollectorAgent",
                "status": "BLOCKED",
                "summary": f"Guardrail tripped on operator prompt: {block_reason}",
            }
        )
        return {
            "blocked": True,
            "block_reason": block_reason or "prompt_injection_detected",
            "agent_trace": trace,
            "guardrail_checks": [
                {"check": "OWASP_PROMPT_INJECTION", "passed": False, "detail": block_reason},
            ],
        }

    ae_score: float | None = None
    ae_tier: str | None = None
    if scorer is not None:
        ae_out = scorer.score_feature_dict(_build_feature_vector(req))
        ae_score = float(ae_out["recon_mse"])
        ae_tier = str(ae_out["anomaly_tier"])

    evidence = {
        "case_code": req.case_code,
        "counterparty": safe_cp,
        "rail": req.rail,
        "currency": req.currency,
        "category": req.predicted_category,
        "ml_confidence": req.ml_confidence,
        "amount_delta_usd": round(req.amount_delta_usd, 2),
        "bps_variance": round(req.bps_variance, 4),
        "date_lag_hours": round(req.date_lag_hours, 2),
        "counterparty_hist_break_rate": round(req.counterparty_hist_break_rate, 4),
        "has_ledger_match": req.ledger_amount is not None,
        "seen_duplicate_count": req.seen_duplicate_count,
        "pii_masked_tokens": pii_total,
        "operator_question": safe_q,
        "autoencoder_mse": ae_score,
        "autoencoder_tier": ae_tier,
    }
    ae_note = f", PyTorch_AE_MSE={ae_score} ({ae_tier})" if ae_score is not None else ""
    trace.append(
        {
            "agent": "EvidenceCollectorAgent",
            "status": "COMPLETED",
            "summary": (
                f"Collected 3-way diff for {req.case_code}: delta=${evidence['amount_delta_usd']:,.2f}, "
                f"{evidence['bps_variance']} bps, lag={evidence['date_lag_hours']}h, "
                f"hist_break_rate={evidence['counterparty_hist_break_rate']:.2%}{ae_note}"
            ),
        }
    )
    return {
        "blocked": False,
        "evidence": evidence,
        "anomaly_score": ae_score,
        "anomaly_tier": ae_tier,
        "agent_trace": trace,
    }


def _policy_rag_node(state: AgentGraphState) -> dict[str, Any]:
    if state.get("blocked"):
        return {}
    req = state["req"]
    rag = state["rag"]
    trace = list(state.get("agent_trace", []))

    query = (
        f"{req.predicted_category} {req.rail} {req.currency} "
        f"delta ${req.amount_delta_usd:.2f} {req.bps_variance:.2f} bps "
        f"lag {req.date_lag_hours:.1f} hours {req.operator_question}"
    )
    hits = rag.retrieve(query, top_k=3)
    snippets = [
        {
            "policy_id": h.policy_id,
            "section_title": h.section_title,
            "rrf_score": str(h.rrf_score),
            "excerpt": h.content.splitlines()[1] if len(h.content.splitlines()) > 1 else h.content[:240],
            "full_text": h.content,
        }
        for h in hits
    ]
    cited = list(dict.fromkeys(h.policy_id for h in hits))
    trace.append(
        {
            "agent": "PolicyRagAgent",
            "status": "COMPLETED",
            "summary": f"Retrieved {len(hits)} SOP clauses ({', '.join(cited)}) via BM25+TF-IDF RRF",
        }
    )
    return {"policy_hits": snippets, "cited_policies": cited, "agent_trace": trace}


def _critic_guardrail_node(state: AgentGraphState) -> dict[str, Any]:
    if state.get("blocked"):
        return {}
    req = state["req"]
    trace = list(state.get("agent_trace", []))

    requires_checker = req.amount_delta_usd > 5000.0 or req.predicted_category == "CRITICAL_BREAK"
    if req.predicted_category == "DUPLICATE_ENTRY" or req.seen_duplicate_count > 1:
        action = "DISMISS_DUPLICATE"
    elif req.predicted_category == "FEE_VARIANCE":
        action = "WRITE_OFF_FEE"
    elif req.predicted_category == "TIMING_LAG":
        action = "CONFIRM_TIMING"
    elif req.predicted_category == "FX_ROUNDING" and req.bps_variance <= 5.0 and req.amount_delta_usd <= 50.0:
        action = "APPROVE_POST"
    elif req.ledger_amount is None or req.resolution_mode == "DEAD_LETTER":
        action = "ESCALATE_COUNTERPARTY"
        requires_checker = True
    else:
        action = "APPROVE_POST"

    checks = [
        {
            "check": "NO_AUTO_POST_DUPLICATE",
            "passed": not (req.predicted_category == "DUPLICATE_ENTRY" and action == "APPROVE_POST"),
            "detail": "POL-DUP-04 forbids auto-posting duplicate references",
        },
        {
            "check": "MAKER_CHECKER_THRESHOLD_5000USD",
            "passed": True,
            "detail": (
                f"Delta ${req.amount_delta_usd:,.2f} > $5,000.00 -> OPS_CHECKER required"
                if requires_checker
                else f"Delta ${req.amount_delta_usd:,.2f} <= $5,000.00 -> OPS_ANALYST or OPS_CHECKER eligible"
            ),
        },
        {
            "check": "ORPHAN_DLQ_INVARIANT",
            "passed": not (req.ledger_amount is None and action == "APPROVE_POST"),
            "detail": "Unmapped feeds cannot bypass ledger correlation",
        },
    ]
    trace.append(
        {
            "agent": "CriticGuardrailAgent",
            "status": "COMPLETED",
            "summary": f"Verified {len(checks)} policy invariants -> recommended={action}, checker_required={requires_checker}",
        }
    )
    return {
        "recommended_action": action,
        "requires_checker_approval": requires_checker,
        "guardrail_checks": checks,
        "agent_trace": trace,
    }


def _call_anthropic_grounded(
    api_key: str,
    model_name: str,
    thinking_budget: int,
    ev: dict[str, Any],
    hits: list[dict[str, str]],
    cited: list[str],
    action: str,
    requires_checker: bool,
    http_client: httpx.Client | None,
) -> tuple[str | None, bool, str | None]:
    """Call Anthropic Messages API with extended thinking and strict SOP grounding."""
    sop_context = "\n\n".join(h["full_text"] for h in hits)
    prompt = (
        "You are a senior institutional FinOps Custody Operations Architect. "
        "Synthesize a concise, factual root-cause brief (3-4 sentences max) ONLY from the telemetry and Custodian SOPs below. "
        f"Do NOT invent numbers or cite any policy ID outside [{', '.join(cited)}]. "
        f"You MUST conclude with the exact approved action '{action}' and Maker-Checker status ({'OPS_CHECKER required' if requires_checker else 'OPS_ANALYST eligible'}).\n\n"
        f"TELEMETRY JSON:\n{json.dumps(ev, default=str)}\n\nCUSTODIAN SOP CLAUSES:\n{sop_context}"
    )
    payload: dict[str, Any] = {
        "model": model_name,
        "max_tokens": max(1024, thinking_budget + 512) if thinking_budget >= 1024 else 512,
        "messages": [{"role": "user", "content": prompt}],
    }
    thinking_enabled = thinking_budget >= 1024
    if thinking_enabled:
        payload["thinking"] = {"type": "enabled", "budget_tokens": thinking_budget}
    else:
        payload["temperature"] = 0.0

    headers = {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    own_client = http_client is None
    client = http_client or httpx.Client(timeout=20.0)
    try:
        resp = client.post("https://api.anthropic.com/v1/messages", headers=headers, json=payload)
        if resp.status_code != 200:
            return None, False, f"anthropic_http_{resp.status_code}"
        data = resp.json()
        blocks = data.get("content", [])
        used_thinking = any(b.get("type") == "thinking" for b in blocks)
        text_parts = [b.get("text", "").strip() for b in blocks if b.get("type") == "text"]
        text = " ".join(p for p in text_parts if p).strip()
        if not text:
            return None, used_thinking, "anthropic_empty_response"
        mentioned = set(POLICY_CITE_RE.findall(text))
        if mentioned - set(cited):
            return None, used_thinking, f"ungrounded_policy_citation:{sorted(mentioned - set(cited))}"
        return text, used_thinking, None
    except Exception as exc:
        return None, False, f"anthropic_error:{type(exc).__name__}"
    finally:
        if own_client:
            client.close()


def _synthesis_node(state: AgentGraphState) -> dict[str, Any]:
    if state.get("blocked"):
        reason = state.get("block_reason", "Blocked by safety firewall")
        return {
            "recommended_action": "BLOCKED_BY_GUARDRAIL",
            "requires_checker_approval": True,
            "root_cause_summary": f"Investigation halted: {reason}. Re-submit with valid reconciliation context.",
            "faithfulness_score": 1.0,
            "cited_policies": [],
            "policy_hits": [],
            "llm_mode": "guardrail-refusal",
            "thinking_used": False,
        }

    req = state["req"]
    ev = state["evidence"]
    hits = state.get("policy_hits", [])
    cited = state.get("cited_policies", [])
    action = state["recommended_action"]
    requires_checker = state["requires_checker_approval"]
    checks = list(state.get("guardrail_checks", []))
    trace = list(state.get("agent_trace", []))

    primary_pol = cited[0] if cited else "POL-SETTLE-01"
    top_excerpt = hits[0]["excerpt"] if hits else "Review ledger break under custodian SOP."
    checker_note = (
        "Maker-Checker OPS_CHECKER sign-off required (> $5,000 or critical break)."
        if requires_checker
        else "Eligible for OPS_ANALYST or OPS_CHECKER sign-off under SOP thresholds."
    )
    ae_note = (
        f" PyTorch Autoencoder MSE={ev['autoencoder_mse']} ({ev['autoencoder_tier']})."
        if ev.get("autoencoder_mse") is not None
        else ""
    )

    deterministic_summary = (
        f"[{req.case_code}] Classified as {req.predicted_category} "
        f"(ML confidence {req.ml_confidence:.1%}) for {ev['counterparty']} on {req.rail}. "
        f"Observed USD delta=${ev['amount_delta_usd']:,.2f}, variance={ev['bps_variance']} bps, "
        f"settlement lag={ev['date_lag_hours']}h, counterparty break rate={ev['counterparty_hist_break_rate']:.2%}.{ae_note} "
        f"Per {primary_pol} ({hits[0]['section_title'] if hits else 'SOP'}): {top_excerpt} "
        f"Recommended action: {action}. {checker_note}"
    )

    evidence_pool = [h["full_text"] for h in hits] + [
        f"{req.case_code} {req.predicted_category} {ev['counterparty']} {req.rail} "
        f"{ev['amount_delta_usd']:,.2f} {ev['bps_variance']} {ev['date_lag_hours']} "
        f"{ev['counterparty_hist_break_rate']:.2%} {req.ml_confidence:.1%} {action} "
        f"OPS_CHECKER OPS_ANALYST Maker-Checker Autoencoder MSE {ev.get('autoencoder_mse', '')} {ev.get('autoencoder_tier', '')}"
    ]

    api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    provider = os.getenv("FINOPS_LLM_PROVIDER", "auto").strip().lower()
    model_name = os.getenv("FINOPS_ANTHROPIC_MODEL", "claude-opus-4-1-20250805").strip()
    thinking_budget = int(os.getenv("FINOPS_ANTHROPIC_THINKING_BUDGET", "2048"))

    summary = deterministic_summary
    llm_mode = "offline-deterministic"
    thinking_used = False

    if api_key and provider in {"auto", "anthropic"}:
        claude_text, used_thinking, fallback_reason = _call_anthropic_grounded(
            api_key=api_key,
            model_name=model_name,
            thinking_budget=thinking_budget,
            ev=ev,
            hits=hits,
            cited=cited,
            action=action,
            requires_checker=requires_checker,
            http_client=state.get("http_client"),
        )
        if claude_text is not None:
            claude_faith = compute_faithfulness(claude_text, evidence_pool)
            if claude_faith >= 0.30:
                summary = claude_text
                thinking_used = used_thinking
                llm_mode = f"anthropic:{model_name}{'+thinking' if used_thinking else ''}"
                checks.append(
                    {
                        "check": "LLM_GROUNDING_GATE",
                        "passed": True,
                        "detail": f"Claude citations verified against SOP pool (faithfulness={claude_faith:.4f})",
                    }
                )
            else:
                checks.append(
                    {
                        "check": "LLM_GROUNDING_GATE",
                        "passed": False,
                        "detail": f"Low LLM faithfulness ({claude_faith:.4f}); reverted to deterministic SOP brief",
                    }
                )
        else:
            checks.append(
                {
                    "check": "LLM_GROUNDING_GATE",
                    "passed": True,
                    "detail": f"Deterministic SOP fallback ({fallback_reason})",
                }
            )

    faith = compute_faithfulness(summary, evidence_pool)
    trace.append(
        {
            "agent": "SynthesisVerifierAgent",
            "status": "COMPLETED",
            "summary": f"Generated policy-cited brief (faithfulness={faith:.4f}, mode={llm_mode}, thinking={thinking_used})",
        }
    )
    return {
        "root_cause_summary": summary,
        "faithfulness_score": faith,
        "guardrail_checks": checks,
        "llm_mode": llm_mode,
        "thinking_used": thinking_used,
        "agent_trace": trace,
    }


def build_investigator_graph():
    graph = StateGraph(AgentGraphState)
    graph.add_node("evidence_collector", _evidence_collector_node)
    graph.add_node("policy_rag", _policy_rag_node)
    graph.add_node("critic_guardrail", _critic_guardrail_node)
    graph.add_node("synthesizer", _synthesis_node)

    graph.add_edge(START, "evidence_collector")
    graph.add_edge("evidence_collector", "policy_rag")
    graph.add_edge("policy_rag", "critic_guardrail")
    graph.add_edge("critic_guardrail", "synthesizer")
    graph.add_edge("synthesizer", END)
    return graph.compile()


class LangGraphBreakInvestigator:
    """Runs the compiled LangGraph multi-agent break investigation pipeline."""

    def __init__(
        self,
        policies_dir,
        anomaly_scorer: ReconciliationAnomalyScorer | None = None,
        http_client: httpx.Client | None = None,
    ) -> None:
        self.rag = CustodianPolicyRag(policies_dir)
        self.anomaly_scorer = anomaly_scorer
        self.http_client = http_client
        self.graph = build_investigator_graph()

    def investigate(self, req: InvestigationRequest) -> InvestigationResult:
        out = self.graph.invoke(
            {
                "req": req,
                "rag": self.rag,
                "scorer": self.anomaly_scorer,
                "http_client": self.http_client,
                "agent_trace": [],
            }
        )
        hits = [
            {k: v for k, v in item.items() if k != "full_text"}
            for item in out.get("policy_hits", [])
        ]
        return InvestigationResult(
            case_code=req.case_code,
            blocked_by_guardrail=bool(out.get("blocked", False)),
            root_cause_summary=out["root_cause_summary"],
            recommended_action=out["recommended_action"],
            requires_checker_approval=bool(out.get("requires_checker_approval", True)),
            faithfulness_score=float(out.get("faithfulness_score", 1.0)),
            cited_policies=list(out.get("cited_policies", [])),
            evidence_snippets=hits,
            agent_trace=list(out.get("agent_trace", [])),
            guardrail_checks=list(out.get("guardrail_checks", [])),
            llm_mode=str(out.get("llm_mode", "offline-deterministic")),
            anomaly_score=out.get("anomaly_score"),
            anomaly_tier=out.get("anomaly_tier"),
            thinking_used=bool(out.get("thinking_used", False)),
        )
