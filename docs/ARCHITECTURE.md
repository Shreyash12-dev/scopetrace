# ScopeTrace Architecture & Engineering Notes

## Overview
ScopeTrace (*"Is that in the quote?"*) is a **local-first, hybrid Neuro-Symbolic + ML/DL/NLP** project brief review and scope-conflict guard built with **Next.js 16.5.3**, **React 19**, **Zod v4**, **IndexedDB (`idb`)**, **Google Gemini 3.x Interactions API (`@google/genai`)**, and an **optional Python FastAPI ML sidecar** (`ml/service/main.py`).

## Layered Pipeline
1. **Browser Privacy Firewall (`src/lib/nlp/privacy.ts`)**: Masks secrets, emails, phone numbers, URLs, and optional currency values locally. Displays the exact outgoing payload for user approval before egress and restores tokens strictly inside the browser.
2. **Local NLP Engine (`src/lib/nlp/`)**: Preserves exact UTF-16 clause spans (`clauses.ts`), scores vagueness/hedging, detects negations and restrictions (`signals.ts`), and provides a zero-egress Local-Only review engine (`heuristic.ts`).
3. **Server Orchestrator (`src/app/api/review/route.ts`)**: Validates payloads with Zod, enforces a sliding-window rate limit and 24 KB payload cap, calls Gemini 3.8 Flash (or 3.5 Flash-Lite baseline), and optionally queries the FastAPI ML sidecar (`ML_SIDECAR_URL`) with graceful fallback.
4. **Zero-Hallucination Verification Firewall (`src/lib/server/verify.ts`)**:
   - Rejects any non-verbatim quote not found inside its cited message.
   - Expands partial quotes inside negated sentences (`"payments"` inside `"No payments."`) so exclusions can never flip into deliverables.
   - Rejects unknown `decisionId` targets on questions and conflicts.
   - Downgrades vague dates (`"soon"`, `"ASAP"`) to `unclear`.
   - Restricts checklists strictly to `confirmed` deliverables.
5. **Hybrid Conflict Engine (`src/lib/server/diff.ts`)**: Combines structured `actor × action × timing × condition × polarity` triple diffing, Gemini semantic extraction, and optional DeBERTa-v3 NLI contradiction/entailment scoring. When engines disagree, ScopeTrace escalates to `disagree_review` for human confirmation.
6. **Immutable Version Store (`src/lib/storage/db.ts`)**: Stores projects, SHA-256-hashed versions, separate quote queues, and decision audit events in IndexedDB. Optimistic concurrency (`baseVersion`) blocks stale replies from overwriting newer edits.
7. **Live Evaluation Lab (`/eval`)**: Runs live ablation benchmarks over `tests/fixtures/scope-pairs.json` (Local Rules vs. Gemini Baseline vs. Hybrid Ensemble), reporting confusion matrix, Precision, Recall, F1, false alarms, exclusion preservation, task recall, latency, and invented quote count.

## Optional Python ML/DL Pipeline (`ml/`)
- `ml/data/prepare_datasets.py`: Normalizes seed FR/NFR samples and flattens `scope-pairs.json` into NLI pairs; supports external **PROMISE / PURE / SecReq / SWE-Clar** corpora dropped into `ml/data/raw/`.
- `ml/train/train_nfr_baseline.py`: Trains TF-IDF bigram + Logistic Regression baseline (`fr_nfr_baseline.joblib`, `nfr_tag_baseline.joblib`) with stratified CV metrics.
- `ml/train/train_nfr_distilbert.py`: GPU/FP16 fine-tuning script for `distilbert-base-uncased` sized for 4 GB VRAM (GTX 1650).
- `ml/service/main.py`: FastAPI microservice serving `/health`, `/nli` (`cross-encoder/nli-deberta-v3-small`), `/classify-nfr`, `/ambiguity`, and `/match-decisions` (`all-MiniLM-L6-v2`).
- `ml/service/Dockerfile`: Ready for Hugging Face Spaces, Render, or Railway.

## Environment Variables
| Variable | Scope | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Server only (`.env.local`) | Enables live Gemini 3.x Interactions API calls |
| `GEMINI_MODEL` | Server only (optional) | Overrides default `gemini-3.8-flash` |
| `ML_SIDECAR_URL` | Server only (optional) | Base URL of FastAPI ML sidecar (e.g. `http://localhost:8000`) |
