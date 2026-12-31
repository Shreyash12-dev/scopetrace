# ScopeTrace

**Team Midnight Cyphers** — JSPM Rajarshi Shahu College of Engineering (HackTheFuture / BriefReady)

ScopeTrace turns a pasted client project request into an editable brief backed by exact source quotes, prioritised client questions, and change-impact review when later replies shift the work.

## Pages (5 Total)
1. `/` — **Landing** (cream, deep green & rust paper-craft Three.js / React Three Fiber scroll story, loaded only on `/`, with skip-to-app link, static SVG fallback, and `prefers-reduced-motion` support)
2. `/projects` — **Projects** (saved local IndexedDB list, paste new request, privacy preview & PII masking, delete project)
3. `/projects/[id]/brief` — **Brief** (original message beside source-checked `Confirmed`/`Unclear`/`Missing` labels, vague-word flags, editable brief & checklist confirmed-only / rest `"To be confirmed"`, readiness score with **example weights** and critical-conflict approval block, copy/print)
4. `/projects/[id]/questions` — **Questions** (short, prioritised, copyable client questions + paste client replies with approved-decision picker)
5. `/projects/[id]/changes` — **Changes** (old & new quotes side by side, `compatible` / `clarify` / `conflict` verdicts, change impact preview, accept/decline/quote separately, editable draft reply, immutable version history blocking stale replies)

## Three Named Improvements
1. **Change impact check** with old and new quotes side by side
2. **Source-quote verification** on every `Confirmed` and `Unclear` item (plus enclosing-sentence negation guard so exclusions like `"No payments."` cannot invert)
3. **Version history that blocks stale replies** (atomic IndexedDB `readwrite` transaction locking `baseVersion` across open tabs)

## Architecture
- **Frontend:** Next.js `16.5.3` (App Router, Turbopack), React `19.3.1`, TypeScript `5`, Tailwind CSS `4.3.3`, `lucide-react`, `Newsreader` (serif headings) + `Inter` (sans body) + `Geist Mono` (verbatim quotes).
- **3D Landing Only (`/`):** `three` + `@react-three/fiber` loaded via `next/dynamic(..., { ssr: false })` with locally generated procedural `128×128` paper grain and message canvas textures (zero external image downloads). Verified absent from `/projects/**` bundles.
- **API & Validation:** `POST /api/review` and `GET /api/health` with `zod ^4.6.7`, 24 KB UTF-8 body cap (`413`), sliding-window rate limiter (`30 req/min`, `429`), security headers (`nosniff`, `no-referrer`, `DENY`), and server-only `GEMINI_API_KEY`.
- **AI & Prompt Layer:** Google Gemini Interactions API (`@google/genai ^3.12.0`, server-side only) using Shikha's hardened `src/lib/ai/{index,initial,followup}.ts` (`system_instruction` separated from JSON-serialized `contents`) + runtime verification in `src/lib/server/verify.ts` + deterministic local fallback when `GEMINI_API_KEY` is absent.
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
| `vitest run` (5 files) | **64 / 64 passed, 0 skipped, 0 failed** (1.43s) — includes Shikha's `initial.test.ts` (28), `followup.test.ts` (16), `scopetrace.test.ts` (9, incl. 12-case `scope-pairs.json`), `edge-cases.test.ts` (9, incl. empty, >12 KB, mixed Hindi/English/emoji, prompt injection, invalid AI output, 12/12 manual edits preserved, stale lock), `examples.test.ts` (2). |
| `next typegen && tsc --noEmit` | **Exit 0** (0 errors) |
| `eslint .` | **Exit 0** (0 errors, 0 warnings) |
| `next build` (Next.js `16.5.3`) | **Exit 0** (compiled in 1.24s; exact 5 routes + `/api/health`, `/api/review`) |
| Playwright E2E (`tests/e2e/scopetrace.spec.ts`) | **12 / 12 passed** across **Chrome, Edge, Mobile Chrome (Pixel 5), and WebKit** (34.1s) — covers landing skip link, reduced motion, Confirmed/Unclear/Missing rooms, scene jumping, zero overflow, 3D bundle isolation, edit/reload persistence, **two open tabs stale overwrite block**, questions → changes flow, stale reply lock, project deletion, and API 502 draft preservation. |
| HTTP load & security test (`next start`, 2 waves × 20 concurrent) | **40 requests:** `30` × `200 OK`, `10` × `429 Rate Limited`, `0` other errors; latency `p50=188ms`, `p95=329ms`, `max=333ms`. Oversized UTF-8 Hindi body (30 KB) → `413`. Headers verified: `nosniff`, `no-referrer`, `DENY`. |
| Git history secret scan | **0** `.env` files, **0** `node_modules/`, **0** real API keys in tracked files or history (only fake test string `AIzaSyFakeKey12345678901234567` in `tests/unit/scopetrace.test.ts` and the redaction regex in `src/lib/nlp/privacy.ts`). |

## Honest Limitations & Not Yet Tested
- **Firefox (`firefox-1555` binary mismatch):** Timed out finding `Skip to app` during Playwright run; needs a matching current Playwright Firefox binary (`npx playwright install firefox`) to verify reliably.
- **Live Gemini API accuracy & plain-prompt comparison (`docs/ai-evaluation.md`):** **NOT RUN** — waiting for `GEMINI_API_KEY` in `.env.local` (all 12 live cases remain marked `NOT RUN`).
- **Real 4-freelancer usability pilot, native macOS Safari, low-end physical phone 3D FPS, and live Vercel URL:** Not yet run / `To be confirmed`.
- **3D landing bundle size:** Isolated strictly to `/`, dynamic chunk is ~914 KB uncompressed (`three` + `@react-three/fiber`); benchmark on low-end phones before final submission.
- **Single-instance rate limiter:** In-memory sliding window resets across serverless cold starts/regions.
- **Follow-up decision selection:** Compares one selected approved decision per call (selectable via dropdown on `/questions` and `/changes`).
