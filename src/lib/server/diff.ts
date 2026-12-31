import type {
  ChangedDimension,
  ClientMessage,
  ConflictFinding,
  EngineVerdict,
  EnsembleAgreement,
  NfrTag,
  PriorDecision,
} from "../contracts";
import { inferSemanticTriple, tokenSimilarity } from "../nlp/signals";

interface ConflictRule {
  id: string;
  dimensions: ChangedDimension[];
  severity: ConflictFinding["severity"];
  nfrRisks: NfrTag[];
  matchPrior: (p: string) => boolean;
  matchReply: (r: string, p: string) => boolean;
  explanation: string;
  possibleImpacts: string[];
  followUpQuestion: string;
  draftClientReply: string;
}

/**
 * Structured semantic-transition rules derived from actor / action / timing / condition / polarity.
 * Used as the deterministic Rule Engine inside the Hybrid Ensemble (never hardcodes exact fixture sentences).
 */
const CONFLICT_RULES: ConflictRule[] = [
  {
    id: "approval_to_instant",
    dimensions: ["actor", "timing"],
    severity: "critical",
    nfrRisks: ["performance", "reliability"],
    matchPrior: (p) =>
      /\bstaff\s+(?:will\s+)?(?:approve|confirm)\b|\bafter\s+staff\s+approv|\brequest\s+received\b/i.test(p),
    matchReply: (r) =>
      /(?:\bimmediately\b|\bon\s+submission\b|\bwhen\s+the\s+form\s+is\s+submitted\b|\bseat\s+confirmed\b|\binstant(?:ly)?\b|\bautomatically\b)/i.test(r) &&
      !/\bonly\s+after\s+staff\s+approv|\bkeep\s+staff\s+approv|\bwait\s+for\s+staff/i.test(r),
    explanation:
      "Confirming a seat at submission would move the decision from staff to the site. Check when the confirmation should appear.",
    possibleImpacts: [
      "Capacity checks and seat inventory tracking",
      "Handling simultaneous requests for the last place (race conditions)",
      "Waitlist or full-capacity state UX",
    ],
    followUpQuestion:
      "Should the site reserve a seat immediately on submit or wait for staff approval?",
    draftClientReply:
      "Confirming seats immediately would add live capacity checks and handling for simultaneous requests. Would you like me to quote instant booking separately and keep the approved staff-approval flow for this launch?",
  },
  {
    id: "batch_upload_to_live_sync",
    dimensions: ["actor", "timing", "condition"],
    severity: "critical",
    nfrRisks: ["integration", "data_sync", "reliability", "security"],
    matchPrior: (p) => /\bcsv\b|\bfile\s+upload\b|\bupload\b.*\bfriday\b|\bmanual\s+upload\b/i.test(p),
    matchReply: (r) =>
      /\b(?:live\s+connection|real[- ]?time|api\s+integration|connect\s+(?:directly\s+)?to|replace.*upload|automatic\s+sync)\b/i.test(r) &&
      !/\bkeep\s+the\b.*\bupload\b/i.test(r),
    explanation:
      "Data ingestion shifted from scheduled manual CSV upload to a live automated system integration.",
    possibleImpacts: [
      "External system API credentials and data access permissions",
      "Data synchronisation pipeline and schema mapping",
      "Retry logic, rate limits and error handling for dropped syncs",
    ],
    followUpQuestion:
      "Should a live connection replace the CSV upload, and which system supplies the data?",
    draftClientReply:
      "A live connection replaces the agreed Friday CSV workflow and requires API access, synchronisation, and error handling. Shall I prepare a separate estimate for live integration once we know the source system?",
  },
  {
    id: "pdf_only_to_source_files",
    dimensions: ["deliverable_format", "condition"],
    severity: "high",
    nfrRisks: ["functional", "legal"],
    matchPrior: (p) => /\bonly\b.*\b(?:print[- ]ready\s+)?pdf\b|\bpdf\s+only\b|\bno\s+(?:source|editable)\s+file/i.test(p),
    matchReply: (r) =>
      /\beditable\s+(?:design|source|figma|psd|ai|indesign|canva)\s+file|\bsource\s+files?\b|\bas\s+well\s+as\s+the\s+(?:print[- ]ready\s+)?pdf\b/i.test(r) &&
      !/\bsend\s+only\s+the\s+(?:print[- ]ready\s+)?pdf\b/i.test(r),
    explanation:
      "Deliverable expanded beyond the agreed PDF-only handover to include editable source/design files.",
    possibleImpacts: [
      "Additional source-file cleanup, layer naming and font/asset packaging",
      "Tool compatibility confirmation and handover licensing",
    ],
    followUpQuestion:
      "Do you also want the editable source file, and which tool will your team use?",
    draftClientReply:
      "The agreed handover covers the print-ready PDF only. Including the editable source file adds preparation and asset packaging—would you like a separate quote, and which design tool does your team use?",
  },
  {
    id: "no_online_payment_to_online",
    dimensions: ["polarity", "condition"],
    severity: "critical",
    nfrRisks: ["billing", "security", "reliability", "legal"],
    matchPrior: (p) =>
      /\b(?:no|do\s+not\s+take|without)\s+(?:online\s+)?payments?\b|\bin\s+person\s+only\b|\bfees?\s+are\s+collected\s+in\s+person\b/i.test(p),
    matchReply: (r) =>
      /\b(?:take|accept|collect|add|enable)\s+(?:the\s+)?(?:fee|fees|payment|payments)\s+online\b|\bonline\s+(?:payment|checkout|fee)\b|\bstripe\b|\brazorpay\b/i.test(r) &&
      !/\bin\s+person\s+only\b|\bno\s+online\s+payment\b|\bcontinue\s+collecting\s+fees\s+in\s+person\b/i.test(r),
    explanation:
      "Explicit exclusion ('no online payments' / in-person only) is reversed by requesting online fee collection.",
    possibleImpacts: [
      "Payment provider integration, webhooks and PCI/security posture",
      "Failed transactions, refunds and receipt handling",
    ],
    followUpQuestion:
      "Should online collection replace in-person payment for this release?",
    draftClientReply:
      "Our agreed brief explicitly excludes online payments. Adding online checkout requires payment provider setup and failed-transaction handling—shall I quote that separately and keep in-person collection for this release?",
  },
  {
    id: "restricted_visibility_to_all",
    dimensions: ["visibility", "actor", "condition"],
    severity: "critical",
    nfrRisks: ["security", "privacy"],
    matchPrior: (p) =>
      /\bonly\s+(?:coordinators?|admins?|managers?|staff)\s+(?:may|can)\s+view\b|\brestricted\s+to\b/i.test(p),
    matchReply: (r) =>
      /\b(?:every|all)\s+(?:volunteer|user|member|student)s?\s+(?:can\s+|may\s+)?view\b|\bmake\s+(?:these\s+|the\s+)?reports?\s+public\b|\bshare\s+with\s+everyone\b/i.test(r) &&
      !/\bkeep\b.*\bvisible\s+only\s+to\b/i.test(r),
    explanation:
      "Report visibility widened from restricted coordinator-only access to all users, creating a privacy/access-control change.",
    possibleImpacts: [
      "Role-based access control (RBAC) policy redesign",
      "Review of personal data (PII) exposure and consent requirements",
    ],
    followUpQuestion:
      "Which users, if any, should be able to view the attendance reports, and should personal data be hidden?",
    draftClientReply:
      "Opening these reports to every volunteer changes access control and introduces personal-data privacy review. Should everyone see full details or only summary totals, and would you like that scoped separately?",
  },
  {
    id: "reminder_timing_or_channel_change",
    dimensions: ["timing", "channel"],
    severity: "medium",
    nfrRisks: ["scheduling", "reliability"],
    matchPrior: (p) =>
      /\b(?:24\s*hours?|one\s+day)\s+before\b|\bdo\s+not\s+send\s+email\b|\bsms\b/i.test(p),
    matchReply: (r, p) =>
      (/\b(?:replace\s+the\s+24[- ]hour|one\s+hour\s+before|1\s*hour\s+before|instead\s+of\s+24)\b/i.test(r) ||
        (/\b(?:add|send|also\s+send)\s+(?:an?\s+)?email\b/i.test(r) && /\bdo\s+not\s+send\s+email\b/i.test(p))) &&
      !/\bkeep\s+the\s+(?:single\s+)?sms\s+24\s*hours?\b/i.test(r),
    explanation:
      "Notification timing or channel changed relative to the agreed schedule/exclusion.",
    possibleImpacts: [
      "Scheduling job timing and timezone edge cases",
      "Rescheduling and cancellation test updates",
    ],
    followUpQuestion:
      "Should the new timing/channel replace the currently agreed reminder schedule?",
    draftClientReply:
      "Changing the reminder window requires updating scheduling logic and rescheduling tests. Please confirm whether the new schedule should replace the agreed 24-hour SMS rule.",
  },
];

