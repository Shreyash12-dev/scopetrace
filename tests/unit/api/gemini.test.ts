import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { generateCandidate } from "../../../src/lib/server/gemini";

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class { models = { generateContent }; },
}));

const prompt = { systemInstruction: "Compare evidence.", contents: '{"id":"m1"}' };
const run = (signal = new AbortController().signal) => generateCandidate("initial", prompt, signal);
const success = { candidates: [{ finishReason: "STOP" }], text: '{"findings":[],"questions":[]}' };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("GEMINI_API_KEY", "private-test-value");
  vi.stubEnv("GEMINI_MODEL", "test-model");
  generateContent.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test.each(["initial", "followup"] as const)("sends one %s candidate request", async (mode) => {
  generateContent.mockResolvedValue(success);
  const parsed = await generateCandidate(mode, prompt, new AbortController().signal);
  expect(parsed).toEqual({ findings: [], questions: [] });
  expect(generateContent).toHaveBeenCalledTimes(1);
  const [params] = generateContent.mock.calls[0];
  expect(params).toMatchObject({
    model: "test-model", contents: prompt.contents,
    config: {
      systemInstruction: prompt.systemInstruction, responseMimeType: "application/json",
      httpOptions: { timeout: 20000, retryOptions: { attempts: 1 } },
    },
  });
  expect(params.config.abortSignal).toBeInstanceOf(AbortSignal);
  expect(params.config).not.toHaveProperty("responseSchema");
  const schema = params.config.responseJsonSchema;
  const fields = mode === "initial" ? ["findings", "questions"] : [
    "decisionId", "verdict", "replySource", "changedFields", "proposed",
    "possibleImpact", "question", "suggestedReply",
  ];
  expect(schema.required).toEqual(fields);
  expect(Object.keys(schema.properties)).toEqual(fields);
  expect(schema.additionalProperties).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

test.each(["GEMINI_API_KEY", "GEMINI_MODEL"])("requires %s at call time", async (key) => {
  vi.stubEnv(key, "  ");
  await expect(run()).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
  expect(generateContent).not.toHaveBeenCalled();
});

test.each([
  {}, { ...success, promptFeedback: { blockReason: "SAFETY" } },
  { ...success, candidates: [{ finishReason: "MAX_TOKENS" }] },
  { ...success, candidates: [{ finishReason: "SAFETY" }] },
  ...["", "  ", undefined, "```json\n{}\n```", "null", "[]", "broken"].map((text) => ({ ...success, text })),
])("rejects unusable response %#", async (response) => {
  generateContent.mockResolvedValue(response);
  await expect(run()).rejects.toMatchObject({ code: "INVALID_OUTPUT" });
});

test.each([[429, "PROVIDER_QUOTA"], [504, "TIMEOUT"], [503, "PROVIDER_FAILED"]] as const)(
  "sanitises provider status %i without retry", async (status, code) => {
    generateContent.mockRejectedValue(Object.assign(new Error("private-test-value"), { status }));
    await expect(run()).rejects.toMatchObject({ code, message: expect.not.stringContaining("private-test-value") });
    expect(generateContent).toHaveBeenCalledTimes(1);
  },
);

test("aborts a hung transport after exactly 20 seconds", async () => {
  generateContent.mockReturnValue(new Promise(() => {}));
  const pending = expect(run()).rejects.toMatchObject({ code: "TIMEOUT" });
  const signal = generateContent.mock.calls[0][0].config.abortSignal;
  await vi.advanceTimersByTimeAsync(19999);
  expect(signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await pending;
  expect(signal.aborted).toBe(true);
  expect(generateContent).toHaveBeenCalledTimes(1);
});

test("honours cancellation before and during a call", async () => {
  await expect(run(AbortSignal.abort())).rejects.toMatchObject({ code: "TIMEOUT" });
  expect(generateContent).not.toHaveBeenCalled();
  const controller = new AbortController();
  generateContent.mockReturnValue(new Promise(() => {}));
  const pending = run(controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ code: "TIMEOUT" });
  expect(generateContent.mock.calls[0][0].config.abortSignal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
