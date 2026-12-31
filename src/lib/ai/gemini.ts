import { GoogleGenAI } from "@google/genai";
import {
  RawModelOutputSchema,
  type ClientMessage,
  type PriorDecision,
  type RawModelOutput,
  type ReviewMode,
} from "../contracts";
import {
  buildBaselinePrompt,
  buildHybridPrompt,
  PROMPT_VERSION,
  SCOPETRACE_JSON_SCHEMA,
} from "./prompts";

export interface GeminiCallResult {
  raw: RawModelOutput;
  model: string;
  latencyMs: number;
  promptVersion: string;
}

export function resolveModelName(variant: "accurate" | "fast"): string {
  if (variant === "fast") return "gemini-3.5-flash-lite";
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/**
 * Calls the modern Google Gemini Interactions API (@google/genai 3.x) with
 * strict JSON Schema structured output and Zod validation.
 */
export async function callGeminiReview(params: {
  mode: ReviewMode;
  messages: ClientMessage[];
  priorDecisions: PriorDecision[];
  variant: "accurate" | "fast";
  baseline?: boolean;
  signal?: AbortSignal;
}): Promise<GeminiCallResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured on the server. Add it to .env.local or switch to Local-Only Privacy Mode.",
    );
  }

  const model = resolveModelName(params.variant);
  const prompt = params.baseline
    ? buildBaselinePrompt(params.mode, params.messages, params.priorDecisions)
    : buildHybridPrompt(params.mode, params.messages, params.priorDecisions);

  const ai = new GoogleGenAI({ apiKey });
  const t0 = performance.now();

  const interaction = await ai.interactions.create(
    {
      model,
      input: prompt,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: SCOPETRACE_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
    },
    params.signal ? { signal: params.signal } : undefined,
  );

  const rawText = (interaction as { output_text?: string }).output_text;
  if (!rawText || typeof rawText !== "string") {
    throw new Error("Gemini returned an empty response body. Your current draft was left unchanged.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error(
      "Gemini returned malformed JSON. The verification firewall rejected it and kept your draft unchanged.",
    );
  }

  const validated = RawModelOutputSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(
      `Gemini output failed contract validation (${validated.error.issues[0]?.message ?? "schema mismatch"}). Draft preserved.`,
    );
  }

  return {
    raw: validated.data,
    model,
    latencyMs: Math.round(performance.now() - t0),
    promptVersion: params.baseline ? "baseline-v1.0" : PROMPT_VERSION,
  };
}
