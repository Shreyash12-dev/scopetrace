import {
  followupCandidateSchema, followupResponseSchema,
  initialCandidateSchema, initialResponseSchema,
  type FollowupResponse, type InitialResponse, type ReviewRequest,
} from "../contracts/review";
import { ReviewError } from "./review-error";

function matches(message: { id: string; text: string }, source: { messageId: string; quote: string }) {
  return source.messageId === message.id && /\S/.test(source.quote) && message.text.includes(source.quote);
}

export function validatePriorEvidence(request: ReviewRequest) {
  if (request.mode === "followup" && !matches(request.messages[0], request.priorDecisions[0].source)) {
    throw new ReviewError("INVALID_PRIOR", "priorDecisions.0.source");
  }
}

export function verifyReview(
  request: ReviewRequest,
  candidate: unknown,
  makeProposalId: () => string,
): InitialResponse | FollowupResponse {
  if (request.mode === "initial") {
    const parsed = initialCandidateSchema.safeParse(candidate);
    if (!parsed.success) throw new ReviewError("INVALID_OUTPUT");
    const { findings, questions } = parsed.data;
    // The candidate schema checks finding IDs, question text, links and missing topics.
    if (new Set(questions.map((q) => q.decisionId)).size !== questions.length) {
      throw new ReviewError("INVALID_OUTPUT");
    }
    for (const finding of findings) {
      if (finding.source && !matches(request.messages[0], finding.source)) {
        throw new ReviewError("INVALID_OUTPUT");
      }
    }
    const checklistIds = findings
      .filter((f) => f.kind === "deliverable" && f.status === "confirmed")
      .map((f) => f.id);
    const result = initialResponseSchema.safeParse({
      baseVersion: request.baseVersion, findings, checklistIds, questions,
    });
    if (!result.success) throw new ReviewError("INVALID_OUTPUT");
    return result.data;
  }

  validatePriorEvidence(request);
  const prior = request.priorDecisions[0];
  const parsed = followupCandidateSchema.safeParse(candidate);
  if (!parsed.success || parsed.data.decisionId !== prior.id ||
      !matches(request.messages[1], parsed.data.replySource)) {
    throw new ReviewError("INVALID_OUTPUT");
  }
  const proposalId = parsed.data.verdict === "conflict" ? makeProposalId() : null;
  if (proposalId === prior.id) throw new ReviewError("INTERNAL");
  const result = followupResponseSchema.safeParse({
    ...parsed.data, baseVersion: request.baseVersion, previousSource: prior.source, proposalId,
  });
  if (!result.success) throw new ReviewError("INTERNAL");
  return result.data;
}
