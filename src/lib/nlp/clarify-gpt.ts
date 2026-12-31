/**
 * ClarifyGPT-Inspired Divergent 2-Path Interpretation Engine (FSE 2024, arXiv:2310.10996).
 *
 * When a client request contains an ambiguous lexical or semantic decision,
 * generates two materially different plausible interpretations (Path A: Lean vs.
 * Path B: Full System) with editable internal effort estimates (NOT agreed facts!)
 * so freelancers and judges visually grasp WHY asking Question #1 prevents unpaid rework.
 */
export interface DivergentPathPair {
  id: string;
  triggerPhrase: string;
  question: string;
  category: "lexical" | "semantic" | "vagueness";
  pathA: {
    label: string;
    description: string;
    hoursRange: string;
    minHours: number;
    maxHours: number;
    keyWork: string[];
  };
  pathB: {
    label: string;
    description: string;
    hoursRange: string;
    minHours: number;
    maxHours: number;
    keyWork: string[];
  };
  effortMultiplier: string;
}

const DIVERGENT_PATTERNS: Array<{
  re: RegExp;
  build: (match: string) => DivergentPathPair;
}> = [
  {
    re: /\b(?:registration|sign[- ]?up|booking|enrolment|enrollment)\b/i,
    build: (m) => ({
      id: "div-seat",
      triggerPhrase: m,
      question: "Does submitting the form reserve a seat immediately, or should staff confirm each request?",
      category: "lexical",
      pathA: {
        label: "Path A — Request Form (Staff Confirms)",
        description: "Collects details and emails the organiser. Staff decide who gets a place.",
        hoursRange: "6–10 hrs",
        minHours: 6,
        maxHours: 10,
        keyWork: ["Responsive form + validation", "Confirmation email", "Basic 'Request received' screen"],
      },
      pathB: {
        label: "Path B — Instant Seat Booking Engine",
        description: "Website automatically guarantees a place and blocks overbooking.",
        hoursRange: "32–48 hrs",
        minHours: 32,
        maxHours: 48,
        keyWork: ["Atomic seat inventory & DB locks", "Concurrent request race handling", "Full/waitlist UX & cancellation flow"],
      },
      effortMultiplier: "4.8× effort swing",
    }),
  },
  {
    re: /\b(?:csv|file\s+upload|live\s+connection|sync|sales\s+system|dashboard)\b/i,
    build: (m) => ({
      id: "div-data",
      triggerPhrase: m,
      question: "Should data arrive via manual file upload or an automated live API integration?",
      category: "lexical",
      pathA: {
        label: "Path A — Manual Weekly CSV Upload",
        description: "Staff upload a structured file on schedule; dashboard visualizes totals.",
        hoursRange: "10–16 hrs",
        minHours: 10,
        maxHours: 16,
        keyWork: ["CSV parser & schema check", "Regional totals charts", "Upload history log"],
      },
      pathB: {
        label: "Path B — Live ERP / API Integration",
        description: "Continuous background sync with external source system and error recovery.",
        hoursRange: "38–60 hrs",
        minHours: 38,
        maxHours: 60,
        keyWork: ["OAuth / API connector & mapping", "Retry queue & rate-limit handling", "Stale-data alerting & monitoring"],
      },
      effortMultiplier: "3.8× effort swing",
    }),
  },
  {
    re: /\b(?:reports?|portal|attendance|coordinators?|volunteers?)\b/i,
    build: (m) => ({
      id: "div-access",
      triggerPhrase: m,
      question: "Who is allowed to view these reports — restricted admins or every user?",
      category: "semantic",
      pathA: {
        label: "Path A — Coordinator-Only Restricted View",
        description: "Single protected role sees attendance summaries; personal data stays scoped.",
        hoursRange: "8–12 hrs",
        minHours: 8,
        maxHours: 12,
        keyWork: ["Admin guard on route & API", "Summary table view", "Audit check"],
      },
      pathB: {
        label: "Path B — Multi-Role RBAC & Privacy Layer",
        description: "Tiered visibility across user groups with field-level redaction & consent.",
        hoursRange: "26–42 hrs",
        minHours: 26,
        maxHours: 42,
        keyWork: ["Role/permission matrix", "Row & field-level PII masking", "Consent & access-audit review"],
      },
      effortMultiplier: "3.4× effort swing",
    }),
  },
  {
    re: /\b(?:modern|simple|clean|soon|asap|quickly|flexible)\b/i,
    build: (m) => ({
      id: "div-vague",
      triggerPhrase: m,
      question: `What measurable target defines "${m}" (exact launch date, page count, or reference)?`,
      category: "vagueness",
      pathA: {
        label: "Path A — Focused Single-Release MVP",
        description: "Uses proven clean template with fixed page count and agreed delivery date.",
        hoursRange: "12–18 hrs",
        minHours: 12,
        maxHours: 18,
        keyWork: ["Fixed 1–3 core pages", "Standard responsive components", "1 revision cycle"],
      },
      pathB: {
        label: "Path B — Custom Bespoke Design + Expedited Rush",
        description: "Custom brand design system, multiple iterations, and compressed timeline.",
        hoursRange: "35–60 hrs",
        minHours: 35,
        maxHours: 60,
        keyWork: ["Bespoke Figma UI system", "Animations & micro-interactions", "Rush delivery overhead"],
      },
      effortMultiplier: "3.2× effort swing",
    }),
  },
];

export function detectDivergentInterpretations(
  messagesText: string,
): DivergentPathPair[] {
  const found: DivergentPathPair[] = [];
  for (const pat of DIVERGENT_PATTERNS) {
    const m = pat.re.exec(messagesText);
    if (m) {
      found.push(pat.build(m[0]));
    }
    if (found.length >= 2) break;
  }
  return found;
}
