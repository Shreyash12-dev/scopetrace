import type { ClientMessage } from "../contracts";

/**
 * Parses pasted WhatsApp, Slack, or email threads into discrete indexed ClientMessages
 * (m1, m2, m3...) while leaving single plain messages intact.
 */
export function parseClientThread(raw: string): ClientMessage[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  // Pattern 1: WhatsApp export style "[10:14, 15/03] Priya: Hello..." or "15/03/26, 10:14 - Priya: ..."
  const waRe = /^(?:\[\d{1,2}:\d{2}[^\]]*\]|\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?:\s*[APMapm]{2})?\s*[-–])\s*([^:]+):\s*(.+)$/;
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const waHits = lines.filter((l) => waRe.test(l)).length;

  if (waHits >= 2) {
    const msgs: ClientMessage[] = [];
    for (const line of lines) {
      const m = waRe.exec(line);
      if (m) {
        const speaker = m[1].trim().toLowerCase();
        const role: ClientMessage["role"] = /\b(?:me|dev|builder|freelancer|dhruv|team)\b/.test(speaker)
          ? "freelancer"
          : "client";
        msgs.push({ id: `m${msgs.length + 1}`, text: m[2].trim(), role });
      } else if (msgs.length > 0) {
        msgs[msgs.length - 1].text += ` ${line}`;
      }
    }
    if (msgs.length > 0) return msgs;
  }

  // Pattern 2: Email separator "---" or "On ... wrote:"
  const emailParts = trimmed
    .split(/\n(?:---+|On\s+.+wrote:|From:\s+.+)\n?/i)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (emailParts.length >= 2) {
    return emailParts.map((text, idx) => ({
      id: `m${idx + 1}`,
      text,
      role: "client",
    }));
  }

  return [{ id: "m1", text: trimmed, role: "client" }];
}
