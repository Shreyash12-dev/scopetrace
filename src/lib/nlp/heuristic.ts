import type {
  Finding,
  PriorDecision,
  ReviewQuestion,
  ReviewRequest,
  ReviewResponse,
} from "../contracts";
import { segmentClauses } from "./clauses";
import {
  classifyClauseKind,
  computeAmbiguityScore,
  detectNegation,
  detectNfrTags,
  detectVagueTerms,
  inferSemanticTriple,
} from "./signals";
import { computeReadiness } from "../server/verify";
import { runRuleConflictCheck } from "../server/diff";

/**
 * Transparent local-only heuristic NLP engine (zero network egress, zero canned responses).
 * Used when the user selects Local-Only Privacy Mode or when GEMINI_API_KEY is not configured.
 */
export function runLocalHeuristicReview(req: ReviewRequest): ReviewResponse {
  const start = performance.now();
  const findings: Finding[] = [];
  const questions: ReviewQuestion[] = [];
  let fIdx = 1;

  const hasDate = req.messages.some((m) =>
    /\b(?:\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*|\d{4}-\d{2}-\d{2}|next\s+week|friday|monday)\b/i.test(
      m.text,
    ),
  );
  const hasAcceptanceCriteria = req.messages.some((m) =>
    /\b(?:done\s+when|acceptance\s+criteria|success\s+means|approved\s+when|sign[- ]off)\b/i.test(
      m.text,
    ),
  );
  const hasRegistrationOrBooking = req.messages.some((m) =>
    /\b(?:registration|sign[- ]?up|booking|enrolment|enrollment|form)\b/i.test(m.text),
  );
  const hasStaffApprovalMention = req.messages.some((m) =>
    /\b(?:staff\s+approve|staff\s+will\s+confirm|reserve\s+a\s+seat|immediately|on\s+submission)\b/i.test(
      m.text,
    ),
  );
  const hasContentOwner = req.messages.some((m) =>
    /\b(?:we['’]?ll\s+(?:send|supply|provide)|we\s+will\s+(?:send|supply|provide)|client\s+(?:will|supplies|provides))\b/i.test(
      m.text,
    ),
  );

  for (const msg of req.messages) {
    const clauses = segmentClauses(msg.id, msg.text);
    for (const clause of clauses) {
      const id = `d${fIdx++}`;
      const vagueTerms = detectVagueTerms(clause.text);
      const isNegated = detectNegation(clause.text);
      const ambiguity = computeAmbiguityScore(clause.text);
      const kind = classifyClauseKind(clause.text);
      const nfrTags = detectNfrTags(clause.text);
      const triple = inferSemanticTriple(clause.text);

      let status: Finding["status"] = "confirmed";
      if (vagueTerms.length > 0 && !isNegated) {
        status = "unclear";
      }
      if (kind === "date" && !hasDate && /\b(?:soon|asap|quickly|later)\b/i.test(clause.text)) {
        status = "unclear";
      }

      const value =
        status === "unclear" && kind === "date"
          ? null
          : isNegated
            ? `Excluded: ${clause.text.replace(/[.!?]+$/, "")}`
            : clause.text.replace(/[.!?]+$/, "");

      findings.push({
        id,
        status,
        kind: isNegated && kind === "deliverable" ? "exclusion" : kind,
        value,
        source: {
          messageId: msg.id,
          quote: clause.text,
          charStart: clause.charStart,
          charEnd: clause.charEnd,
        },
        triple,
        nfrTags,
        vaguenessTerms: vagueTerms,
        ambiguityScore: ambiguity,
        confidence: isNegated ? 0.9 : status === "unclear" ? 0.72 : 0.82,
        weight: kind === "deliverable" ? 30 : kind === "date" ? 20 : 15,
        riskNote:
          nfrTags.includes("security") || nfrTags.includes("privacy")
            ? "Access-control or personal-data implication detected."
            : undefined,
      });

      if (status === "unclear") {
        questions.push({
          id: `q${questions.length + 1}`,
          decisionId: id,
          text:
            kind === "date"
              ? "What exact target date must this be delivered or go live?"
              : `Can you define what "${vagueTerms[0] ?? clause.text}" means in concrete, testable terms?`,
          priority: kind === "date" ? "high" : "medium",
          rationale: `Vague wording detected (${vagueTerms.join(", ") || "ambiguous phrasing"}).`,
          voiScore: kind === "date" ? 0.72 : 0.58,
        });
      }
    }
  }

  // Explicit missing decisions (source: null, value: null)
  if (req.mode === "initial") {
    if (hasRegistrationOrBooking && !hasStaffApprovalMention) {
      const id = `d${fIdx++}`;
      findings.push({
        id,
        status: "missing",
        kind: "decision",
        value: null,
        source: null,
        nfrTags: ["reliability", "performance"],
        ambiguityScore: 1,
        weight: 30,
        riskNote: "Seat reservation vs. staff confirmation drastically changes engineering scope.",
      });
      questions.unshift({
        id: `q${questions.length + 1}`,
        decisionId: id,
        text: "Should submitting the form reserve a seat immediately, or should staff confirm each request?",
        priority: "critical",
        rationale: "Instant booking requires capacity checks and concurrency handling.",
        voiScore: 0.95,
      });
    }

    if (!hasDate && !findings.some((f) => f.kind === "date")) {
      const id = `d${fIdx++}`;
      findings.push({
        id,
        status: "missing",
        kind: "date",
        value: null,
        source: null,
        nfrTags: ["scheduling"],
        ambiguityScore: 1,
        weight: 20,
      });
      questions.push({
        id: `q${questions.length + 1}`,
        decisionId: id,
        text: "What is the target deadline or launch date?",
        priority: "high",
        rationale: "No delivery date is specified in the request.",
        voiScore: 0.78,
      });
    }

    if (!hasContentOwner && req.messages.some((m) => /\b(?:site|website|page|poster|app)\b/i.test(m.text))) {
      const id = `d${fIdx++}`;
      findings.push({
        id,
        status: "missing",
        kind: "responsibility",
        value: null,
        source: null,
        nfrTags: ["functional"],
        ambiguityScore: 1,
        weight: 15,
      });
      questions.push({
        id: `q${questions.length + 1}`,
        decisionId: id,
        text: "Who will provide the final copy, images, and brand assets?",
        priority: "medium",
        rationale: "Content ownership is unspecified.",
        voiScore: 0.56,
      });
    }

    if (!hasAcceptanceCriteria) {
      const id = `d${fIdx++}`;
      findings.push({
        id,
        status: "missing",
        kind: "acceptance_criteria",
        value: null,
        source: null,
        nfrTags: ["usability", "reliability"],
        ambiguityScore: 1,
        weight: 15,
      });
      questions.push({
        id: `q${questions.length + 1}`,
        decisionId: id,
        text: "What defines 'done' and who signs off on the final deliverable?",
        priority: "medium",
        rationale: "Missing acceptance criteria leads to scope disputes at handover.",
        voiScore: 0.62,
      });
    }
  }

  // Follow-up conflict checks against priorDecisions
  const effectivePrior: PriorDecision[] = req.priorDecisions;
  const conflicts =
    req.mode === "followup" && effectivePrior.length > 0
      ? runRuleConflictCheck(effectivePrior, req.messages)
      : [];

  for (const c of conflicts) {
    if (c.followUpQuestion && !questions.some((q) => q.text === c.followUpQuestion)) {
      questions.unshift({
        id: `q${questions.length + 1}`,
        decisionId: c.decisionId,
        text: c.followUpQuestion,
        priority: c.severity === "critical" ? "critical" : "high",
        rationale: c.explanation,
        voiScore: c.severity === "critical" ? 0.98 : 0.85,
      });
    }
  }

  const checklistIds = findings
    .filter((f) => f.status === "confirmed" && f.kind === "deliverable")
    .map((f) => f.id);

  questions.sort((a, b) => (b.voiScore ?? 0) - (a.voiScore ?? 0));

  const { readiness, riskLevel } = computeReadiness(findings, conflicts);

  const confirmedCount = findings.filter((f) => f.status === "confirmed").length;
  const unclearCount = findings.filter((f) => f.status === "unclear").length;
  const missingCount = findings.filter((f) => f.status === "missing").length;

  return {
    baseVersion: req.baseVersion,
    findings,
    checklistIds,
    questions,
    conflicts,
    readiness,
    riskLevel,
    draftBriefSummary: `Local heuristic analysis found ${confirmedCount} confirmed item(s), ${unclearCount} unclear phrase(s), and ${missingCount} missing decision(s)${conflicts.length ? ` plus ${conflicts.length} potential scope conflict(s)` : ""}.`,
    meta: {
      engine: "local_heuristic",
      model: "scopetrace-local-nlp-v1",
      sidecarUsed: false,
      sidecarStatus: "skipped",
      latencyMs: Math.max(1, Math.round(performance.now() - start)),
      promptVersion: "local-rules-v1",
      rejectedQuoteCount: 0,
      rejectedDecisionIdCount: 0,
      negatedQuoteGuardCount: 0,
      piiRedactedCount: req.piiRedactedCount,
      warnings: [],
    },
  };
}
