import { GoogleGenAI } from "@google/genai";
import {
  changedFieldSchema, findingKindSchema, findingStatusSchema, type ReviewRequest,
} from "../contracts/review";
import { ReviewError } from "./review-error";

const string = { type: "string" };
const nullableText = { type: ["string", "null"] };
function object(properties: Record<string, unknown>) {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}
const source = object({ messageId: string, quote: string });
const kind = { type: "string", enum: findingKindSchema.options };
const schemas = {
  initial: object({
    findings: {
      // Omit maxItems from the provider grammar to avoid Gemini's 400 state-limit error.
      // Server-side initialCandidateSchema strictly enforces max(30) and max(3).
      type: "array",
      items: object({
        id: string, kind, status: { type: "string", enum: findingStatusSchema.options },
        value: nullableText, source: { ...source, type: ["object", "null"] },
      }),
    },
    questions: { type: "array", items: object({ decisionId: string, text: string }) },
  }),
  followup: object({
    decisionId: string,
    verdict: { type: "string", enum: ["compatible", "clarify", "conflict"] },
    replySource: source,
    changedFields: { type: "array", items: { type: "string", enum: changedFieldSchema.options } },
    proposed: { ...object({ kind, value: string }), type: ["object", "null"] },
    possibleImpact: nullableText, question: nullableText, suggestedReply: string,
  }),
};

const deadlineMs = 20_000;

export async function generateCandidate(
  mode: ReviewRequest["mode"],
  prompt: { systemInstruction: string; contents: string },
  signal: AbortSignal,
): Promise<unknown> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim();
  if (!apiKey || !model) throw new ReviewError("NOT_CONFIGURED");
  if (signal.aborted) throw new ReviewError("TIMEOUT");

  // Also settle when a transport ignores cancellation. Never forward abort reasons.
  const controller = new AbortController();
  const abort = () => controller.abort();
  const cancelled = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(new ReviewError("TIMEOUT")), { once: true });
  });
  const timer = setTimeout(abort, deadlineMs);
  signal.addEventListener("abort", abort, { once: true });
  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await Promise.race([
      ai.models.generateContent({
        model, contents: prompt.contents,
        config: {
          systemInstruction: prompt.systemInstruction,
          responseMimeType: "application/json",
          responseJsonSchema: schemas[mode],
          abortSignal: controller.signal,
          httpOptions: { timeout: deadlineMs, retryOptions: { attempts: 1 } },
        },
      }),
      cancelled,
    ]);
    if (response.promptFeedback?.blockReason || response.candidates?.length !== 1 ||
        response.candidates[0].finishReason !== "STOP") {
      throw new ReviewError("INVALID_OUTPUT");
    }
    const text = response.text;
    if (!text) throw new ReviewError("INVALID_OUTPUT");
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new ReviewError("INVALID_OUTPUT");
    return data;
  } catch (error) {
    if (error instanceof ReviewError) throw error;
    if (error instanceof SyntaxError) throw new ReviewError("INVALID_OUTPUT");
    const status = error && typeof error === "object" && "status" in error ? error.status : undefined;
    if (status === 429) throw new ReviewError("PROVIDER_QUOTA");
    if (controller.signal.aborted || status === 408 || status === 504 ||
        (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) {
      throw new ReviewError("TIMEOUT");
    }
    throw new ReviewError("PROVIDER_FAILED");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
