# ScopeTrace judge walkthrough

Open [the demo](http://127.0.0.1:3000/demo) directly (optional judge walkthrough alongside the 5 core linked pages). It uses fictional data and runs the local rules in the browser. It creates a new browser project only when you select **Save demo & review changes**.

## Thirty-second pitch

**0–8 seconds** — “We quoted a registration form. Staff decide who gets a seat. The client asks to change two words to ‘Seat confirmed’. When does that promise take effect?”

**8–18 seconds** — Switch between **Staff approval** and **Instant booking**. “After staff review, the existing process still works. At submission, the site needs live capacity checks and a plan for two people claiming the last seat.”

**18–30 seconds** — Choose **Save demo & review changes**, then **Quote separately**. “We can send an estimate without changing the original launch. The 15 March date and staff approval stay in version one.”

Open **Brief** to download the versioned Markdown file. Print also supports Save as PDF in browsers with that option.

## Evidence and limits

The production server's local engine caught 6 of 6 conflicts and flagged 0 of 6 compatible replies on the supplied fictional cases. These are regression examples used in development. Do not claim independent accuracy or superiority to Gemini.

With the app running, use `node scripts/benchmark.mjs` to reproduce the local results. To compare the same 12 replies on the same configured Gemini model, run `node scripts/benchmark.mjs --gemini` after setting GEMINI_API_KEY in the server's ignored .env.local and restarting it. This sends fictional inputs to Gemini and may incur charges. Both arms share locally extracted prior decisions. This measures follow-up classification only. The script stops if the server falls back to local rules or switches models.

## Pilot protocol

Ask four volunteers for consent. Use fictional examples only. Have two start with a regular chat workflow and two start with ScopeTrace. Switch workflows for the second matched task. Ask each participant to identify what changed, draft a reply and preserve an agreed deadline. Record elapsed time, missed changes, false alarms and whether the original checklist survived. Save feedback without personal identifiers.

| Participant | First workflow | Chat time | ScopeTrace time | Misses and false alarms per workflow | Scope preserved | Notes |
|---|---|---|---|---|---|---|
| A | Chat | | | | | |
| B | ScopeTrace | | | | | |
| C | Chat | | | | | |
| D | ScopeTrace | | | | | |
