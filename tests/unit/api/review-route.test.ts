import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST } from "../../../src/app/api/review/route";
import { buildReviewPrompt } from "../../../src/lib/ai";
import { errorResponseSchema, reviewRequestSchema } from "../../../src/lib/contracts/review";
import initial from "../../../docs/example-request.json";
import expected from "../../../docs/example-response.json";
import { clarify, compatible, conflict, followup, forReply, prior } from "./fixtures";

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class { models = { generateContent }; },
}));

const candidate = { findings: expected.findings, questions: expected.questions };
const sdk = (value: unknown) => ({ candidates: [{ finishReason: "STOP" }], text: JSON.stringify(value) });
const url = "http://localhost/api/review";
function send(body: unknown, headers: Record<string, string> = {}) {
  return POST(new Request(url, {
    method: "POST", headers: { "content-type": "application/json; charset=utf-8", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
}

async function failure(pending: Promise<Response>, status: number, code: string) {
  const response = await pending;
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.json();
  expect(errorResponseSchema.parse(body).error.code).toBe(code);
  expect(JSON.stringify(body)).not.toContain("PRIVATE");
  return response;
}

let now = Date.UTC(2030, 0, 1);
beforeEach(() => {
  // Begin each test in a fresh limiter window without mocking the limiter.
  vi.useFakeTimers();
  now += 120000;
  vi.setSystemTime(now);
  vi.stubEnv("GEMINI_API_KEY", "PRIVATE");
  vi.stubEnv("GEMINI_MODEL", "test-model");
  generateContent.mockReset().mockResolvedValue(sdk(candidate));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test("POST returns the example with the original prompt and server-derived checklist", async () => {
  const response = await send(initial);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.has("access-control-allow-origin")).toBe(false);
  expect(await response.json()).toStrictEqual(expected);
  const built = buildReviewPrompt(reviewRequestSchema.parse(initial));
  expect(generateContent.mock.calls[0][0]).toMatchObject({
    contents: built.contents, config: { systemInstruction: built.systemInstruction },
  });
});

test.each([compatible, clarify, conflict])("POST checks $verdict on the same workshop version", async (data) => {
  generateContent.mockResolvedValue(sdk(data));
  const request = forReply(data);
  const response = await send(request);
  expect(response.status).toBe(200);
  expect(await response.json()).toStrictEqual({
    ...data, baseVersion: 1, previousSource: prior.source,
    proposalId: data.verdict === "conflict" ? expect.stringMatching(/^p_[0-9a-f-]{36}$/) : null,
  });
  const built = buildReviewPrompt(request);
  expect(generateContent.mock.calls[0][0]).toMatchObject({
    contents: built.contents, config: { systemInstruction: built.systemInstruction },
  });
});

test("two parallel proposals never share IDs or change versions", async () => {
  generateContent.mockResolvedValue(sdk(conflict));
  const responses = await Promise.all([send(followup), send({ ...followup, baseVersion: 8 })]);
  const [first, second] = await Promise.all(responses.map((r) => r.json()));
  expect([first.baseVersion, second.baseVersion]).toEqual([1, 8]);
  expect(first.proposalId).not.toBe(second.proposalId);
});

test("rejects invalid inputs before quota or transport", async () => {
  await failure(send(initial, { "content-type": "text/plain" }), 415, "UNSUPPORTED_MEDIA_TYPE");
  await failure(send("PRIVATE"), 400, "INVALID_JSON");
  await failure(send({}), 400, "INVALID_REQUEST");
  await failure(send({ ...initial, extra: "PRIVATE" }), 400, "INVALID_REQUEST");
  await failure(send({ ...initial, messages: [{ id: "m1", text: "   " }] }), 400, "INVALID_REQUEST");
  await failure(send({ ...initial, messages: [{ id: "m1", text: "x".repeat(6001) }] }), 413, "TOO_LARGE");
  await failure(send(initial, { "content-length": "65537" }), 413, "TOO_LARGE");
  await failure(send("🎨".repeat(16385), { "content-length": "4" }), 413, "TOO_LARGE");
  const bad = { ...prior, source: { messageId: "m1", quote: "PRIVATE" } };
  await failure(send({ ...followup, priorDecisions: [bad] }), 400, "INVALID_PRIOR");
  expect(generateContent).not.toHaveBeenCalled();
});

test("enforces the 64 KiB stream boundary and rejects malformed UTF-8", async () => {
  expect((await send(JSON.stringify(initial).padEnd(65536))).status).toBe(200);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(65536).fill(32));
      controller.enqueue(new Uint8Array([32]));
    },
  });
  const make = (body: BodyInit) => new Request(url, {
    method: "POST", body, headers: { "Content-Type": "application/json" }, duplex: "half",
  } as RequestInit);
  await failure(POST(make(stream)), 413, "TOO_LARGE");
  await failure(POST(make(new Uint8Array([0xff]))), 400, "INVALID_JSON");
  expect(generateContent).toHaveBeenCalledTimes(1);
});

test.each([
  { ...conflict, decisionId: "d8" },
  { ...conflict, replySource: { messageId: "m2", quote: "PRIVATE" } },
  { ...conflict, replySource: prior.source },
  { ...conflict, proposed: null },
])("rejects invalid model evidence %#", async (data) => {
  generateContent.mockResolvedValue(sdk(data));
  await failure(send(followup), 502, "INVALID_OUTPUT");
});

test("never substitutes a brief for missing settings or an upstream failure", async () => {
  vi.stubEnv("GEMINI_API_KEY", "");
  await failure(send(initial), 503, "NOT_CONFIGURED");
  expect(generateContent).not.toHaveBeenCalled();
  vi.stubEnv("GEMINI_API_KEY", "PRIVATE");
  generateContent.mockRejectedValueOnce({ status: 429, message: "PRIVATE" });
  await failure(send(initial), 429, "PROVIDER_QUOTA");
  generateContent.mockRejectedValueOnce(new Error("PRIVATE"));
  await failure(send(initial), 502, "PROVIDER_FAILED");
  generateContent.mockResolvedValueOnce({ ...sdk(candidate), text: "PRIVATE" });
  await failure(send(initial), 502, "INVALID_OUTPUT");
  expect((await send(initial)).status).toBe(200);
});

test("a hung SDK call aborts once and returns 504", async () => {
  generateContent.mockReturnValue(new Promise(() => {}));
  const pending = failure(send(initial), 504, "TIMEOUT");
  await vi.advanceTimersByTimeAsync(20000);
  await pending;
  expect(generateContent).toHaveBeenCalledTimes(1);
  expect(generateContent.mock.calls[0][0].config.abortSignal.aborted).toBe(true);
});

test("unexpected server failures stay private", async () => {
  generateContent.mockResolvedValue(sdk(conflict));
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => { throw new Error("PRIVATE"); });
  await failure(send(followup), 500, "INTERNAL");
});

