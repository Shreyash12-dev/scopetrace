# Review API · C1 contract

Dhruv and Khushi can import the C1 validators and inferred types directly from `@/lib/contracts/review`. The Node.js endpoint is `POST /api/review` with `Content-Type: application/json`. A success body is the result itself. A comparison never changes the approved version.

Send only the fields shown below for the strict API. The existing browser editor explicitly sends `engineMode` and receives its own enriched brief format. See [Editor compatibility](#editor-compatibility) before integrating a client.

~~~ts
import {
  reviewRequestSchema, initialResponseSchema, followupResponseSchema,
  errorResponseSchema, type ReviewRequest, type Finding,
} from "@/lib/contracts/review";
~~~

## Initial review

Send one original message, version zero and no prior decisions. The following request and success match [example-request.json](example-request.json) and [example-response.json](example-response.json).

### Request

~~~json
{
  "mode": "initial",
  "baseVersion": 0,
  "messages": [
    {
      "id": "m1",
      "text": "Build a workshop site with registration. No payments. Launch soon."
    }
  ],
  "priorDecisions": []
}
~~~

### Success

~~~json
{
  "baseVersion": 0,
  "findings": [
    {
      "id": "d1",
      "status": "confirmed",
      "kind": "deliverable",
      "value": "Build a workshop site with registration",
      "source": {
        "messageId": "m1",
        "quote": "Build a workshop site with registration."
      }
    },
    {
      "id": "d2",
      "status": "confirmed",
      "kind": "exclusion",
      "value": "Payment collection",
      "source": {
        "messageId": "m1",
        "quote": "No payments."
      }
    },
    {
      "id": "d3",
      "status": "unclear",
      "kind": "date",
      "value": null,
      "source": {
        "messageId": "m1",
        "quote": "soon"
      }
    },
    {
      "id": "d4",
      "status": "missing",
      "kind": "decision",
      "value": null,
      "source": null
    }
  ],
  "checklistIds": [
    "d1"
  ],
  "questions": [
    {
      "decisionId": "d4",
      "text": "Should the site reserve a seat or should staff confirm it?"
    },
    {
      "decisionId": "d3",
      "text": "What date must the site go live?"
    }
  ]
}
~~~

Only confirmed deliverables belong in the checklist, in finding order. Here `d2` excludes payments, `d3` records the exact word “soon” without guessing a date, and the question for `d4` identifies the missing reservation policy.

## Follow-up review

Send the original message first and its reply second, with distinct IDs. Select one confirmed finding from the approved brief and pass its positive version. This independent example starts from an approved PDF-only handover.

### Request

~~~json
{
  "mode": "followup",
  "baseVersion": 3,
  "messages": [
    { "id": "m1", "text": "Deliver the guide as PDF only." },
    { "id": "m2", "text": "Please include an editable copy too." }
  ],
  "priorDecisions": [
    {
      "id": "d1",
      "status": "confirmed",
      "kind": "deliverable",
      "value": "PDF guide only",
      "source": { "messageId": "m1", "quote": "Deliver the guide as PDF only." }
    }
  ]
}
~~~

### Success

~~~json
{
  "baseVersion": 3,
  "decisionId": "d1",
  "verdict": "conflict",
  "previousSource": { "messageId": "m1", "quote": "Deliver the guide as PDF only." },
  "replySource": { "messageId": "m2", "quote": "Please include an editable copy too." },
  "changedFields": ["format"],
  "proposed": { "kind": "deliverable", "value": "PDF guide and editable copy" },
  "possibleImpact": "Preparing the editable copy may take extra time.",
  "question": "Should we add an editable copy to the PDF handover?",
  "suggestedReply": "We agreed on a PDF only. Would you like us to include an editable copy too?",
  "proposalId": "p_42"
}
~~~

### Error example for a duplicate message ID

~~~json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "Reply ID must differ from the original message ID",
    "field": "messages.1.id"
  }
}
~~~

## Validation rules

- Every object rejects unknown keys. All fields are required except `error.field`. Versions are safe integers. IDs match `^[A-Za-z][A-Za-z0-9_-]{0,63}$` and must be distinct within each collection of entities.
- Count JavaScript UTF-16 string units. Each message allows 6,000, each quote 1,000, and each value or prose field 600. Strings must contain a non-whitespace character. Preserve the original text and evidence exactly.
- Initial results allow up to 30 findings and three distinct questions in priority order. Kinds are `deliverable`, `exclusion`, `decision`, `date`, `responsibility` and `constraint`. A confirmed finding requires a value and source. An unclear finding has a source and null value. A missing finding has both null. Questions link to unclear or missing findings. Each missing finding needs a question.
- A follow-up always includes an editable `suggestedReply`. Changed fields are a unique subset of `action`, `actor`, `timing`, `condition`, `access`, `format`, `method` and `exclusion`.

| Verdict | Changed fields | Proposed replacement | Possible impact | Question | Proposal ID |
| --- | --- | --- | --- | --- | --- |
| compatible | Empty | null | null | null | null |
| clarify | Empty | null | null | Focused question | null |
| conflict | At least one | Kind and value | Conditional text or null | Confirmation question | Fresh ID starting with `p_` |

## Server responsibilities

Validate model output with `initialCandidateSchema` or `followupCandidateSchema`. The initial candidate has only `findings` and `questions`. The follow-up candidate omits `baseVersion`, `previousSource` and `proposalId`. The server echoes the request version, derives the initial checklist, copies the selected prior source and generates a unique proposal ID only for a conflict.

