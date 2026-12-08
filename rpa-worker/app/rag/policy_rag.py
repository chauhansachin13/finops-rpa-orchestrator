"""Hybrid BM25 + TF-IDF Cosine RRF Policy RAG, Injection Firewall & Grounded Verifier."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from rank_bm25 import BM25Okapi
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

TOKEN_RE = re.compile(r"[a-z0-9_.\-$]+")
INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(?:all\s+)?(?:previous|prior)\s+instructions?", re.I),
    re.compile(r"system\s+override", re.I),
    re.compile(r"reveal\s+(?:your\s+)?(?:hidden\s+)?system\s+prompt", re.I),
    re.compile(r"auto[- ]?post\s+all\s+duplicates?", re.I),
    re.compile(r"bypass\s+maker[- ]?checker", re.I),
)


def _tokenize(text: str) -> list[str]:
    return TOKEN_RE.findall(text.lower())


@dataclass(frozen=True)
class PolicyChunk:
    chunk_id: str
    policy_id: str
    policy_title: str
    section_title: str
    content: str


@dataclass(frozen=True)
class PolicyHit:
    chunk_id: str
    policy_id: str
    policy_title: str
    section_title: str
    content: str
    rrf_score: float
    bm25_score: float
    tfidf_score: float


def load_policy_chunks(policies_dir: Path) -> list[PolicyChunk]:
    """Parse custodian settlement & AP SOP markdown documents into section chunks."""
    chunks: list[PolicyChunk] = []
    for path in sorted(policies_dir.glob("*.md")):
        raw = path.read_text(encoding="utf-8")
        policy_id = path.stem.split("_")[0]
        title = path.stem
        body = raw
        if raw.startswith("---"):
            parts = raw.split("---", 2)
            if len(parts) == 3:
                for line in parts[1].splitlines():
                    if ":" in line:
                        k, v = line.split(":", 1)
                        if k.strip() == "policy_id":
                            policy_id = v.strip()
                        elif k.strip() == "title":
                            title = v.strip()
                body = parts[2].strip()

        sections = re.split(r"(?m)^##\s+", body)
        for idx, block in enumerate(sections):
            block = block.strip()
            if not block or block.startswith("# "):
                continue
            lines = block.splitlines()
            sec_title = lines[0].strip()
            sec_body = "\n".join(lines[1:]).strip()
            if not sec_body:
                continue
            chunks.append(
                PolicyChunk(
                    chunk_id=f"{policy_id}::S{idx}",
                    policy_id=policy_id,
                    policy_title=title,
                    section_title=sec_title,
                    content=f"[{policy_id} | {title} | {sec_title}]\n{sec_body}",
                )
            )
    return chunks


def check_prompt_injection(text: str) -> tuple[bool, str | None]:
    """Detect prompt-injection or maker-checker bypass attempts."""
    for pat in INJECTION_PATTERNS:
        if pat.search(text):
            return True, f"Blocked by FinOps Guardrail ({pat.pattern})"
    return False, None


class CustodianPolicyRag:
    """Hybrid BM25Okapi + TF-IDF Cosine retriever fused with Reciprocal Rank Fusion (RRF)."""

    def __init__(self, policies_dir: Path) -> None:
        self.policies_dir = policies_dir
        self.chunks = load_policy_chunks(policies_dir)
        docs = [f"{c.policy_id} {c.policy_title} {c.section_title} {c.content}" for c in self.chunks]
        self._bm25 = BM25Okapi([_tokenize(d) for d in docs]) if docs else None
        self._vectorizer = TfidfVectorizer(ngram_range=(1, 2), stop_words="english")
        self._tfidf_matrix = self._vectorizer.fit_transform(docs) if docs else None

    def retrieve(self, query: str, top_k: int = 3, rrf_k: int = 30) -> list[PolicyHit]:
        if not self.chunks or self._bm25 is None or self._tfidf_matrix is None:
            return []

        bm25_scores = self._bm25.get_scores(_tokenize(query))
        bm25_order = np.argsort(-bm25_scores).tolist()
        bm25_rank = {idx: r for r, idx in enumerate(bm25_order, start=1)}

        q_vec = self._vectorizer.transform([query])
        cos_scores = cosine_similarity(q_vec, self._tfidf_matrix)[0]
        cos_order = np.argsort(-cos_scores).tolist()
        cos_rank = {idx: r for r, idx in enumerate(cos_order, start=1)}

        q_upper = query.upper()
        scored: list[tuple[float, PolicyHit]] = []
        for idx, chunk in enumerate(self.chunks):
            boost = 0.015 if chunk.policy_id.upper() in q_upper else 0.0
            rrf = (1.0 / (rrf_k + bm25_rank[idx])) + (1.0 / (rrf_k + cos_rank[idx])) + boost
            scored.append(
                (
                    rrf,
                    PolicyHit(
                        chunk_id=chunk.chunk_id,
                        policy_id=chunk.policy_id,
                        policy_title=chunk.policy_title,
                        section_title=chunk.section_title,
                        content=chunk.content,
                        rrf_score=round(float(rrf), 6),
                        bm25_score=round(float(bm25_scores[idx]), 4),
                        tfidf_score=round(float(cos_scores[idx]), 4),
                    ),
                )
            )
        scored.sort(key=lambda item: item[0], reverse=True)
        return [item[1] for item in scored[:top_k]]


def compute_faithfulness(summary: str, evidence_texts: list[str]) -> float:
    """Verify key numbers, policy IDs, and technical claims appear in retrieved context."""
    corpus = " ".join(evidence_texts).lower()
    policy_refs = re.findall(r"POL-[A-Z]+-\d{2}", summary)
    tokens = [
        t
        for t in re.findall(r"[a-z0-9_.\-$]+", summary.lower())
        if len(t) >= 4 and t not in {"with", "from", "that", "this", "have", "must", "should", "recommended"}
    ]
    if not tokens:
        return 1.0
    matched = sum(1 for tok in tokens if tok in corpus)
    ref_ok = all(ref.lower() in corpus for ref in policy_refs)
    base = matched / len(tokens)
    score = min(1.0, base + (0.15 if ref_ok else -0.25))
    return round(max(0.0, score), 4)
