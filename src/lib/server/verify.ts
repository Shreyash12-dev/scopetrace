import { WEIGHT_BY_KIND } from "../readiness";
export { computeReadiness } from "../readiness";
import type {
  ClientMessage,
  ConflictFinding,
  Finding,
  PriorDecision,
  RawModelOutput,
  ReviewQuestion,
} from "../contracts";
import { findQuoteSpan, getEnclosingSentence } from "../nlp/clauses";
import {
  computeAmbiguityScore,
  detectNegation,
  detectNfrTags,
  detectVagueTerms,
  inferSemanticTriple,
} from "../nlp/signals";

export interface VerificationResult {
  findings: Finding[];
  checklistIds: string[];
  questions: ReviewQuestion[];
  conflicts: ConflictFinding[];
  rejectedQuoteCount: number;
  rejectedDecisionIdCount: number;
  negatedQuoteGuardCount: number;
  warnings: string[];
}



/**
 * Zero-Hallucination Neuro-Symbolic Verification Firewall:
 * 1. Verifies every non-missing quote exists verbatim in its cited message (and records char offsets).
 * 2. Expands/guards quotes inside negated sentences so "No payments." can NEVER flip to affirmed.
 * 3. Rejects invented quotes and invalid decisionIds.
 * 4. Forces missing findings to value=null, source=null.
 * 5. Restricts checklistIds strictly to confirmed deliverables.
 */
