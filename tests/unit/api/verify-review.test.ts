import { expect, test, vi } from "vitest";
import { reviewRequestSchema } from "../../../src/lib/contracts/review";
import { validatePriorEvidence, verifyReview } from "../../../src/lib/server/verify-review";
import request from "../../../docs/example-request.json";
import response from "../../../docs/example-response.json";
import { clarify, compatible, conflict, followup, forReply, prior, reply } from "./fixtures";

const initial = reviewRequestSchema.parse(request);
const { findings, questions } = response;
const candidate = { findings, questions };
const source = findings[0].source!;
const id = () => "p_case";

test("derives ordered tasks, preserving uncertainty, missing topics and exclusions", () => {
  const before = structuredClone({ initial, candidate });
  expect(verifyReview(initial, candidate, id)).toStrictEqual(response);
  const extra = { ...findings[0], id: "a" };
  expect(verifyReview(initial, { ...candidate, findings: [...findings, extra] }, id))
    .toMatchObject({ checklistIds: ["d1", "a"] });
  expect({ initial, candidate }).toStrictEqual(before);
});

test("accepts exact mixed case and a complete brief with no questions", () => {
  const data = { findings: [findings[0]], questions: [] };
  expect(verifyReview(initial, data, id)).toMatchObject({ checklistIds: ["d1"], questions: [] });
});

test.each([
  { ...candidate, checklistIds: ["d2"] },
  { ...candidate, findings: [...findings, findings[0]] },
  { ...candidate, questions: [] },
  { ...candidate, questions: [...questions, { ...questions[1], text: "By which day?" }] },
  { ...candidate, questions: [questions[0], { ...questions[1], text: questions[0].text.toUpperCase() }] },
  { ...candidate, questions: [...questions, { decisionId: "d99", text: "Missing?" }] },
  { ...candidate, questions: [...questions, { decisionId: "d1", text: "Already confirmed?" }] },
  ...["", " ", "Private marker", source.quote.toLowerCase(), "Build a site", "Build a workshop site!"]
    .map((quote) => ({ findings: [{ ...findings[0], source: { ...source, quote } }], questions: [] })),
  { findings: [{ ...findings[0], source: { ...source, messageId: "m99" } }], questions: [] },
])("rejects ungrounded initial candidate %#", (data) => {
  expect(() => verifyReview(initial, data, id)).toThrow(expect.objectContaining({ code: "INVALID_OUTPUT" }));
});

test.each([compatible, clarify, conflict])("returns verified $verdict without mutation", (data) => {
  const input = forReply(data);
  const before = structuredClone({ input, data });
  const makeId = vi.fn(id);
  const result = verifyReview(input, data, makeId);
  expect(result).toStrictEqual({
    ...data, baseVersion: 1, previousSource: prior.source,
    proposalId: data.verdict === "conflict" ? "p_case" : null,
  });
  expect(makeId).toHaveBeenCalledTimes(data.verdict === "conflict" ? 1 : 0);
  expect({ input, data }).toStrictEqual(before);
});

test.each([{ ...prior.source, messageId: "m2" }, { ...prior.source, quote: reply.text }])(
  "distinguishes bad client evidence before and after transport %#", (badSource) => {
    const input = reviewRequestSchema.parse({ ...followup, priorDecisions: [{ ...prior, source: badSource }] });
    for (const check of [() => validatePriorEvidence(input), () => verifyReview(input, conflict, id)]) {
      expect(check).toThrow(expect.objectContaining({ code: "INVALID_PRIOR", status: 400 }));
    }
  },
);

test.each([
  { ...conflict, decisionId: "d9" },
  { ...conflict, replySource: prior.source },
  { ...conflict, replySource: { messageId: "m2", quote: prior.source.quote } },
  { ...conflict, replySource: { messageId: "m1", quote: reply.text } },
  { ...conflict, replySource: { messageId: "m2", quote: reply.text.toLowerCase() } },
  { ...conflict, proposalId: "p_injected" },
])("rejects wrong ID, quote or message before allocating IDs %#", (data) => {
  const makeId = vi.fn(id);
  expect(() => verifyReview(followup, data, makeId)).toThrow(expect.objectContaining({ status: 502 }));
  expect(makeId).not.toHaveBeenCalled();
});

test.each(["p_case", "bad"])("rejects colliding or malformed server ID %s", (proposalId) => {
  const input = reviewRequestSchema.parse({ ...followup, priorDecisions: [{ ...prior, id: "p_case" }] });
  expect(() => verifyReview(input, { ...conflict, decisionId: "p_case" }, () => proposalId))
    .toThrow(expect.objectContaining({ status: 500 }));
});