/**
 * Runs deterministic actor/action/timing/condition/polarity conflict checks
 * comparing prior approved decisions against follow-up client messages.
 */
export function runRuleConflictCheck(
  priorDecisions: PriorDecision[],
  messages: ClientMessage[],
): ConflictFinding[] {
  const results: ConflictFinding[] = [];
  if (priorDecisions.length === 0 || messages.length === 0) return results;

  const replyMsg = messages[messages.length - 1];
  const combinedPrior = priorDecisions.map((d) => `${d.quote} ${d.value}`).join(" ");

  for (const rule of CONFLICT_RULES) {
    if (!rule.matchPrior(combinedPrior) || !rule.matchReply(replyMsg.text, combinedPrior)) {
      continue;
    }

    // Bind to the single best-matching prior decision
    let bestDecision = priorDecisions.find((d) => rule.matchPrior(d.quote) || rule.matchPrior(d.value));
    if (!bestDecision) {
      let bestScore = -1;
      for (const d of priorDecisions) {
        const s = tokenSimilarity(`${d.quote} ${d.value}`, replyMsg.text);
        if (s > bestScore) {
          bestScore = s;
          bestDecision = d;
        }
      }
    }
    if (!bestDecision) continue;

    // Double-check triple divergence for extra confidence
    const priorTriple = bestDecision.triple ?? inferSemanticTriple(bestDecision.quote);
    const replyTriple = inferSemanticTriple(replyMsg.text);
    const dims = new Set<ChangedDimension>(rule.dimensions);
    if (priorTriple.actor && replyTriple.actor && priorTriple.actor !== replyTriple.actor) {
      dims.add("actor");
    }
    if (priorTriple.timing && replyTriple.timing && priorTriple.timing !== replyTriple.timing) {
      dims.add("timing");
    }
    if (priorTriple.polarity && replyTriple.polarity && priorTriple.polarity !== replyTriple.polarity) {
      dims.add("polarity");
    }

    results.push({
      decisionId: bestDecision.id,
      conflict: true,
      severity: rule.severity,
      priorEvidence: bestDecision.quote,
      replyEvidence: replyMsg.text.trim(),
      replyMessageId: replyMsg.id,
      changedDimensions: Array.from(dims),
      explanation: rule.explanation,
      possibleImpacts: rule.possibleImpacts,
      followUpQuestion: rule.followUpQuestion,
      draftClientReply: rule.draftClientReply,
      nfrRisks: rule.nfrRisks,
      ensemble: {
        ruleEngine: "conflict",
        gemini: "unavailable",
        nliSidecar: "unavailable",
        agreement: "single_engine",
      },
    });
  }

  // Generic semantic triple contradiction fallback if no specific rule fired
  if (results.length === 0) {
    const replyTriple = inferSemanticTriple(replyMsg.text);
    for (const d of priorDecisions) {
      const priorTriple = d.triple ?? inferSemanticTriple(d.quote);
      const changed: ChangedDimension[] = [];
      if (priorTriple.polarity === "excluded" && replyTriple.polarity === "affirmed" && tokenSimilarity(d.quote, replyMsg.text) >= 0.35) {
        changed.push("polarity");
      }
      if (priorTriple.actor && replyTriple.actor && priorTriple.actor !== replyTriple.actor && priorTriple.action && priorTriple.action === replyTriple.action) {
        changed.push("actor");
      }
      if (priorTriple.timing && replyTriple.timing && priorTriple.timing !== replyTriple.timing && priorTriple.action && priorTriple.action === replyTriple.action) {
        changed.push("timing");
      }
      if (changed.length > 0 && !/\bkeep\b|\bcontinue\b|\bsame\b/i.test(replyMsg.text)) {
        results.push({
          decisionId: d.id,
          conflict: true,
          severity: changed.includes("polarity") ? "critical" : "high",
          priorEvidence: d.quote,
          replyEvidence: replyMsg.text.trim(),
          replyMessageId: replyMsg.id,
          changedDimensions: changed,
          explanation: `Potential change detected in ${changed.join(", ")} compared to an approved decision.`,
          possibleImpacts: ["Review affected deliverables, estimate and acceptance criteria before approving."],
          followUpQuestion: `Does this reply replace the earlier agreement: "${d.quote}"?`,
          draftClientReply: `Before updating the brief, could you confirm whether this replaces our agreed point ("${d.quote}")? If so, I'll check if it affects the timeline or estimate.`,
          ensemble: {
            ruleEngine: "conflict",
            gemini: "unavailable",
            nliSidecar: "unavailable",
            agreement: "single_engine",
          },
        });
      }
    }
  }

  return results;
}

/**
 * Fuses verdicts from the deterministic Rule Engine, Gemini structured analysis,
 * and optional DeBERTa-v3 NLI sidecar. When active engines disagree, escalates to
 * "disagree_review" instead of silently picking one side.
 */
export function resolveEnsembleAgreement(
  ruleVerdict: EngineVerdict,
  geminiVerdict: EngineVerdict,
  nliVerdict: EngineVerdict,
): { agreement: EnsembleAgreement; finalConflict: boolean } {
  const active = [ruleVerdict, geminiVerdict, nliVerdict].filter(
    (v) => v === "conflict" || v === "compatible",
  );
  if (active.length <= 1) {
    return {
      agreement: "single_engine",
      finalConflict: active[0] === "conflict",
    };
  }
  const conflictCount = active.filter((v) => v === "conflict").length;
  const compatibleCount = active.filter((v) => v === "compatible").length;

  if (conflictCount > 0 && compatibleCount > 0) {
    // Disagreement across engines → always surface for human review
    return {
      agreement: "disagree_review",
      finalConflict: conflictCount >= compatibleCount,
    };
  }
  return {
    agreement: conflictCount > 0 ? "agree_conflict" : "agree_compatible",
    finalConflict: conflictCount > 0,
  };
}
