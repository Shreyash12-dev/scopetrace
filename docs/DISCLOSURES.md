# Disclosures

Team **Midnight Cyphers** — JSPM Rajarshi Shahu College of Engineering (HackTheFuture).

## Libraries & Frameworks
- Next.js `16.5.3`, React `19.3.1`, TypeScript `5`, Tailwind CSS `4.3.3` (MIT)
- `@google/genai` (Apache 2.0) — server-side Gemini API structured output
- `zod` (MIT) — schema validation
- `idb` (ISC) — IndexedDB local storage
- `three`, `@react-three/fiber` (MIT) — landing-page-only 3D scene
- `lucide-react` (ISC) — UI icons
- `vitest` (MIT), `@playwright/test` (Apache 2.0) — testing

## Environment & Privacy
- `GEMINI_API_KEY` stays strictly server-side in `.env.local` (gitignored via `.env*`).
- Projects and version history are stored locally in IndexedDB.
- Users preview redacted text before anything is sent to the server and can delete projects at any time.

## External Services & Reused Material
- Google Gemini API (key supplied via `.env.local`).
- Next.js starter template (`create-next-app`, initial commit `65f9e7a`).
- Fictional workshop example from the Round 1 deck and 12 paired test cases in `tests/fixtures/scope-pairs.json`.
- AI coding assistance was used during development under team review.
