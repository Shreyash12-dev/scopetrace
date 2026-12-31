/**
 * 4-Class Ambiguity Taxonomy based on the Orchid Benchmark (arXiv:2604.21505 / 2609.11405):
 * - vagueness: subjective/unbounded adjectives or timing ("modern", "soon", "simple", "ASAP")
 * - lexical: polysemous/overloaded terms ("registration", "sync", "booking", "account", "dashboard")
 * - syntactic: ambiguous attachment or quantifier scope ("and/or", "with ... for ...", "only")
 * - semantic: missing business rule, actor, state transition, or acceptance condition
 */
export type OrchidCategory = "vagueness" | "lexical" | "syntactic" | "semantic";

export interface OrchidDiagnosis {
  category: OrchidCategory;
  term: string;
  reason: string;
  severity: "high" | "medium" | "low";
}

const VAGUENESS_TERMS: Array<{ re: RegExp; term: string; reason: string }> = [
  { re: /\b(?:soon|soonish|asap|quickly|quick|urgent|later|eventually)\b/i, term: "unspecified timing", reason: "No concrete calendar date, SLA, or milestone." },
  { re: /\b(?:modern|clean|sleek|nice|minimal|intuitive|user[- ]?friendly|seamless|polished)\b/i, term: "subjective quality", reason: "Aesthetic/UX goal lacks measurable reference or acceptance criteria." },
  { re: /\b(?:simple|easy|lightweight|basic|flexible|robust|scalable|smart|affordable)\b/i, term: "unbounded complexity", reason: "No limit on pages, roles, throughput, or edge cases." },
  { re: /\b(?:etc\.?|and\s+more|similar|like\s+uber|like\s+airbnb)\b/i, term: "open-ended scope", reason: "Leaves deliverable count and feature boundary undefined." },
];

const LEXICAL_TERMS: Array<{ re: RegExp; term: string; reason: string }> = [
  { re: /\bregistration\b/i, term: "registration", reason: "Could mean a simple email inquiry form OR a capacity-checked seat reservation." },
  { re: /\blive\s+(?:connection|sync|data|updates?)\b/i, term: "live sync", reason: "Could mean manual refresh, scheduled polling, webhooks, or bidirectional streaming." },
  { re: /\breports?\b/i, term: "reports", reason: "Could mean a static view, CSV download, scheduled PDF, or interactive BI dashboard." },
  { re: /\bportal\b/i, term: "portal", reason: "Overloaded term — could mean public page, magic-link view, or full RBAC account system." },
  { re: /\bpayments?\b/i, term: "payments", reason: "Requires clarifying online gateway vs. manual invoicing vs. excluded." },
  { re: /\beditable\s+(?:design|source)\s+file\b/i, term: "editable file", reason: "Format unspecified (Figma, PSD, AI, InDesign, Canva)." },
];

const SYNTACTIC_PATTERNS: Array<{ re: RegExp; term: string; reason: string }> = [
  { re: /\band\/or\b/i, term: "and/or", reason: "Inclusive vs. exclusive scope ambiguity." },
  { re: /\b(?:different\s+users|all\s+users|everyone|staff\s+and\s+volunteers)\b/i, term: "quantifier scope", reason: "Unclear which user role gets read vs. write vs. admin access." },
  { re: /\b(?:maybe|might|could|probably|ideally|if\s+possible)\b/i, term: "modal hedge", reason: "Optional wish vs. mandatory deliverable is unclear." },
];

export function diagnoseOrchidAmbiguity(text: string): OrchidDiagnosis[] {
  const out: OrchidDiagnosis[] = [];

  for (const v of VAGUENESS_TERMS) {
    const m = v.re.exec(text);
    if (m) {
      out.push({
        category: "vagueness",
        term: m[0],
        reason: v.reason,
        severity: v.term === "unspecified timing" || v.term === "open-ended scope" ? "high" : "medium",
      });
    }
  }

  for (const lx of LEXICAL_TERMS) {
    const m = lx.re.exec(text);
    if (m && !/\bno\s+(?:online\s+)?payments?\b|\bdo\s+not\s+take\s+online\s+payments?\b/i.test(text)) {
      out.push({
        category: "lexical",
        term: m[0],
        reason: lx.reason,
        severity: lx.term === "registration" || lx.term === "live sync" ? "high" : "medium",
      });
    }
  }

  for (const sy of SYNTACTIC_PATTERNS) {
    const m = sy.re.exec(text);
    if (m) {
      out.push({
        category: "syntactic",
        term: m[0],
        reason: sy.reason,
        severity: "medium",
      });
    }
  }

  // Semantic check: imperative deliverable with no actor or acceptance criterion
  if (
    /\b(?:build|create|complete|add|develop)\b/i.test(text) &&
    !/\b(?:done\s+when|accept|staff\s+approve|only\s+coordinators?|print[- ]ready\s+pdf|in\s+person)\b/i.test(text) &&
    out.length === 0
  ) {
    out.push({
      category: "semantic",
      term: "missing rule/actor",
      reason: "Does not specify who owns approvals, edge cases, or definition of done.",
      severity: "low",
    });
  }

  return out;
}
