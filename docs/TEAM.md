# ScopeTrace team workflow

Shreyash owns the repository and merges reviewed changes. Dhruv leads the team and coordinates submission. Khushi checks each deployment. Shikha and Shreyash agree on the AI output format before any interface change.

Use one GitHub Issue per task. Assign one owner, list the expected result and link the pull request with "Closes #number". Move tasks from To do to In progress, Review and Done. A task is done after review, merge and a successful check on the shared site.

| Owner | First task | Independent check |
| --- | --- | --- |
| Dhruv | Build editable brief using the example JSON | Edited questions and checklist are copied correctly |
| Shikha | Implement extraction instructions and ambiguity checks | No payments stays excluded and soon stays unclear |
| Shreyash | Share schemas, then implement POST /api/review | Reject an invented quote and return an actionable error |
| Khushi | Save approved local versions, test and verify deployment | Rejecting a change preserves the earlier draft |

Keep frontend and server types together in src/lib/contracts. Changes to that interface need a heads-up in the group and updated fixtures. Keep private server code out of browser imports.

## Team check-in

Post the branch or pull request, what works, what is blocked and what you need next. Review one other member's change. Sync after every shared contract or package update.

## Test data

Use docs/example-request.json and docs/example-response.json for the initial review. The 12 cases in tests/fixtures/scope-pairs.json describe expected behaviour, not successful test runs. Run them against your actual app and record deviations. Do not ship canned responses for real requests.
