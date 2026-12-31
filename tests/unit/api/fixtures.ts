import type { ReviewRequest, FollowupCandidate } from "../../../src/lib/contracts/review";

export const original = { id: "m1", text: "Build a workshop form. Staff approve each place." };
export const reply = { id: "m2", text: "Confirm the place immediately on submission." };
export const prior = {
  id: "d7", status: "confirmed", kind: "decision", value: "Staff approve each place.",
  source: { messageId: original.id, quote: "Staff approve each place." },
} as const;

export const followup = {
  mode: "followup", baseVersion: 1, messages: [original, reply], priorDecisions: [prior],
} satisfies ReviewRequest;

export const conflict: FollowupCandidate = {
  decisionId: prior.id, verdict: "conflict", replySource: { messageId: reply.id, quote: reply.text },
  changedFields: ["condition"], proposed: { kind: "decision", value: "Confirm on submission." },
  possibleImpact: "This could require a capacity check.", question: "Replace the staff approval step?",
  suggestedReply: "Should we reserve a place immediately instead of waiting for staff approval?",
};

export const compatible: FollowupCandidate = {
  decisionId: prior.id, verdict: "compatible",
  replySource: { messageId: reply.id, quote: "Confirm only after staff approve each place." },
  changedFields: [], proposed: null, possibleImpact: null, question: null,
  suggestedReply: "Staff approval still comes first.",
};
export const clarify: FollowupCandidate = {
  ...compatible, verdict: "clarify",
  replySource: { messageId: reply.id, quote: "Can we change the label to Seat confirmed?" },
  question: "When should the new label appear?",
  suggestedReply: "Should we show that label only after approval?",
};

export function forReply(candidate: FollowupCandidate): typeof followup {
  return { ...followup, messages: [original, { ...reply, text: candidate.replySource.quote }] };
}
