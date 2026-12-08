"""Data Quality Contract Validator & Salted SHA-256 PII/PCI Governance Engine."""

from __future__ import annotations

import hashlib
import os
import re
from typing import Any

from app.schemas import FeedItemInput

VALID_CURRENCIES: set[str] = {"USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "SGD", "INR"}
PII_SALT: str = os.getenv("FINOPS_PII_SALT", "finops-rpa-orchestrator-pii-salt-v2")

SSN_RE = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
CARD_RE = re.compile(r"(?<!\d)(?:\d[ -]?){13,18}\d(?!\d)")


def luhn_check(raw: str) -> bool:
    """Validate 13-19 digit candidate via Luhn mod-10 checksum."""
    digits = re.sub(r"\D", "", raw)
    if not (13 <= len(digits) <= 19) or len(set(digits)) == 1:
        return False
    total = 0
    for idx, ch in enumerate(reversed(digits)):
        val = int(ch)
        if idx % 2 == 1:
            val *= 2
            if val > 9:
                val -= 9
        total += val
    return total % 10 == 0


def mask_pii_text(text: str | None) -> tuple[str, dict[str, int]]:
    """Mask accidental SSN, Luhn-valid PCI PAN, and email tokens in remittance/note fields."""
    counts = {"SSN": 0, "PCI_CARD": 0, "EMAIL": 0}
    if not text:
        return "", counts

    def _tok(val: str, kind: str) -> str:
        digest = hashlib.sha256(f"{PII_SALT}:{kind}:{val}".encode()).hexdigest()[:10]
        return f"[MASKED:{kind}:{digest}]"

    masked = SSN_RE.sub(lambda m: (counts.__setitem__("SSN", counts["SSN"] + 1) or _tok(m.group(0), "SSN")), text)

    def _card_sub(m: re.Match[str]) -> str:
        raw = m.group(0)
        if luhn_check(raw):
            counts["PCI_CARD"] += 1
            return _tok(re.sub(r"\D", "", raw), "PCI_CARD")
        return raw

    masked = CARD_RE.sub(_card_sub, masked)
    masked = EMAIL_RE.sub(
        lambda m: (counts.__setitem__("EMAIL", counts["EMAIL"] + 1) or _tok(m.group(0).lower(), "EMAIL")),
        masked,
    )
    return masked, counts


def validate_feed_dq_contract(item: FeedItemInput) -> tuple[bool, list[str]]:
    """Evaluate declarative Data Quality rules on an incoming settlement feed record."""
    violations: list[str] = []
    if not item.feed_ref.strip() or not item.account_id.strip() or not item.counterparty.strip():
        violations.append("DQ_NOT_NULL_REQUIRED_KEYS")
    if item.currency.strip().upper() not in VALID_CURRENCIES:
        violations.append("DQ_VALID_ISO_CURRENCY")
    if item.amount <= 0 or item.amount > 5_000_000_000.0:
        violations.append("DQ_POSITIVE_BOUNDED_AMOUNT")
    if item.fx_rate_to_usd <= 0:
        violations.append("DQ_POSITIVE_FX_RATE")
    return len(violations) == 0, violations


def summarize_batch_dq(items: list[FeedItemInput]) -> dict[str, Any]:
    """Run DQ & PII governance audit across an entire incoming batch."""
    passed = 0
    failed = 0
    violation_counts: dict[str, int] = {}
    pii_totals = {"SSN": 0, "PCI_CARD": 0, "EMAIL": 0}

    for item in items:
        ok, vios = validate_feed_dq_contract(item)
        if ok:
            passed += 1
        else:
            failed += 1
            for v in vios:
                violation_counts[v] = violation_counts.get(v, 0) + 1
        _, cp_pii = mask_pii_text(item.counterparty)
        for k, val in cp_pii.items():
            pii_totals[k] += val

    return {
        "total_checked": len(items),
        "dq_passed": passed,
        "dq_quarantined": failed,
        "violation_breakdown": violation_counts,
        "pii_masked_counts": pii_totals,
    }
