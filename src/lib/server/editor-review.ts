import {
  ReviewRequestSchema, ReviewResponseSchema, PriorDecisionSchema,
  type ConflictFinding, type ReviewRequest as AppRequest,
} from "../contracts";
import type { FollowupResponse, InitialResponse } from "../contracts/review";
import { runLocalHeuristicReview } from "../nlp/heuristic";
import { computeReadiness, verifyModelOutput } from "./verify";
import { resolveEnsembleAgreement, runRuleConflictCheck } from "./diff";
import { ReviewError } from "./review-error";

// The existing editor explicitly selects a review engine and sends its own
// history format. Never reinterpret a failed C1 parse as an editor request.
const editorSchema = ReviewRequestSchema.strict().extend({
  priorDecisions: PriorDecisionSchema.strict().array().max(100),
  messages: ReviewRequestSchema.shape.messages.element.strict().array().min(1).max(30),
});

export function editorRequest(body: unknown): AppRequest | undefined {
  if (!body || typeof body !== "object" || !("engineMode" in body)) return;
  const parsed = editorSchema.safeParse(body);
  if (!parsed.success) throw new ReviewError("INVALID_REQUEST");
  const req = parsed.data;
  if (req.messages.some((m) => !m.text.trim() || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(m.id)) ||
      new Set(req.messages.map((m) => m.id)).size !== req.messages.length ||
      new Set(req.priorDecisions.map((d) => d.id)).size !== req.priorDecisions.length) {
    throw new ReviewError("INVALID_REQUEST");
  }
  if (req.mode === "initial") {
    if (req.messages.length !== 1 || req.baseVersion || req.priorDecisions.length) {
      throw new ReviewError("INVALID_REQUEST");
    }
  } else {
    if (req.baseVersion < 1 || req.messages.length < 2 || !req.priorDecisions.length) {
      throw new ReviewError("INVALID_REQUEST");
    }
    const history = req.messages.slice(0, -1);
    for (const d of req.priorDecisions) {
      if (d.status !== "confirmed" || !d.quote.trim() ||
          !history.some((m) => m.id === d.messageId && m.text.includes(d.quote))) {
        throw new ReviewError("INVALID_PRIOR", "priorDecisions");
      }
    }
  }
  return req;
}

export function selectedReview(req: AppRequest) {
  if (req.mode === "initial") {
    return { mode: req.mode, messages: req.messages, baseVersion: req.baseVersion, priorDecisions: [] };
  }
  const { id, kind, value, status, messageId, quote } = req.priorDecisions[0];
  return {
    mode: req.mode, baseVersion: req.baseVersion,
    messages: [req.messages.find((m) => m.id === messageId), req.messages.at(-1)],
    priorDecisions: [{
      id, kind: kind === "acceptance_criteria" ? "constraint" : kind,
      status, value, source: { messageId, quote },
    }],
  };
}

export function localEditorResult(req: AppRequest) {
  const result = runLocalHeuristicReview(req);
  if (result.meta && req.engineMode !== "local_only") {
    result.meta.warnings.push("Gemini is unavailable. Reviewed using local rules only.");
  }
  return ReviewResponseSchema.parse(result);
}

function comparison(data: FollowupResponse): ConflictFinding {
  const conflict = data.verdict === "conflict";
  const dimensions = {
    action: "action", actor: "actor", timing: "timing", condition: "condition",
    access: "visibility", format: "deliverable_format", exclusion: "polarity", method: "channel",
  } as const;
  return {
    decisionId: data.decisionId, verdict: data.verdict, conflict,
    severity: conflict ? "high" : data.verdict === "clarify" ? "low" : "none",
    priorEvidence: data.previousSource.quote, replyEvidence: data.replySource.quote,
    replyMessageId: data.replySource.messageId,
    changedDimensions: data.changedFields.map((key) => dimensions[key]),
    explanation: data.proposed ? "Proposed change: " + data.proposed.value : data.suggestedReply,
    possibleImpacts: data.possibleImpact ? [data.possibleImpact] : [],
    followUpQuestion: data.question, draftClientReply: data.suggestedReply,
  };
}

export function editorResult(req: AppRequest, result: InitialResponse | FollowupResponse, started: number) {
  const verified = verifyModelOutput(
    "verdict" in result ? { findings: [], questions: [], conflicts: [comparison(result)] } : result,
    req.messages, req.priorDecisions,
  );
  const conflicts = new Map<string, ConflictFinding>();
  if ("verdict" in result) {
    for (const item of verified.conflicts) {
      conflicts.set(item.decisionId, { ...item, verdict: result.verdict });
    }
    if (req.engineMode === "hybrid") {
      for (const rule of runRuleConflictCheck(req.priorDecisions, req.messages)) {
        const existing = conflicts.get(rule.decisionId);
        const gemini = existing?.verdict === "clarify" ? "unclear" :
          existing ? existing.conflict ? "conflict" : "compatible" : "unavailable";
        conflicts.set(rule.decisionId, {
          ...(existing ?? rule),
          changedDimensions: Array.from(new Set([...(existing?.changedDimensions ?? []), ...rule.changedDimensions])),
          possibleImpacts: Array.from(new Set([...(existing?.possibleImpacts ?? []), ...rule.possibleImpacts])),
          ensemble: {
            ruleEngine: "conflict", gemini, nliSidecar: "unavailable",
            agreement: resolveEnsembleAgreement("conflict", gemini, "unavailable").agreement,
          },
        });
      }
    }
  }
  const finalConflicts = Array.from(conflicts.values());
  const { readiness, riskLevel } = computeReadiness(verified.findings, finalConflicts);
  return ReviewResponseSchema.parse({
    baseVersion: result.baseVersion, findings: verified.findings, checklistIds: verified.checklistIds,
    questions: verified.questions, conflicts: finalConflicts, readiness, riskLevel,
    meta: {
      engine: "gemini", model: process.env.GEMINI_MODEL, sidecarUsed: false, sidecarStatus: "skipped",
      latencyMs: Math.round(performance.now() - started),
      promptVersion: (req.engineMode === "gemini_baseline" ? "baseline-" : "review-") + req.mode,
      rejectedQuoteCount: verified.rejectedQuoteCount,
      rejectedDecisionIdCount: verified.rejectedDecisionIdCount,
      negatedQuoteGuardCount: verified.negatedQuoteGuardCount,
      piiRedactedCount: req.piiRedactedCount, warnings: verified.warnings,
    },
  });
}
