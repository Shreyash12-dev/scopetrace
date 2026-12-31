import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import request from "../../../docs/example-request.json";
import response from "../../../docs/example-response.json";
import {
  errorResponseSchema,
  followupCandidateSchema,
  followupResponseSchema,
  initialCandidateSchema,
  initialResponseSchema,
  reviewRequestSchema,
  type FollowupCandidate,
  type ReviewRequest,
} from "../../../src/lib/contracts/review";

const original = { id: "m1", text: "Deliver the guide as PDF only." };
const reply = { id: "m2", text: "Please include an editable copy too." };
const prior = {
  id: "d1", kind: "deliverable", status: "confirmed", value: "PDF guide only",
  source: { messageId: original.id, quote: original.text },
} as const;
const followup = {
  mode: "followup", baseVersion: 3, messages: [original, reply], priorDecisions: [prior],
} satisfies ReviewRequest;

describe("C1 review requests", () => {
  test("preserves both initial examples and accepts one approved decision", () => {
    expect(reviewRequestSchema.parse(request)).toStrictEqual(request);
    expect(initialResponseSchema.parse(response)).toStrictEqual(response);
    expect(reviewRequestSchema.parse(followup)).toStrictEqual(followup);
  });

  test("counts JS string units and preserves whitespace, Unicode and line breaks", () => {
    const text = " \r\n" + "🎨".repeat(2998) + "\t";
    const input = { ...request, messages: [{ id: "Z".repeat(64), text }] };
    expect(reviewRequestSchema.parse(input)).toStrictEqual(input);
    expect(reviewRequestSchema.safeParse({
      ...request, messages: [{ ...original, text: text + "!" }],
    }).success).toBe(false);
    const quote = " " + "é".repeat(997) + "\r\n";
    const finding = { ...prior, value: "v".repeat(600), source: { ...prior.source, quote } };
    const data = { ...followup, baseVersion: Number.MAX_SAFE_INTEGER, priorDecisions: [finding] };
    expect(reviewRequestSchema.parse(data)).toStrictEqual(data);
  });

  test.each([
    ["unknown mode", { ...request, mode: "draft" }],
    ["extra key", { ...request, model: "test" }],
    ["nested extra key", { ...request, messages: [{ ...original, role: "user" }] }],
    ["blank text", { ...request, messages: [{ ...original, text: " \n\t" }] }],
    ["invalid ID", { ...request, messages: [{ ...original, id: "1bad" }] }],
    ["long ID", { ...request, messages: [{ ...original, id: "a".repeat(65) }] }],
    ["missing message", { ...request, messages: [] }],
    ["two initial messages", { ...request, messages: [original, reply] }],
    ["initial prior", { ...request, priorDecisions: [prior] }],
    ["initial version", { ...request, baseVersion: 1 }],
    ["missing reply", { ...followup, messages: [original] }],
    ["duplicate ID", { ...followup, messages: [original, { ...reply, id: original.id }] }],
    ["extra message", { ...followup, messages: [original, reply, { ...reply, id: "m3" }] }],
    ["no decision", { ...followup, priorDecisions: [] }],
    ["two decisions", { ...followup, priorDecisions: [prior, { ...prior, id: "d2" }] }],
    ["unconfirmed prior", { ...followup, priorDecisions: [{ ...prior, status: "unclear", value: null }] }],
  ] as const)("rejects %s", (_, data) => {
    expect(reviewRequestSchema.safeParse(data).success).toBe(false);
  });

  test.each([0, -1, 0.1, Number.MAX_SAFE_INTEGER + 1, "1"])("rejects follow-up version %j", (baseVersion) => {
    expect(reviewRequestSchema.safeParse({ ...followup, baseVersion }).success).toBe(false);
  });
});

describe("C1 initial results", () => {
  const candidate = { findings: response.findings, questions: response.questions };
  test("keeps HTTP metadata out of model output and retains candidate checks on HTTP results", () => {
    expect(initialCandidateSchema.parse(candidate)).toStrictEqual(candidate);
    expect(initialCandidateSchema.safeParse(response).success).toBe(false);
    expect(initialResponseSchema.safeParse(candidate).success).toBe(false);
    expect(initialResponseSchema.safeParse({ ...response, checklistIds: ["d1", "d1"] }).success).toBe(false);
    expect(initialResponseSchema.safeParse({ ...response, questions: [] }).success).toBe(false);
  });

  test("caps independent findings at 30 and questions at three", () => {
    const findings = Array.from({ length: 30 }, (_, i) => ({ ...prior, id: "f" + i }));
    expect(initialCandidateSchema.safeParse({ findings, questions: [] }).success).toBe(true);
    expect(initialCandidateSchema.safeParse({ findings: [...findings, prior], questions: [] }).success).toBe(false);
    const gaps = findings.slice(0, 4).map(({ id }) => ({ ...response.findings[3], id }));
    const questions = gaps.map(({ id }) => ({ decisionId: id, text: "Which option for " + id + "?" }));
    expect(initialCandidateSchema.safeParse({ findings: gaps, questions }).success).toBe(false);
  });

  test.each([
    { ...prior, value: null },
    { ...prior, value: "🎨".repeat(300) + "x" },
    { ...prior, source: null },
    { ...prior, status: "unclear" },
    { ...prior, status: "missing", value: null },
    { ...prior, source: { ...prior.source, quote: "🎨".repeat(500) + "x" } },
    { ...prior, source: { ...prior.source, messageId: "wrong id" } },
  ])("rejects invalid finding %#", (finding) => {
    expect(initialCandidateSchema.safeParse({ findings: [finding], questions: [] }).success).toBe(false);
  });
});

