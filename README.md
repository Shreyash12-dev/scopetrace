# ScopeTrace — *Is that in the quote?*

**ScopeTrace** turns messy client messages into **editable, quote-verified project briefs** and catches silent scope creep when follow-up requests change who performs an action, when it happens, or what was explicitly excluded.

Built by **Team Midnight Cyphers** (JSPM Rajarshi Shahu College Of Engineering) for **HackTheFuture (BriefReady)**.

## Key Features
- **Split Review Desk (`/`):** Verbatim client source with **bi-directional quote highlighting**, status filters (`confirmed`, `exclusion`, `unclear`, `missing`), editable draft brief & checklist, and prioritized client questions with one-click copy/export (Chat, Markdown, CSV, JSON, Print).
- **Zero-Hallucination Quote & Negation Firewall:** Rejects invented quotes and unknown `decisionId`s, expands partial quotes inside negated sentences (`"No payments."` stays excluded), and downgrades vague dates (`"soon"`, `"ASAP"`).
- **Follow-Up Scope Guard:** Compares new client replies against approved decisions along `actor`, `action`, `timing`, `condition`, `polarity`, `visibility`, `deliverable_format`, and `channel`, surfacing *possible impacts* and an editable client reply with **Accept / Decline / Quote Separately** actions.
- **Privacy Firewall:** Client-side PII masking (secrets, emails, phone numbers, URLs, optional currency) with a mandatory payload preview before leaving the device, plus **Local-Only Privacy Mode**.
- **Immutable Version Ledger & Optimistic Lock:** IndexedDB snapshots with SHA-256 content hashes, audit trail, restore, and `baseVersion` lock blocking stale replies from overwriting newer edits (includes a built-in judge demo button).
- **Live Evaluation Lab (`/eval`):** Runs live benchmarks on `tests/fixtures/scope-pairs.json` (12 paired cases) with confusion matrix, Precision/Recall/F1, task recall, exclusion preservation, invented quotes, and latency charts.
- **Hybrid ML/DL/NLP Sidecar (`ml/`):** Optional FastAPI service with **DeBERTa-v3 NLI** cross-check, **TF-IDF/LogisticRegression** & **DistilBERT** FR/NFR classifiers, **MiniLM-L6-v2** retrieval, and ambiguity scoring. Gracefully degrades when offline.

## Quick Start
```bash
npm ci
cp .env.example .env.local   # optional: add GEMINI_API_KEY and/or ML_SIDECAR_URL
npm run dev
```
Open `http://localhost:3000` (and `/eval` for the live benchmark dashboard). Works out of the box in **Local-Only / Fallback Mode** without requiring an API key.

## Verification & Quality Gates
```bash
npm run lint
npm run typecheck
npm run test:unit
npm run build
```

## Optional ML Pipeline & FastAPI Sidecar
```bash
python ml/data/prepare_datasets.py
python ml/train/train_nfr_baseline.py
python -m pytest ml/tests
uvicorn ml.service.main:app --host 0.0.0.0 --port 8000
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DISCLOSURES.md](docs/DISCLOSURES.md), and [docs/TEAM.md](docs/TEAM.md).
