---
policy_id: POL-DUP-04
title: Duplicate Transmission Hold & High-Value Dead-Letter Controls
owner: Custody Risk & Production Operations
effective_date: 2026-01-01
---

# POL-DUP-04: Duplicate Transmission Hold & High-Value Dead-Letter Controls

## 1. Zero Auto-Posting for Duplicate References
- Any feed item with `seen_duplicate_count > 1` (`DUPLICATE_ENTRY`) MUST NEVER be auto-posted or auto-settled by an AI agent or RPA rule.
- It must be routed immediately to **`HITL_REQUIRED`** (`RULE_DUPLICATE_INVOICE_OR_REF`) so an operator dismisses the duplicate or links the split settlement.

## 2. Unmapped Orphan Breaks & Dead-Letter Queue (DLQ)
- Unmapped orphan feeds (`ledger_match == null`) with `usd_equivalent >= $100,000.00` MUST route immediately to **`DEAD_LETTER`** (`RULE_UNMAPPED_HIGH_VALUE_ORPHAN`) for schema/reference enrichment and DLQ replay.
- `CRITICAL_BREAK` cases (`bps_variance > 50 bps` or unmapped high-value breaks) cannot be auto-posted without explicit human approval and audit-trail logging.
- All PII/PCI tokens (SSN, Luhn-valid card numbers, emails) detected in free-text remittance memos must be masked via salted SHA-256 tokenization prior to LLM or log emission.
