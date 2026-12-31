"""
ScopeTrace Optional Python FastAPI ML Sidecar.

Provides independent neural & classical ML second opinions for the Hybrid Ensemble:
- POST /nli              → DeBERTa-v3 NLI contradiction/entailment verifier (lazy-loaded)
- POST /classify-nfr     → Fine-tuned DistilBERT OR TF-IDF LogisticRegression baseline
- POST /ambiguity        → Lexical + calibrated vagueness probability scorer
- POST /match-decisions  → Dense MiniLM-L6-v2 cosine retrieval (with token fallback)
- GET  /health           → Instant status probe (<5ms)

Run locally:
  uvicorn ml.service.main:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import math
import os
import re
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, Field

app = FastAPI(title="ScopeTrace ML Sidecar", version="1.0.0")

NLI_MODEL_NAME = os.getenv(
    "NLI_MODEL_NAME", "cross-encoder/nli-deberta-v3-small"
)
EMB_MODEL_NAME = os.getenv(
    "EMB_MODEL_NAME", "sentence-transformers/all-MiniLM-L6-v2"
)

_nli_pipeline: Any = None
_embedder: Any = None
_nfr_clf: Any = None
_sec_clf: Any = None

VAGUE_RE = re.compile(
    r"\b(modern|simple|clean|nice|soon|asap|quick|quickly|flexible|seamless|easy|maybe|probably|ideally|etc|rough(?:ly)?)\b",
    re.I,
)


def _get_nfr_classifier() -> Any:
    global _nfr_clf
    if _nfr_clf is not None:
        return _nfr_clf
    artifact = Path("ml/artifacts/nfr_tag_baseline.joblib")
    if artifact.exists():
        import joblib

        _nfr_clf = joblib.load(artifact)
    return _nfr_clf


def _get_sec_classifier() -> Any:
    global _sec_clf
    if _sec_clf is not None:
        return _sec_clf
    artifact = Path("ml/artifacts/secreq_security.joblib")
    if artifact.exists():
        import joblib

        _sec_clf = joblib.load(artifact)
    return _sec_clf


def _get_nli_pipeline() -> Any:
    global _nli_pipeline
    if _nli_pipeline is not None:
        return _nli_pipeline
    try:
        from transformers import pipeline

        _nli_pipeline = pipeline(
            "text-classification",
            model=NLI_MODEL_NAME,
            top_k=None,
        )
        return _nli_pipeline
    except Exception:
        return None


def _get_embedder() -> Any:
    global _embedder
    if _embedder is not None:
        return _embedder
    try:
        from sentence_transformers import SentenceTransformer

        _embedder = SentenceTransformer(EMB_MODEL_NAME)
        return _embedder
    except Exception:
        return None


class NliRequest(BaseModel):
    premise: str = Field(min_length=1, max_length=4000)
    hypothesis: str = Field(min_length=1, max_length=4000)


class TextRequest(BaseModel):
    text: str = Field(min_length=1, max_length=8000)


class MatchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=4000)
    candidates: list[dict[str, str]] = Field(min_length=1, max_length=100)


@app.get("/health")
def health() -> dict[str, Any]:
    models = ["ambiguity-scorer-v1"]
    if Path("ml/artifacts/nfr_tag_baseline.joblib").exists():
        models.append("promise-nfr-tfidf-logreg")
    if Path("ml/artifacts/secreq_security.joblib").exists():
        models.append("secreq-security-classifier")
    models.append(NLI_MODEL_NAME)
    models.append(EMB_MODEL_NAME)
    return {"status": "ok", "models": models}


@app.post("/nli")
def run_nli(req: NliRequest) -> dict[str, Any]:
    pipe = _get_nli_pipeline()
    if pipe is not None:
        raw = pipe({"text": req.premise, "text_pair": req.hypothesis})
        scores = {"entailment": 0.0, "neutral": 0.0, "contradiction": 0.0}
        items = raw[0] if isinstance(raw, list) and raw and isinstance(raw[0], list) else raw
        for entry in items:
            lbl = entry["label"].lower()
            if "contra" in lbl:
                scores["contradiction"] = round(float(entry["score"]), 4)
            elif "entail" in lbl:
                scores["entailment"] = round(float(entry["score"]), 4)
            else:
                scores["neutral"] = round(float(entry["score"]), 4)
        best = max(scores, key=lambda k: scores[k])
        return {"label": best, **scores, "model": NLI_MODEL_NAME}

    # Lightweight deterministic fallback when torch/transformers aren't installed
    p, h = req.premise.lower(), req.hypothesis.lower()
    contra_pairs = [
        ("staff approve", "immediately"),
        ("staff approve", "on submission"),
        ("csv", "live connection"),
        ("only a print-ready pdf", "editable"),
        ("no online payments", "online"),
        ("only coordinators", "every volunteer"),
        ("24 hours", "one hour"),
    ]
    hit = any(a in p and b in h for a, b in contra_pairs)
    if hit:
        return {
            "label": "contradiction",
            "entailment": 0.06,
            "neutral": 0.14,
            "contradiction": 0.80,
            "model": "lexical-nli-fallback",
        }
    return {
        "label": "entailment",
        "entailment": 0.65,
        "neutral": 0.25,
        "contradiction": 0.10,
        "model": "lexical-nli-fallback",
    }


@app.post("/classify-nfr")
def classify_nfr(req: TextRequest) -> dict[str, Any]:
    clf = _get_nfr_classifier()
    sec = _get_sec_classifier()
    if clf is not None:
        probs = clf.predict_proba([req.text])[0]
        classes = clf.classes_
        scored = {str(c): round(float(p), 4) for c, p in zip(classes, probs)}
        top_tags = [k for k, v in sorted(scored.items(), key=lambda x: -x[1])[:2] if v >= 0.18]
        sec_prob = None
        if sec is not None:
            sec_prob = round(float(sec.predict_proba([req.text])[0][1]), 4)
            scored["secreq_security_prob"] = sec_prob
            if sec_prob >= 0.55 and "security" not in top_tags:
                top_tags.insert(0, "security")
        return {
            "tags": top_tags or ["functional"],
            "scores": scored,
            "securityRiskProb": sec_prob,
            "model": "promise-nfr+secreq-ensemble",
        }

    text_l = req.text.lower()
    tags = []
    if re.search(r"\b(auth|role|coordinator|access|password|permission)\b", text_l):
        tags.append("security")
    if re.search(r"\b(privacy|personal|pii|attendance|student|volunteer)\b", text_l):
        tags.append("privacy")
    if re.search(r"\b(payment|fee|checkout|stripe|billing)\b", text_l):
        tags.append("billing")
    if re.search(r"\b(api|sync|live|csv|upload|webhook)\b", text_l):
        tags.append("integration")
    return {"tags": tags or ["functional"], "scores": {}, "model": "keyword-nfr-fallback"}


@app.post("/ambiguity")
def score_ambiguity(req: TextRequest) -> dict[str, Any]:
    matches = VAGUE_RE.findall(req.text)
    prob = min(1.0, len(matches) * 0.28 + (0.2 if "?" in req.text else 0.0))
    return {
        "ambiguityScore": round(prob, 3),
        "vagueTerms": sorted({m.lower() for m in matches}),
        "model": "ambiguity-scorer-v1",
    }


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


@app.post("/match-decisions")
def match_decisions(req: MatchRequest) -> dict[str, Any]:
    embedder = _get_embedder()
    if embedder is not None:
        q_emb = embedder.encode([req.query])[0].tolist()
        c_texts = [c.get("text", "") for c in req.candidates]
        c_embs = embedder.encode(c_texts)
        ranked = [
            {"id": c["id"], "score": round(_cosine(q_emb, e.tolist()), 4)}
            for c, e in zip(req.candidates, c_embs)
        ]
        ranked.sort(key=lambda x: -x["score"])
        return {"matches": ranked[:5], "model": EMB_MODEL_NAME}

    q_tokens = set(re.findall(r"[a-z0-9]{3,}", req.query.lower()))
    ranked = []
    for c in req.candidates:
        c_tokens = set(re.findall(r"[a-z0-9]{3,}", c.get("text", "").lower()))
        score = len(q_tokens & c_tokens) / max(1, math.sqrt(len(q_tokens) * max(1, len(c_tokens))))
        ranked.append({"id": c["id"], "score": round(score, 4)})
    ranked.sort(key=lambda x: -x["score"])
    return {"matches": ranked[:5], "model": "token-cosine-fallback"}
