import type {
  FindingKind,
  NfrTag,
  Polarity,
  SemanticTriple,
} from "../contracts";

export const VAGUE_TERMS = [
  "modern",
  "simple",
  "clean",
  "nice",
  "sleek",
  "minimal",
  "user-friendly",
  "intuitive",
  "fast",
  "quick",
  "quickly",
  "soon",
  "asap",
  "urgent",
  "flexible",
  "seamless",
  "scalable",
  "robust",
  "smart",
  "easy",
  "lightweight",
  "affordable",
  "sometime",
  "later",
  "soonish",
  "eventually",
  "maybe",
  "probably",
  "ideally",
  "roughly",
  "etc",
  "and more",
  "similar",
  "like uber",
  "like airbnb",
] as const;

export const NEGATION_PATTERNS = [
  /\bno\s+(?:online\s+)?payments?\b/i,
  /\bdo\s+not\s+/i,
  /\bdon['’]t\s+/i,
  /\bwithout\s+/i,
  /\bnever\s+/i,
  /\bexclude[sd]?\b/i,
  /\bnot\s+(?:required|needed|included|wanted|allowed)\b/i,
  /\bno\s+[a-z0-9-]+(?:\s+[a-z0-9-]+){0,2}\b/i,
];

export const RESTRICTIVE_ONLY_PATTERN = /\bonly\b/i;

export const NFR_LEXICON: Record<NfrTag, RegExp[]> = {
  functional: [],
  security: [
    /\b(?:auth|login|password|role|permission|access|coordinators?|admin|encrypt|token|rbac|csrf|xss|security)\b/i,
  ],
  privacy: [
    /\b(?:personal\s+data|pii|privacy|gdpr|attendance|student|patient|medical|email|phone|volunteer|reports?\s+visible)\b/i,
  ],
  performance: [
    /\b(?:fast|speed|latency|load\s+time|simultaneous|concurrent|capacity|traffic|real[- ]?time|live)\b/i,
  ],
  usability: [
    /\b(?:modern|simple|clean|intuitive|user[- ]?friendly|mobile|responsive|accessible|wcag|keyboard)\b/i,
  ],
  integration: [
    /\b(?:api|webhook|sync|synchronis|connect|connection|live\s+connection|sales\s+system|crm|stripe|razorpay|csv|upload|export|import|editable\s+(?:design|source)\s+file)\b/i,
  ],
  billing: [
    /\b(?:payment|payments|fee|fees|checkout|invoice|billing|in[- ]person|refund|subscription|paid|online\s+collection)\b/i,
  ],
  reliability: [
    /\b(?:backup|recover|retry|error\s+handling|uptime|fail|transaction|queue|duplicate|overbook|race\s+condition)\b/i,
  ],
  legal: [
    /\b(?:terms|policy|consent|compliance|license|licence|copyright|gdpr|hipaa|retention)\b/i,
  ],
  data_sync: [
    /\b(?:csv|upload|friday|batch|live\s+connection|sync|database|feed|refresh|real[- ]?time)\b/i,
  ],
  scheduling: [
    /\b(?:sms|reminder|24\s*hours?|one\s+hour|1\s*hour|before\s+each\s+visit|schedule|cron|timezone|reschedul|deadline|launch|march|april|date|soon|asap)\b/i,
  ],
};

export function detectVagueTerms(text: string): string[] {
  const found: string[] = [];
  for (const term of VAGUE_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b${escaped}\\b`, "i");
    if (re.test(text)) {
      found.push(term);
    }
  }
  return found;
}

export function detectNegation(text: string): boolean {
  return NEGATION_PATTERNS.some((re) => re.test(text));
}

export function detectRestriction(text: string): boolean {
  return RESTRICTIVE_ONLY_PATTERN.test(text);
}

export function detectNfrTags(text: string): NfrTag[] {
  const tags: NfrTag[] = [];
  for (const [tag, patterns] of Object.entries(NFR_LEXICON) as Array<[NfrTag, RegExp[]]>) {
    if (tag === "functional") continue;
    if (patterns.some((re) => re.test(text))) {
      tags.push(tag);
    }
  }
  return tags.length > 0 ? tags : ["functional"];
}

export function computeAmbiguityScore(text: string): number {
  const vague = detectVagueTerms(text);
  const hedges = (text.match(/\b(?:maybe|might|could|probably|perhaps|possibly|ideally|tbd|unsure|somehow|quickly|soon|asap)\b/gi) ?? []).length;
  const hasSpecificNumberOrDate = /\b(?:\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*|\d{4}-\d{2}-\d{2}|\d+\s*(?:hours?|days?|weeks?|pages?|sms))\b/i.test(text);
  let score = vague.length * 0.28 + hedges * 0.16;
  if (!hasSpecificNumberOrDate && /\b(?:launch|deadline|deliver|due|by|before|soon|asap|quickly)\b/i.test(text)) {
    score += 0.25;
  }
  return Math.min(1, Math.round(score * 100) / 100);
}

export function classifyClauseKind(text: string): FindingKind {
  if (detectNegation(text) && !/\b(?:only\s+(?:coordinators?|a\s+print-ready|in\s+person))\b/i.test(text)) {
    return "exclusion";
  }
  if (/\b(?:launch|deadline|by\s+\d|due|soon|asap|quickly|15\s+march|\d{4}-\d{2}-\d{2})\b/i.test(text)) {
    return "date";
  }
  if (/\b(?:we['’]?ll\s+supply|we\s+will\s+supply|we['’]?ll\s+send|client\s+will|staff\s+upload|staff\s+approve|only\s+coordinators?)\b/i.test(text)) {
    return "responsibility";
  }
  if (/\b(?:only|must\s+not|do\s+not|in\s+person|deliver\s+only|send\s+only|no\s+online|24\s+hours?|one\s+sms)\b/i.test(text)) {
    return "constraint";
  }
  if (/\b(?:build|create|include|deliver|add|show|email|send|design|develop|make|form|site|website|dashboard|portal|poster|page|reminders?)\b/i.test(text)) {
    return "deliverable";
  }
  return "decision";
}

export function inferSemanticTriple(text: string): SemanticTriple {
  const lower = text.toLowerCase();

  let actor: string | null = null;
  if (/\bstaff\b|\borganis(?:er|ers)\b|\bcoordinators?\b/.test(lower)) actor = "staff";
  else if (/\bevery\s+volunteer\b|\ball\s+users?\b|\bpublic\b/.test(lower)) actor = "all_users";
  else if (/\bwe\s+will\b|\bwe['’]?ll\b|\bclient\b/.test(lower)) actor = "client";
  else if (/\bsystem\b|\bsite\b|\bimmediately\b|\bon\s+submission\b|\bwhen\s+the\s+form\s+is\s+submitted\b|\bautomatically\b|\blive\s+connection\b/.test(lower)) {
    actor = "system";
  }

  let timing: string | null = null;
  if (/\bimmediately\b|\bon\s+submission\b|\bwhen\s+the\s+form\s+is\s+submitted\b|\bas\s+soon\s+as\b/.test(lower)) {
    timing = "on_submit";
  } else if (/\bafter\s+staff\s+approv\w*\b|\bstaff\s+approv\w*\b|\bconfirm.*only\s+after\b/.test(lower)) {
    timing = "after_approval";
  } else if (/\b24\s*hours?\s+before\b/.test(lower)) {
    timing = "24h_before";
  } else if (/\b(?:1|one)\s*hour\s+before\b/.test(lower)) {
    timing = "1h_before";
  } else if (/\bevery\s+friday\b|\bweekly\b/.test(lower)) {
    timing = "weekly_batch";
  } else if (/\blive\b|\breal[- ]?time\b/.test(lower)) {
    timing = "real_time";
  } else if (/\bsoon\b|\basap\b|\bquickly\b/.test(lower)) {
    timing = "unspecified_soon";
  }

  let condition: string | null = null;
  if (/\bonly\s+coordinators?\b/.test(lower)) condition = "coordinators_only";
  else if (/\bevery\s+volunteer\b|\ball\s+volunteers?\b/.test(lower)) condition = "all_volunteers";
  else if (/\bonly\s+(?:a\s+|the\s+)?print[- ]ready\s+pdf\b/.test(lower)) condition = "pdf_only";
  else if (/\beditable\s+(?:design|source)\s+file\b/.test(lower)) condition = "includes_editable_source";
  else if (/\bin\s+person\b/.test(lower)) condition = "in_person_only";
  else if (/\bonline\s+(?:at\s+enrolment|fee|payment)\b/.test(lower)) condition = "online_payment";
  else if (/\bno\s+(?:online\s+)?payments?\b|\bdo\s+not\s+take\s+online\s+payments?\b/.test(lower)) condition = "no_online_payments";
  else if (/\bdo\s+not\s+send\s+email\b|\bno\s+email\b/.test(lower)) condition = "no_email";
  else if (/\bfile\s+upload\b|\bcsv\b/.test(lower)) condition = "csv_upload";
  else if (/\blive\s+connection\b/.test(lower)) condition = "live_connection";

  const polarity: Polarity = detectNegation(text) ? "excluded" : "affirmed";

  let action: string | null = null;
  if (/\bconfirm\b|\breserve\b|\bapprove\b/.test(lower)) action = "confirm_seat";
  else if (/\bupload\b|\bcsv\b|\blive\s+connection\b/.test(lower)) action = "ingest_data";
  else if (/\bdeliver\b|\bsend\b/.test(lower) && /\bpdf\b|\beditable\b|\bdesign\b/.test(lower)) action = "deliver_file";
  else if (/\bpay\w*\b|\bfee\w*\b|\bcollect\b/.test(lower)) action = "collect_fee";
  else if (/\bview\b|\bvisible\b|\breports?\b/.test(lower)) action = "view_reports";
  else if (/\bsms\b|\breminder\b|\bemail\b/.test(lower)) action = "send_notification";

  return { actor, action, timing, condition, polarity };
}

/**
 * Normalizes text into content-word tokens for lightweight BM25 / Jaccard overlap.
 */
const STOP_WORDS = new Set([
  "a","an","the","and","or","but","if","then","else","to","of","in","on","at","for","with","from","by","as","is","are","was","were","be","been","it","this","that","these","those","we","our","you","your","they","their","will","shall","can","may","must","each","every","when","only","not","no","do","does","did","all","any","some","also","as","well"
]);

export function tokenizeContent(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

export function tokenSimilarity(a: string, b: string): number {
  const sa = new Set(tokenizeContent(a));
  const sb = new Set(tokenizeContent(b));
  if (sa.size === 0 || sb.size === 0) return 0;
  let overlap = 0;
  for (const t of sa) if (sb.has(t)) overlap += 1;
  return overlap / Math.sqrt(sa.size * sb.size);
}
