export type PiiCategory = "email" | "phone" | "secret" | "url" | "currency";

export interface RedactionEntry {
  token: string;
  category: PiiCategory;
  original: string;
}

export interface RedactionResult {
  redactedText: string;
  entries: RedactionEntry[];
  countsByCategory: Record<PiiCategory, number>;
}

const PII_PATTERNS: Array<{ category: PiiCategory; regex: RegExp; prefix: string }> = [
  {
    category: "secret",
    regex: /\b(?:sk-[a-zA-Z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/g,
    prefix: "SECRET",
  },
  {
    category: "email",
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    prefix: "EMAIL",
  },
  {
    category: "url",
    regex: /\bhttps?:\/\/[^\s<>"{}|\\^`[\]]+/g,
    prefix: "URL",
  },
  {
    category: "phone",
    regex: /(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}(?!\w)/g,
    prefix: "PHONE",
  },
  {
    category: "currency",
    regex: /(?:[$€£₹]|USD|INR|EUR|GBP)\s?\d[\d,]*(?:\.\d{1,2})?(?:[kKmM])?\b/g,
    prefix: "AMOUNT",
  },
];

export const DEFAULT_PII_CATEGORIES: Record<PiiCategory, boolean> = {
  secret: true,
  email: true,
  phone: true,
  url: true,
  currency: false, // keep currency optional because budget constraints can be scope-relevant
};

/**
 * Redacts sensitive tokens client-side BEFORE any text leaves the browser.
 * Preserves exact original values in a local-only dictionary so quotes can
 * be restored locally after server validation.
 */
export function redactPii(
  text: string,
  enabled: Partial<Record<PiiCategory, boolean>> = DEFAULT_PII_CATEGORIES,
): RedactionResult {
  const counts: Record<PiiCategory, number> = {
    email: 0,
    phone: 0,
    secret: 0,
    url: 0,
    currency: 0,
  };
  const entries: RedactionEntry[] = [];
  const seenMap = new Map<string, string>();
  let redactedText = text;

  for (const { category, regex, prefix } of PII_PATTERNS) {
    if (!enabled[category]) continue;
    const re = new RegExp(regex.source, regex.flags);
    redactedText = redactedText.replace(re, (match) => {
      const existing = seenMap.get(match);
      if (existing) return existing;
      counts[category] += 1;
      const token = `[${prefix}_${counts[category]}]`;
      seenMap.set(match, token);
      entries.push({ token, category, original: match });
      return token;
    });
  }

  return { redactedText, entries, countsByCategory: counts };
}

/**
 * Restores redacted tokens back to original text strictly inside the browser.
 */
export function restorePii(text: string, entries: RedactionEntry[]): string {
  let restored = text;
  for (const entry of entries) {
    restored = restored.split(entry.token).join(entry.original);
  }
  return restored;
}

/**
 * Redacts multiple strings using one shared token table so identical PII keeps
 * the same placeholder and distinct PII values never collide on [EMAIL_1].
 */
export function redactBatch(
  texts: string[],
  enabled: Partial<Record<PiiCategory, boolean>> = DEFAULT_PII_CATEGORIES,
): { redactedTexts: string[]; entries: RedactionEntry[] } {
  const counts: Record<PiiCategory, number> = {
    email: 0,
    phone: 0,
    secret: 0,
    url: 0,
    currency: 0,
  };
  const entries: RedactionEntry[] = [];
  const seenMap = new Map<string, string>();

  const redactedTexts = texts.map((text) => {
    let out = text;
    for (const { category, regex, prefix } of PII_PATTERNS) {
      if (!enabled[category]) continue;
      const re = new RegExp(regex.source, regex.flags);
      out = out.replace(re, (match) => {
        const existing = seenMap.get(match);
        if (existing) return existing;
        counts[category] += 1;
        const token = `[${prefix}_${counts[category]}]`;
        seenMap.set(match, token);
        entries.push({ token, category, original: match });
        return token;
      });
    }
    return out;
  });

  return { redactedTexts, entries };
}
