# ScopeTrace

**Team Midnight Cyphers** — JSPM Rajarshi Shahu College of Engineering (HackTheFuture / BriefReady)

ScopeTrace turns a pasted client project request into an editable brief backed by exact source quotes, prioritised client questions, and change-impact review when later replies shift the work.

## Pages (5 Core Pages + Optional Judge Demo)
1. `/` — **Landing** (cream, deep green & rust paper-craft Three.js / React Three Fiber scroll story, loaded only on `/`, with skip-to-app link, static SVG fallback, `webglcontextlost` recovery, and `prefers-reduced-motion` support)
2. `/projects` — **Projects** (saved local IndexedDB list with URL-persisted search/sort, paste new request, privacy preview & PII masking, delete project, and one-click retry with local rules on provider errors)
3. `/projects/[id]/brief` — **Brief** (original message beside source-checked `Confirmed`/`Unclear`/`Missing` labels, vague-word flags, editable brief & checklist confirmed-only / rest `"To be confirmed"`, readiness score with **example weights** and critical-conflict approval block, copy/print)
4. `/projects/[id]/questions` — **Questions** (short, prioritised, copyable client questions + paste client replies with approved-decision picker)
5. `/projects/[id]/changes` — **Changes** (old & new quotes side by side, `compatible` / `clarify` / `conflict` verdicts, single-decision and **Check all** multi-decision scans, change impact preview, accept/decline/quote separately, editable draft reply, immutable version history blocking stale replies)

- `/demo` *(optional)* — **Judge Walkthrough** (standalone, zero-save local-rules demo on fictional workshop data; never counts toward saved projects until explicitly saved)

## Three Named Improvements
1. **Change impact check** with old and new quotes side by side
2. **Source-quote verification** on every `Confirmed` and `Unclear` item (plus enclosing-sentence negation guard so exclusions like `"No payments."` cannot invert)
3. **Version history that blocks stale replies** (atomic IndexedDB `readwrite` transaction locking `baseVersion` across open tabs)

## Architecture
- **Frontend:** Next.js `16.5.3` (App Router, Turbopack), React `19.3.1`, TypeScript `5`, Tailwind CSS `4.3.3`, `lucide-react`, `Newsreader` (serif headings) + `Inter` (sans body) + `Geist Mono` (verbatim quotes).
- **3D Landing Only (`/`):** `three` + `@react-three/fiber` loaded via `next/dynamic(..., { ssr: false })` with locally generated procedural `128×128` paper grain and message canvas textures (zero external image downloads). Verified absent from `/projects/**` bundles.
- **API & Validation:** `POST /api/review` and `GET /api/health` (`Cache-Control: no-store`) with `zod ^4.6.7`, 64 KiB UTF-8 body cap / 6,000-unit message cap (`413`), sliding-window rate limiter (`10 Gemini req/min`, `30 local req/min`, `429` + `Retry-After`), security headers (`nosniff`, `no-referrer`, `DENY`), and server-only `GEMINI_API_KEY`.
- **AI & Prompt Layer:** Google Gemini `models.generateContent` (`@google/genai ^3.12.0`, server-side only, default `gemini-3.5-flash-lite`) using `src/lib/ai/{index,initial,followup}.ts` (`systemInstruction` separated from JSON-serialized `contents`) + runtime verification in `src/lib/server/verify-review.ts` + explicit client-side local rules (`src/lib/request-review.ts` when `local_only` is chosen).
- **Storage:** Client-side IndexedDB via `idb ^8.0.4` (no server database required).

## AI Tools, Libraries & Disclosures
- Open-source libraries: Next.js, React, TypeScript, Tailwind CSS, `@google/genai`, `zod`, `idb`, `three`, `@react-three/fiber`, `lucide-react`, `vitest`, `@playwright/test`.
- AI coding assistance was used during development under team review. Full disclosures are in [docs/DISCLOSURES.md](docs/DISCLOSURES.md).
- Sample workshop content and `tests/fixtures/scope-pairs.json` are fictional examples, never served as canned API responses.

## Local Setup
```bash
npm ci
cp .env.example .env.local   # add GEMINI_API_KEY (gitignored, server-only)
npm run dev
```
Open `http://localhost:3000`. Works in local rule fallback mode without an API key.

## Real Test Results (Executed Locally on `feat/scopetrace-5page`)
| Check | Real Result |
| --- | --- |
| `vitest run` (5 files) | **64 / 64 passed, 0 skipped, 0 failed** (1.43s) — includes Shikha's `initial.test.ts` (28), `followup.test.ts` (16), `scopetrace.test.ts` (9, incl. 12-case `scope-pairs.json`), `edge-cases.test.ts` (9), `examples.test.ts` (2). |
| `next typegen && tsc --noEmit` | **Exit 0** (0 errors) |
| `eslint .` | **Exit 0** (0 errors, 0 warnings) |
| `next build` (Next.js `16.5.3`) | **Exit 0** (compiled in 1.38s; exact 5 routes + `/api/health`, `/api/review`) |
| **Live Gemini evaluation (`gemini-3.5-flash-lite`, [docs/ai-evaluation.md](docs/ai-evaluation.md))** | **Baseline:** `6/6` conflicts, `0/6` false alarms, `0` bad quotes (`4,472ms` avg). **Specialised (`followup.ts`):** `6/6` conflicts, `0/6` false alarms, `0` bad quotes (`4,248ms` avg, consistently conditional `possibleImpact`). **Unseen poster initial request (`initial.ts`):** `4` findings, `1` deadline question, `0` bad quotes, `0` invented tasks. |
| **Playwright E2E + 12-edit integrity + a11y (`tests/e2e/`)** | **25 / 25 passed** (1.5m) across **Chrome, Edge, Mobile Chrome (Pixel 5), Firefox 162.0.1, and WebKit** — includes **12 consecutive manual edits surviving reload + stale overwrite block**, keyboard `Tab` focus ring, `html[lang]`, single `h1`, labeled inputs, named buttons, zero horizontal overflow, 3D bundle isolation, two-open-tabs stale lock, live Gemini `/questions` → `/changes` flow, and API 502 draft preservation. |
| **HTTP load & security test** (`next start`, `engineMode: "local_only"` fallback — **not** live Gemini) | **40 requests:** `30` × `200 OK`, `10` × `429 Rate Limited`, `0` other errors; `p50=188ms`, `p95=329ms`, `max=333ms`. Oversized UTF-8 Hindi body (30 KB) → `413`. Headers: `nosniff`, `no-referrer`, `DENY`. |
| **Git history secret scan** | **0** `.env` files, **0** `node_modules/`, **0** real API keys in any tracked file or commit (`.env.local` is strictly gitignored). |

## Honest Limitations & Not Yet Tested
- **`gemini-3.8-flash` / `gemini-3.6-flash` timed out** on the supplied key during probing; server default is now **`gemini-3.5-flash-lite`**.
- **6 clean pairs don't differentiate Baseline vs. Specialised accuracy** (both scored `12/12`); harder ambiguous/label-only cases are still needed to stress-test the `clarify` verdict.
- **Load test used `engineMode: "local_only"`** (deterministic local fallback), not live Gemini quota throughput.
- **Real 4-freelancer usability pilot, native macOS Safari, physical low-end phone 3D FPS, and live Vercel deployment check:** Not yet run / `To be confirmed`.
- **3D landing bundle size:** Isolated strictly to `/`, dynamic chunk is ~914 KB uncompressed (`three` + `@react-three/fiber`); benchmark on low-end phones before final submission.
- **Single-instance rate limiter:** In-memory sliding window resets across serverless cold starts/regions.