test("invalid requests spend no slots and spoofed IPs cannot bypass the window", async () => {
  for (let i = 0; i < 10; i++) {
    expect((await send({})).status).toBe(400);
    expect((await send(initial, { "x-forwarded-for": "192.0.2." + i })).status).toBe(200);
  }
  const blocked = await failure(send(initial), 429, "RATE_LIMITED");
  expect(blocked.headers.get("retry-after")).toBe("60");
  expect(generateContent).toHaveBeenCalledTimes(10);
  await vi.advanceTimersByTimeAsync(60000);
  expect((await send(initial)).status).toBe(200);
});

test("explicit editor mode retains local review and maps a selected decision for Gemini", async () => {
  const options = { engineMode: "hybrid", modelVariant: "accurate", piiRedactedCount: 0 };
  const local = await send({ ...initial, ...options, engineMode: "local_only" });
  expect((await local.json()).meta.engine).toBe("local_heuristic");
  expect(generateContent).not.toHaveBeenCalled();
  const live = await send({ ...initial, ...options });
  expect((await live.json()).checklistIds).toEqual(["d1"]);
  generateContent.mockResolvedValue(sdk(conflict));
  const { source, ...rest } = prior;
  const selected = { ...rest, ...source };
  const review = await send({
    ...followup, ...options, priorDecisions: [selected, { ...selected, id: "other" }],
  });
  expect((await review.json()).conflicts[0]).toMatchObject({ decisionId: prior.id, verdict: "conflict" });
  expect(JSON.parse(generateContent.mock.calls[1][0].contents).approvedFinding).toEqual(prior);
});

test("the benchmark keeps the same inputs and provider shape with a different instruction", async () => {
  const response = await send({ ...initial, engineMode: "gemini_baseline" });
  expect((await response.json()).meta.promptVersion).toBe("baseline-initial");
  await send(initial);
  const [baseline, regular] = generateContent.mock.calls.map(([params]) => params);
  expect(baseline.contents).toBe(regular.contents);
  expect(baseline.config.responseJsonSchema).toEqual(regular.config.responseJsonSchema);
  expect(baseline.config.systemInstruction).not.toEqual(regular.config.systemInstruction);
});
