# ScopeTrace

**Team Midnight Cyphers** — JSPM Rajarshi Shahu College of Engineering (HackTheFuture / BriefReady)

ScopeTrace turns a pasted client project request into an editable brief backed by exact source quotes, prioritised client questions, and change-impact review when later replies shift the work.

## Pages (5 Total)
1. `/` — **Landing** (greybox Three.js / React Three Fiber scroll story, loaded only on `/`, with skip-to-app link, still-image fallback, and `prefers-reduced-motion` support)
2. `/projects` — **Projects** (saved local list, paste new request, privacy preview)
3. `/projects/[id]/brief` — **Brief** (original message beside source-checked labels, editable brief & checklist, readiness score with example weights)
4. `/projects/[id]/questions` — **Questions** (short, prioritised, copyable questions + paste client replies)
5. `/projects/[id]/changes` — **Changes** (old & new quotes side by side, change impact preview, accept/decline/quote separately, draft reply, version history blocking stale replies)

## Three Named Improvements
1. Change impact check with old and new quotes side by side
2. Source-quote verification on every `Confirmed` and `Unclear` item
3. Version history that blocks stale replies

## Local Setup
```bash
npm ci
cp .env.example .env.local   # add GEMINI_API_KEY (never committed)
npm run dev
```

## Checks
```bash
npm run lint
npm run typecheck
npm run test:unit
npm run build
```

See [docs/DISCLOSURES.md](docs/DISCLOSURES.md) for licences and disclosures.
