# Disclosures & Attribution (HackTheFuture Submission Integrity)

In compliance with General Rules 5–7 and the Submission Integrity requirement, this document discloses all frameworks, libraries, APIs, models, datasets, and AI tools used in **ScopeTrace** (Team **Midnight Cyphers** — JSPM Rajarshi Shahu College Of Engineering).

## 1. Frameworks & Open-Source Libraries
- **Next.js `16.5.3`**, **React `19.3.1`**, **TypeScript `5`**, **Tailwind CSS `4.3.3`** (MIT) — starter template created with `create-next-app` (initial commit `65f9e7a`).
- **`@google/genai`** (Apache 2.0) — official Google Gemini Interactions API SDK (server-side only).
- **`zod`** (MIT) — strict runtime schema validation for requests, AI outputs, and API responses.
- **`idb`** (ISC) — lightweight IndexedDB wrapper for local-first browser storage.
- **`lucide-react`** (ISC) — UI iconography.
- **`recharts`** (MIT) — evaluation benchmark charts in `/eval`.
- **`vitest`** (MIT) & **`@playwright/test`** (Apache 2.0) — unit, contract, and end-to-end testing.
- **Python ML Sidecar (`ml/`, optional):** `fastapi`, `uvicorn`, `scikit-learn`, `numpy`, `pandas`, `torch`, `transformers`, `onnxruntime` (all standard permissive open-source licenses).

## 2. External APIs & Pretrained Models
- **Google Gemini API** (server-side only, key supplied via `.env.local`, never committed):
  - `gemini-3.8-flash` — primary structured extraction and scope-change analysis.
  - `gemini-3.5-flash-lite` — fast mode and same-model baseline comparison in `/eval`.
- **Optional Pretrained Hugging Face Checkpoints (FastAPI ML sidecar in `ml/service/`):**
  - `MoritzLaurer/DeBERTa-v3-base-mnli-fever-anli` (or `cross-encoder/nli-deberta-v3-small`, MIT) — independent Natural Language Inference (NLI) contradiction/entailment cross-check.
  - `distilbert-base-uncased` (Apache 2.0) — fine-tuned for FR vs. NFR & security-risk classification in `ml/train/train_nfr_distilbert.py`.
  - `sentence-transformers/all-MiniLM-L6-v2` (Apache 2.0) — dense semantic retrieval for matching follow-up clauses to prior decisions.

## 3. Research Papers & Datasets
- **NaPiRE Survey** (Méndez Fernández et al., Table 10) — empirical evidence on incomplete/hidden requirements in small agile firms.
- **PROMISE_exp & tera-PROMISE NFR** (`AleksandarMitrevski/se-requirements-classification`, IEEE RE'07) — **1,008 deduplicated real labeled software requirements** used to train our 5-fold CV FR/NFR (`macro-F1 0.8891`, `ROC-AUC 0.9587`) and 8-class NFR risk tagger (`weighted-F1 0.8237`).
- **SecReq** (Zenodo `10.5281/zenodo.4530182`, GPS + CPN + ePurse) — **444 deduplicated expert-labeled industrial security requirements** used to train our Security Risk Detector (`macro-F1 0.8422`, `ROC-AUC 0.9317`).
- **SWE-Clar** (`github.com/upwork/SWE-Clar`, `arXiv:2610.31854`) — 12 real Upwork greenfield tasks (`request.md` + hidden `requirement_units.yaml`) loaded directly into `/eval` for real-world elicitation evaluation.
- **ContractNLI** (`github.com/stanfordnlp/contract-nli`) — referenced for evidence-grounded NLI contradiction framing.
- **PURE** (Ferrari, Spagnolo & Gnesi, ISTI-CNR, IEEE RE'17, Zenodo `10.5281/zenodo.1414117`) — 79 public SRS documents (~34,268 sentences) referenced for requirement structure.
- **2023–2026 Research Papers Informing v1.0 Architecture:** ClarifyGPT (`arXiv:2310.10996`), Orchid (`arXiv:2604.21505` / `2609.11405`), ClarifyCodeBench (2026, TKQR/ORA), Multi-Agent Debate for Ambiguity (`arXiv:2507.12370`), LLMs for RE SLR (`arXiv:2509.11446`), Cross-Task RE Eval (`arXiv:2608.21531`), MiniCheck (2024), FActScore / VeriFastScore (2024–2025), and ALCE.
- **Synthetic Fixtures (`tests/fixtures/scope-pairs.json`, `ml/data/scope-gold-v2.jsonl`)** — fictional project exchanges created specifically for testing ScopeTrace; **never served as canned API responses for user inputs**.

## 4. Privacy & Data Handling
- No real client private data is committed or used in automated tests.
- All user briefs and version histories stay locally in the browser's IndexedDB unless the user explicitly sends a review request to `/api/review`.
- Before egress, the **Privacy Firewall** redacts PII (emails, phone numbers, URLs, API keys, currency figures) and displays the exact outgoing payload for user review.
- Users can export all local data or permanently delete projects at any time.

## 5. AI-Assisted Development Disclosure
- AI coding assistance was used to accelerate scaffolding, test generation, code review, and documentation under team supervision. All architecture choices, verification logic, contracts, prompts, and test results are reviewed and verified by the team.