export function verifyModelOutput(
  raw: RawModelOutput,
  messages: ClientMessage[],
  priorDecisions: PriorDecision[],
): VerificationResult {
  const messageMap = new Map(messages.map((m) => [m.id, m.text]));
  const warnings: string[] = [];
  let rejectedQuoteCount = 0;
  let rejectedDecisionIdCount = 0;
  let negatedQuoteGuardCount = 0;

  const verifiedFindings: Finding[] = [];
  const validIds = new Set<string>(priorDecisions.map((d) => d.id));

  for (const item of raw.findings) {
    if (item.status === "missing") {
      verifiedFindings.push({
        id: item.id,
        status: "missing",
        kind: item.kind,
        value: null,
        source: null,
        nfrTags: item.nfrTags ?? [],
        vaguenessTerms: [],
        ambiguityScore: 1,
        confidence: item.confidence ?? 0.75,
        weight: WEIGHT_BY_KIND[item.kind],
        riskNote: item.riskNote,
      });
      validIds.add(item.id);
      continue;
    }

    if (!item.source || !item.source.quote?.trim()) {
      rejectedQuoteCount += 1;
      warnings.push(`Rejected finding "${item.id}" because no source quote was provided.`);
      continue;
    }

    const msgText = messageMap.get(item.source.messageId);
    if (!msgText) {
      rejectedQuoteCount += 1;
      warnings.push(`Rejected finding "${item.id}" because message "${item.source.messageId}" does not exist.`);
      continue;
    }

    const span = findQuoteSpan(msgText, item.source.quote);
    if (!span) {
      rejectedQuoteCount += 1;
      warnings.push(
        `Rejected invented quote on "${item.id}": "${item.source.quote.slice(0, 60)}" not found in ${item.source.messageId}.`,
      );
      continue;
    }

    // Negation-boundary context check: protect against partial quote inversion
    // An exact quote can already include the sentence terminator. Starting the
    // forward scan beyond it would attach the next sentence's negation.
    const end = /[.!?\n]$/.test(msgText.slice(span.charStart, span.charEnd))
      ? span.charEnd - 1 : span.charEnd;
    const enclosing = getEnclosingSentence(msgText, span.charStart, end);
    const quoteHasNeg = detectNegation(item.source.quote);
    const sentenceHasNeg = detectNegation(enclosing.sentence);
    let finalQuote = msgText.slice(span.charStart, span.charEnd);
    let finalStart = span.charStart;
    let finalEnd = span.charEnd;
    let finalKind = item.kind;
    const finalTriple = item.triple ?? inferSemanticTriple(enclosing.sentence);

    if (sentenceHasNeg && !quoteHasNeg) {
      negatedQuoteGuardCount += 1;
      finalQuote = enclosing.sentence;
      finalStart = enclosing.start;
      finalEnd = enclosing.end;
      if (finalKind === "deliverable") {
        finalKind = "exclusion";
      }
      finalTriple.polarity = "excluded";
      warnings.push(
        `Negation guard expanded quote on "${item.id}" to enclosing sentence "${finalQuote}" to preserve exclusion context.`,
      );
    } else if (sentenceHasNeg) {
      finalTriple.polarity = "excluded";
      if (finalKind === "deliverable") {
        negatedQuoteGuardCount += 1;
        finalKind = "exclusion";
      }
    }

    // Vagueness check: downgrade "confirmed" vague dates/terms to "unclear"
    const vagueness = Array.from(
      new Set([...(item.vaguenessTerms ?? []), ...detectVagueTerms(finalQuote)]),
    );
    let finalStatus = item.status;
    if (
      finalStatus === "confirmed" &&
      finalKind === "date" &&
      /\b(?:soon|asap|quickly|later|eventually|tbd)\b/i.test(finalQuote)
    ) {
      finalStatus = "unclear";
    }

    const nfrTags = Array.from(
      new Set([...(item.nfrTags ?? []), ...detectNfrTags(enclosing.sentence)]),
    );

    verifiedFindings.push({
      id: item.id,
      status: finalStatus,
      kind: finalKind,
      value: finalStatus === "unclear" && finalKind === "date" ? null : item.value,
      source: {
        messageId: item.source.messageId,
        quote: finalQuote,
        charStart: finalStart,
        charEnd: finalEnd,
      },
      triple: finalTriple,
      nfrTags,
      vaguenessTerms: vagueness,
      ambiguityScore: item.ambiguityScore ?? computeAmbiguityScore(finalQuote),
      confidence: item.confidence ?? (span.exact ? 0.92 : 0.78),
      weight: WEIGHT_BY_KIND[finalKind],
      riskNote: item.riskNote,
    });
    validIds.add(item.id);
  }

  // Checklist strictly contains confirmed deliverables
  const checklistIds = verifiedFindings
    .filter((f) => f.status === "confirmed" && f.kind === "deliverable")
    .map((f) => f.id);

  // Verify question decisionId referential integrity & prioritize via VoI
  const verifiedQuestions: ReviewQuestion[] = [];
  const findingById = new Map(verifiedFindings.map((f) => [f.id, f]));

  for (let i = 0; i < raw.questions.length; i += 1) {
    const q = raw.questions[i];
    if (!validIds.has(q.decisionId)) {
      rejectedDecisionIdCount += 1;
      warnings.push(`Rejected question referencing unknown decisionId "${q.decisionId}".`);
      continue;
    }
    const target = findingById.get(q.decisionId);
    const isCritical =
      target?.status === "missing" ||
      target?.nfrTags?.includes("billing") ||
      target?.nfrTags?.includes("security") ||
      target?.nfrTags?.includes("privacy") ||
      /\b(?:seat|reserve|payment|live|online|access|view|editable|replace)\b/i.test(q.text);
    const voiScore = computeVoiScore(q.text, target);
    verifiedQuestions.push({
      id: `q${verifiedQuestions.length + 1}`,
      decisionId: q.decisionId,
      text: q.text,
      priority: q.priority ?? (isCritical ? "critical" : target?.status === "unclear" ? "high" : "medium"),
      rationale: q.rationale,
      voiScore,
    });
  }

  verifiedQuestions.sort((a, b) => (b.voiScore ?? 0) - (a.voiScore ?? 0));

  // Verify conflicts reference real decisionIds & real message quotes
  const verifiedConflicts: ConflictFinding[] = [];
  for (const c of raw.conflicts ?? []) {
    if (!validIds.has(c.decisionId)) {
      rejectedDecisionIdCount += 1;
      warnings.push(`Rejected conflict referencing unknown decisionId "${c.decisionId}".`);
      continue;
    }
    const replyMsg = messageMap.get(c.replyMessageId);
    if (!replyMsg || !findQuoteSpan(replyMsg, c.replyEvidence)) {
      rejectedQuoteCount += 1;
      warnings.push(
        `Rejected conflict on "${c.decisionId}" because reply quote was not found verbatim in ${c.replyMessageId}.`,
      );
      continue;
    }
    verifiedConflicts.push({
      ...c,
      ensemble: {
        ruleEngine: "unavailable",
        gemini: c.conflict ? "conflict" : "compatible",
        nliSidecar: "unavailable",
        agreement: "single_engine",
      },
    });
  }

  return {
    findings: verifiedFindings,
    checklistIds,
    questions: verifiedQuestions,
    conflicts: verifiedConflicts,
    rejectedQuoteCount,
    rejectedDecisionIdCount,
    negatedQuoteGuardCount,
    warnings,
  };
}

function computeVoiScore(questionText: string, finding?: Finding): number {
  let score = 0.35;
  if (finding?.status === "missing") score += 0.25;
  if (finding?.status === "unclear") score += 0.15;
  if (finding?.kind === "date") score += 0.1;
  if (finding?.kind === "decision") score += 0.2;
  if (/\b(?:reserve|seat|payment|billing|online|live|sync|editable|access|view|replace|security|privacy|approve)\b/i.test(questionText)) {
    score += 0.2;
  }
  if (finding?.nfrTags?.some((t) => t === "security" || t === "privacy" || t === "billing" || t === "integration")) {
    score += 0.1;
  }
  return Math.min(1, Math.round(score * 100) / 100);
}
