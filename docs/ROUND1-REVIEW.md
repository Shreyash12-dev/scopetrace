# ScopeTrace Round 1 review

Reviewed the eight PDFs in the [team folder](https://drive.google.com/drive/folders/1xo0P5GVsOuOGo4rUoO1gAWSE7fKpnX0i). The four copies of the 12-slide pitch have identical SHA-256 hashes. The other four PDFs describe separate responsibilities.

| Source | What the reviewer needs | Implementation and checks |
| --- | --- | --- |
| Slides 1–4, frontend guide | Show the client’s words beside the checklist. Ask about booking before launch timing. Keep payment collection excluded. | Brief and Questions screens, source highlights, keyboard and landmark checks. The workshop unit test checks the exclusion and unresolved acceptance criteria. |
| Slides 5–7, AI guide | Compare who confirms the seat and when. Explain capacity, simultaneous bookings and full workshops. | The local rule engine compares saved decisions and follow-ups. The 12-case fixture checks six conflicts and six compatible replies. A separate estimate keeps the active checklist intact. |
| Slide 8, backend guide | Check source text, negation and decision IDs. Recover from invalid replies. | Review route, Zod schemas, verification tests and the simulated 502 browser test. Follow-ups mask evidence, decision values and semantic fields together. |
| Slides 8–9, storage guide | Keep the launch plan, manual edits and version history across tabs. | IndexedDB checks the latest version inside the write transaction. Quote and decline events append to the live record. A concurrent version save also retains newly queued quotes. |
| Slides 10–12, all roles | Benchmark conflict detection, evidence, recovery and keyboard operation. | Run the suites below. A same-model Gemini comparison, independent human labels, freelancer pilot and live deployment need separate evidence. |

## Reproduce the workshop check

1. Open Projects, fill the workshop example and select Keep Local Only. Open Changes.
2. Check “Staff will confirm each place. Email us the registration details. Launch on 15 March.” Save the compatible reply as v2.
3. Check “Confirm on submission.” Editing the reply must dismiss the previous review.
4. In another tab edit the brief summary. Declining the old reply should report a stale version and preserve v3.
5. Reload Changes, recheck the conflict, edit the draft and quote separately. Reopen both pages. The saved reply, manual summary and 15 March deadline should remain available. The quote must not advance v3.

The app numbers the initial draft v1. The pitch starts counting at the first agreed brief. The example readiness weights of 50/30/20 explain the concept. The live score depends on the findings and their weights.

## Repeat locally

Use Node 26. Run `npm ci` and `npx playwright install chromium firefox webkit`. The Edge profile uses installed Microsoft Edge. Start `npm run dev -- --hostname 127.0.0.1` in a separate terminal. Run `npm run test:unit`, `npm run typecheck`, `npm run lint` and `npm run test:e2e -- --workers=1 --timeout=120000`.

Local-only mode still posts to the app's own review route. Run on localhost to keep that route on the same computer. The mode skips Gemini. Older saved records without a stored preference cannot establish what the user originally chose.

The automated checks use fictional inputs. Quote matching checks evidence presence. It does not measure the percentage of all real client tasks correctly understood. The pilot and the 90% task-recall target require independent evaluation.