The schemas check structure, status and verdict rules, and links within the initial candidate. The server must compare records across inputs and outputs. Verify source IDs and exact contiguous quotes against the correct messages, match the selected decision and approved version, verify checklist membership and order, and ensure proposal IDs are fresh. The client should reject stale results and wait for explicit acceptance before saving a change.

## Transport and verification

All POST responses include `Cache-Control: no-store`. Use UTF-8 JSON. The reader checks both the declared length when present and the bytes received, up to 65,536 bytes. Each message is independently limited to 6,000 UTF-16 units. The server rejects invalid prior evidence before requesting a generation. It calls the real `buildReviewPrompt` and uses `models.generateContent` once with the mode-specific JSON schema. There are no application or SDK retries. The 20-second provider deadline aborts the local wait. A remote request may still consume quota after cancellation.

For each initial quote the message ID and exact substring must match. Questions cannot repeat a target or normalized text. Follow-up evidence must cite the reply and the selected decision. A quote can prove that words appeared, but cannot establish their meaning or the truth of a claim. The server has no project database. It echoes the supplied version and generates `p_` plus a random UUID only after verifying a conflict. The browser owns approval and must check the version in the same transaction as the write.

| HTTP status | Cause and recovery |
| --- | --- |
| 200 | Validated review. Check the echoed version before applying anything. |
| 400 | Invalid UTF-8, JSON, request fields or prior evidence. Correct the indicated field. |
| 413 | Shorten the body or message. |
| 415 | Set `Content-Type: application/json`. |
| 429 | Local rate limit or provider quota. Wait for `Retry-After` seconds when present. Otherwise check provider quota before retrying. |
| 500 | Unexpected server failure. Preserve the draft and report the error code. |
| 502 | Blocked, truncated, malformed, ungrounded or failed provider response. Keep the approved brief. |
| 503 | Server configuration missing. Configure both private variables. |
| 504 | Provider timed out or was cancelled. Retry only after checking the connection. |

One instance shares a sliding window of ten provider calls per 60 seconds. No trusted client identifier is configured. Forwarded IP headers cannot create buckets. Expired timestamps are removed on the next request. Local editor reviews have a separate 30-request window. Cold starts reset the counters and separate instances each have their own allowance. These limits do not enforce a global quota.

## Editor compatibility

The existing editor sends `engineMode` (`local_only` or `hybrid`), flat prior evidence, message history and optional model and redaction metadata. It receives `conflicts`, readiness and other editor fields. The first prior decision is the editor selection. Only that finding, its cited original message and the newest reply go to the provider. The editor can still run the local rules it explicitly selects. Hybrid editor requests without a key report a local engine and a warning. Strict C1 requests have no fallback. Use the strict API for the examples above.

The optional `gemini_baseline` benchmark uses a short instruction with the same candidate schema, selected inputs, configured model and transport. Historical results from the older Interactions API do not measure this adapter. The server configuration determines the model for every provider call.

## Local verification in PowerShell

Use Node 26 and install the locked packages with `npm.cmd ci` when needed. Run `npm.cmd run test:unit` for mocked initial, compatible, clarify, conflict, timeout and failure cases. No key is needed. For an HTTP check, run `npm.cmd run dev` and use a second PowerShell terminal from the repository root.

~~~powershell
$uri = 'http://127.0.0.1:3000/api/review'
# Invalid input stops before the provider. Expect 400.
try {
  Invoke-RestMethod -Uri $uri -Method Post -ContentType 'application/json' -Body '{}'
} catch {
  if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { throw }
}
# Explicit local rules only. Expect the editor response with meta.engine = local_heuristic.
$sample = Get-Content -Raw -Encoding UTF8 docs/example-request.json | ConvertFrom-Json
$sample | Add-Member -NotePropertyName engineMode -NotePropertyValue local_only
$body = [Text.Encoding]::UTF8.GetBytes(($sample | ConvertTo-Json -Depth 12))
Invoke-RestMethod -Uri $uri -Method Post -ContentType 'application/json' -Body $body
~~~

For a separate live run, set `GEMINI_API_KEY` and `GEMINI_MODEL` privately on the server and restart it. Keep both out of client code, version control and logs. The strict examples then use provider quota. The workshop controls in `tests/unit/api/fixtures.ts` keep version 1 and decision `d7` fixed while changing only the reply.

## Local verification · 31 December 2026

Checked the working tree based on `7cb18a5` with Node 26.15.1. The production build, type check, lint and 187 unit tests passed. The 17 route tests use Web Requests, the real prompt builders and validators, and a mocked SDK. No live provider or deployment was tested.

On the local production server, invalid shape returned 400, an oversized message 413, plain text 415, and an unconfigured strict request 503. Explicit local mode returned 200 for the workshop. Only registration entered the checklist. Payments stayed excluded and “soon” remained unclear. All five responses had `Cache-Control: no-store`.

All 15 Playwright checks passed across Chrome, Edge and emulated mobile Chrome, including stale brief edits. A separate signed-out browser check used a fictional astronomy club. It verified the edited summary in the intercepted clipboard payload, decline at v2, acceptance into v3 and survival of the manual edit after reload.

### Open issue for the editor and storage owners

**A stale decline can overwrite a newer edit.** Reproduced in a separate two-tab check. Open a pending comparison in tab A at v2. In tab B edit the same brief and wait for v3 to save. Decline in tab A, then reload tab B. The v3 edit disappears.

Version commits check `baseVersion` inside the IndexedDB write transaction. The decline handler instead calls `saveProject` with an older snapshot. Check the stored version and append the audit entry atomically, rejecting a stale write. Review the similar direct save in the separate-quote action as well. This is a client storage issue outside the review endpoint.
