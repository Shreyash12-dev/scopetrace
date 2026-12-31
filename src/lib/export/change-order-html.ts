import type { ConflictFinding, ProjectRecord } from "../contracts";

function escHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates a self-contained, zero-login HTML Change-Order Approval Card
 * (inspired by WeAlign's frictionless review link + AND.CO zero-lock-in lessons).
 * Clients can open it straight from WhatsApp/email with zero account creation.
 */
export function formatChangeOrderHtml(
  project: ProjectRecord,
  conflict: ConflictFinding,
  draftReply: string,
  extraHoursMin?: number,
  extraHoursMax?: number,
): string {
  const v = project.versions[project.versions.length - 1];
  const hoursBadge =
    typeof extraHoursMin === "number" && typeof extraHoursMax === "number"
      ? `<span class="badge warn">Internal est. +${extraHoursMin}–${extraHoursMax} hrs (TBC)</span>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>ScopeTrace Change Review — ${escHtml(project.name)}</title>
<style>
  body{font-family:system-ui,-apple-system,sans-serif;background:#f7f6f2;color:#1c1917;margin:0;padding:32px 16px;line-height:1.5}
  .card{max-width:720px;margin:0 auto;background:#fff;border:1px solid #e2dfd5;border-radius:10px;padding:32px}
  .meta{font-size:12px;color:#5c584f;font-family:ui-monospace,monospace;margin-bottom:8px}
  h1{font-size:22px;margin:0 0 8px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:24px 0}
  @media(max-width:600px){.grid{grid-template-columns:1fr}}
  .box{border-radius:8px;padding:16px;border:1px solid #e2dfd5}
  .agreed{background:#ecf5ee;border-color:#b7dcc3}
  .req{background:#fdecec;border-color:#efb5b5}
  .label{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px}
  blockquote{margin:0;font-family:ui-monospace,monospace;font-size:13px}
  .badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;margin-right:8px}
  .crit{background:#fdecec;color:#9b1c1c;border:1px solid #efb5b5}
  .warn{background:#fdf4e7;color:#9a4a0c;border:1px solid #f0cfa1}
  ul{padding-left:20px;margin:8px 0 0}
  .reply{background:#f7f6f2;border:1px solid #c9c4b6;border-radius:8px;padding:16px;margin-top:20px;font-size:14px}
  .footer{margin-top:24px;padding-top:16px;border-top:1px solid #e2dfd5;font-size:12px;color:#5c584f}
</style>
</head>
<body>
<div class="card">
  <div class="meta">SCOPETRACE CHANGE REVIEW · BASELINE v${v.version} (${escHtml(v.contentHash)})</div>
  <h1>${escHtml(project.name)}</h1>
  <div style="margin:12px 0">
    <span class="badge crit">Severity: ${escHtml(conflict.severity.toUpperCase())}</span>
    ${hoursBadge}
  </div>
  <p>${escHtml(conflict.explanation)}</p>
  <div class="grid">
    <div class="box agreed">
      <div class="label" style="color:#165b33">Currently Agreed (v${v.version} — Unchanged)</div>
      <blockquote>&ldquo;${escHtml(conflict.priorEvidence)}&rdquo;</blockquote>
    </div>
    <div class="box req">
      <div class="label" style="color:#9b1c1c">Requested Change (${escHtml(conflict.replyMessageId)})</div>
      <blockquote>&ldquo;${escHtml(conflict.replyEvidence)}&rdquo;</blockquote>
    </div>
  </div>
  <div>
    <strong>Possible Engineering Impacts (Not Included in v${v.version}):</strong>
    <ul>
      ${conflict.possibleImpacts.map((imp) => `<li>${escHtml(imp)}</li>`).join("\n      ")}
    </ul>
  </div>
  <div class="reply">
    <strong>Proposed Next Step:</strong>
    <p style="margin:8px 0 0">${escHtml(draftReply)}</p>
  </div>
  <div class="footer">
    Generated locally with ScopeTrace — zero login required to review. Reply to confirm: <strong>(A) Keep v${v.version} as agreed</strong>, <strong>(B) Quote this change separately</strong>, or <strong>(C) Revise the brief together</strong>.
  </div>
</div>
</body>
</html>`;
}