describe("C1 follow-up results", () => {
  const compatible: FollowupCandidate = {
    decisionId: prior.id, verdict: "compatible",
    replySource: { messageId: reply.id, quote: "Keep the PDF only." },
    changedFields: [], proposed: null, possibleImpact: null, question: null,
    suggestedReply: "We will keep the PDF-only handover.",
  };
  const clarify: FollowupCandidate = {
    ...compatible, verdict: "clarify",
    replySource: { messageId: reply.id, quote: "Maybe another format?" },
    question: "Which format do you need?", suggestedReply: "Would you like a different format?",
  };
  const conflict: FollowupCandidate = {
    ...compatible, verdict: "conflict", changedFields: ["format"],
    replySource: { messageId: reply.id, quote: reply.text },
    proposed: { kind: "deliverable", value: "PDF and an editable copy" },
    possibleImpact: "This may add preparation time.",
    question: "Should we include the editable copy?",
    suggestedReply: "Please confirm whether you want both files.",
  };
  const metadata = { baseVersion: 3, previousSource: prior.source };

  test.each([compatible, clarify, conflict])("accepts $verdict with the correct server fields", (data) => {
    const proposalId = data.verdict === "conflict" ? "p_42" : null;
    const result = { ...data, ...metadata, proposalId };
    expect(followupCandidateSchema.parse(data)).toStrictEqual(data);
    expect(followupResponseSchema.parse(result)).toStrictEqual(result);
    expect(followupCandidateSchema.safeParse(result).success).toBe(false);
    expect(followupResponseSchema.safeParse({
      ...result, proposalId: proposalId ? null : "p_42",
    }).success).toBe(false);
  });

  test.each([
    { ...compatible, changedFields: ["action"] },
    { ...compatible, question: "Ready?" },
    { ...clarify, question: null },
    { ...clarify, possibleImpact: "Maybe." },
    { ...clarify, proposed: conflict.proposed },
    { ...conflict, changedFields: [] },
    { ...conflict, changedFields: ["format", "format"] },
    { ...conflict, changedFields: ["price"] },
    { ...conflict, proposed: null },
    { ...conflict, proposed: { ...conflict.proposed, value: " " } },
    { ...conflict, question: null },
    { ...conflict, possibleImpact: undefined },
    { ...conflict, suggestedReply: "\n" },
    { ...conflict, replySource: { ...conflict.replySource, extra: true } },
  ])("rejects malformed follow-up %# in both schemas", (data) => {
    expect(followupCandidateSchema.safeParse(data).success).toBe(false);
    const proposalId = data.verdict === "conflict" ? "p_42" : null;
    expect(followupResponseSchema.safeParse({ ...data, ...metadata, proposalId }).success).toBe(false);
  });

  test.each(["question", "possibleImpact", "suggestedReply"])("bounds %s", (key) => {
    expect(followupCandidateSchema.safeParse({ ...conflict, [key]: "x".repeat(601) }).success).toBe(false);
  });

  test.each(["p_", "wrong", "p_!"])("rejects invalid proposal ID %s", (proposalId) => {
    expect(followupResponseSchema.safeParse({ ...conflict, ...metadata, proposalId }).success).toBe(false);
  });
});

test("error details use a strict nested object with an optional field", () => {
  const error = { code: "INVALID_REQUEST", message: "Choose one decision." };
  expect(errorResponseSchema.parse({ error })).toStrictEqual({ error });
  expect(errorResponseSchema.safeParse(error).success).toBe(false);
  expect(errorResponseSchema.safeParse({ error: { ...error, field: " " } }).success).toBe(false);
  expect(errorResponseSchema.safeParse({ error: { ...error, stack: "internal" } }).success).toBe(false);
});

test("the five published JSON examples match the contract and checked-in fixtures", () => {
  const doc = readFileSync(new URL("../../../docs/review-api.md", import.meta.url), "utf8");
  const examples = Array.from(doc.matchAll(/~~~json\s+([\s\S]*?)~~~/g), ([, json]) => JSON.parse(json));
  expect(examples).toHaveLength(5);
  expect(reviewRequestSchema.parse(examples[0])).toStrictEqual(request);
  expect(initialResponseSchema.parse(examples[1])).toStrictEqual(response);
  const input = reviewRequestSchema.parse(examples[2]);
  if (input.mode !== "followup") throw new Error("Expected follow-up example");
  const result = followupResponseSchema.parse(examples[3]);
  expect(result.baseVersion).toBe(input.baseVersion);
  expect(result.decisionId).toBe(input.priorDecisions[0].id);
  expect(result.previousSource).toEqual(input.priorDecisions[0].source);
  expect(result.previousSource.messageId).toBe(input.messages[0].id);
  expect(input.messages[0].text).toContain(result.previousSource.quote);
  expect(result.replySource.messageId).toBe(input.messages[1].id);
  expect(input.messages[1].text).toContain(result.replySource.quote);
  expect(errorResponseSchema.parse(examples[4])).toStrictEqual(examples[4]);
});
