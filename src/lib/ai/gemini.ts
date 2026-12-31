import { GoogleGenAI } from "@google/genai";
import {
  RawModelOutputSchema,
  followupCandidateSchema,
  initialCandidateSchema,
  type ClientMessage,
  type FollowupCandidate,
  type InitialCandidate,
  type PriorDecision,
  type RawModelOutput,
  type ReviewMode,
} from "../contracts";
import { buildInitialPrompt } from "./initial";
import { buildFollowupPrompt } from "./followup";
import { buildBaselinePrompt, SCOPETRACE_JSON_SCHEMA } from "./prompts";

export interface GeminiCallResult {
  raw: RawModelOutput;
  model: string;
  latencyMs: number;
  promptVersion: string;
}

const GEMINI_TIMEOUT_MS = 25_000;

const INITIAL_CANDIDATE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["findings", "questions"],
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "status", "kind", "value", "source"],
        properties: {
          id: { type: "string" },
          status: { type: "string", enum: ["confirmed", "unclear", "missing"] },
          kind: {
            type: "string",
            enum: ["deliverable", "exclusion", "decision", "date", "responsibility", "constraint"],
          },
          value: { type: ["string", "null"] },
          source: {
            type: ["object", "null"],
            additionalProperties: false,
            required: ["messageId", "quote"],
            properties: {
              messageId: { type: "string" },
              quote: { type: "string" },
            },
          },
        },
      },
    },
    questions: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["decisionId", "text"],
        properties: {
          decisionId: { type: "string" },
          text: { type: "string" },
        },
      },
    },
  },
} as const;

const FOLLOWUP_CANDIDATE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "decisionId",
    "verdict",
    "replySource",
    "changedFields",
    "proposed",
    "possibleImpact",
    "question",
    "suggestedReply",
  ],
  properties: {
    decisionId: { type: "string" },
    verdict: { type: "string", enum: ["compatible", "clarify", "conflict"] },
    replySource: {
      type: "object",
      additionalProperties: false,
      required: ["messageId", "quote"],
      properties: {
        messageId: { type: "string" },
        quote: { type: "string" },
      },
    },
    changedFields: {
      type: "array",
      items: {
        type: "string",
        enum: ["action", "actor", "timing", "condition", "access", "format", "method", "exclusion"],
      },
    },
    proposed: {
      type: ["object", "null"],
      additionalProperties: false,
      required: ["kind", "value"],
      properties: {
        kind: {
          type: "string",
          enum: ["deliverable", "exclusion", "decision", "date", "responsibility", "constraint"],
        },
        value: { type: "string" },
      },
    },
    possibleImpact: { type: ["string", "null"] },
    question: { type: ["string", "null"] },
    suggestedReply: { type: "string" },
  },
} as const;

export function resolveModelName(variant: "accurate" | "fast"): string {
  if (variant === "fast") return "gemini-3.5-flash-lite";
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

function buildTimedSignal(external?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(GEMINI_TIMEOUT_MS);
  return external ? AbortSignal.any([external, timeout]) : timeout;
}

function mapFollowupKindToDimension(
  field: FollowupCandidate["changedFields"][number],
): NonNullable<RawModelOutput["conflicts"]>[number]["changedDimensions"][number] {
  if (field === "access") return "visibility";
  if (field === "format") return "deliverable_format";
  if (field === "exclusion") return "polarity";
  if (field === "method") return "channel";
  return field;
}

/**
 * Calls Google Gemini Interactions API (@google/genai 3.x) using Shikha's
 * hardened prompt builders (system_instruction separated from JSON contents)
 * with server-side timeout and strict Zod validation.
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
      "GEMINI_API_KEY is not configured on the server. Add it to .env.local or use Local-Only review.",
    );
  }

  const model = resolveModelName(params.variant);
  const ai = new GoogleGenAI({ apiKey });
  const t0 = performance.now();
  const signal = buildTimedSignal(params.signal);

  // Baseline comparison arm (legacy prompt, for fair ablation only)
  if (params.baseline) {
    const prompt = buildBaselinePrompt(params.mode, params.messages, params.priorDecisions);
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
      { signal },
    );
    const rawText = (interaction as { output_text?: string }).output_text;
    if (!rawText) throw new Error("Gemini returned an empty response. Draft preserved.");
    const parsed = RawModelOutputSchema.safeParse(JSON.parse(rawText));
    if (!parsed.success) {
      throw new Error(`Gemini baseline output failed validation: ${parsed.error.issues[0]?.message ?? "mismatch"}`);
    }
    return { raw: parsed.data, model, latencyMs: Math.round(performance.now() - t0), promptVersion: "baseline-v1.0" };
  }

  // Hardened Initial mode (Shikha's src/lib/ai/initial.ts)
  if (params.mode === "initial") {
    const firstMsg = params.messages[0];
    const built = buildInitialPrompt({
      mode: "initial",
      baseVersion: 0,
      messages: [{ id: firstMsg.id, text: firstMsg.text }],
      priorDecisions: [],
    });
    const interaction = await ai.interactions.create(
      {
        model,
        system_instruction: built.systemInstruction,
        input: built.contents,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: INITIAL_CANDIDATE_JSON_SCHEMA as unknown as Record<string, unknown>,
        },
      },
      { signal },
    );
    const rawText = (interaction as { output_text?: string }).output_text;
    if (!rawText) throw new Error("Gemini returned an empty response. Draft preserved.");

    let json: unknown;
    try {
      json = JSON.parse(rawText);
    } catch {
      throw new Error("Gemini returned malformed JSON. Draft preserved.");
    }

    const strict = initialCandidateSchema.safeParse(json);
    if (!strict.success) {
      throw new Error(
        `Gemini initial candidate failed contract validation (${strict.error.issues[0]?.message ?? "schema mismatch"}). Draft preserved.`,
      );
    }
    const candidate: InitialCandidate = strict.data;
    return {
      raw: {
        findings: candidate.findings,
        questions: candidate.questions,
      },
      model,
      latencyMs: Math.round(performance.now() - t0),
      promptVersion: "m2-initial-v1",
    };
  }

  // Hardened Follow-up mode (Shikha's src/lib/ai/followup.ts — single-decision high precision)
  const sourceMsg = params.messages[0];
  const replyMsg = params.messages[params.messages.length - 1];
  const target = params.priorDecisions.find((d) => d.status === "confirmed") ?? params.priorDecisions[0];

  if (!target) {
    throw new Error("No confirmed prior decision available to compare against.");
  }

  const normalizedKind =
    target.kind === "acceptance_criteria" ? "constraint" : target.kind;

  const built = buildFollowupPrompt({
    mode: "followup",
    baseVersion: 1,
    messages: [
      { id: sourceMsg.id, text: sourceMsg.text },
      { id: replyMsg.id, text: replyMsg.text },
    ],
    priorDecisions: [
      {
        id: target.id,
        status: "confirmed",
        kind: normalizedKind,
        value: target.value,
        source: { messageId: target.messageId, quote: target.quote },
      },
    ],
  });

  const interaction = await ai.interactions.create(
    {
      model,
      system_instruction: built.systemInstruction,
      input: built.contents,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: FOLLOWUP_CANDIDATE_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
    },
    { signal },
  );

  const rawText = (interaction as { output_text?: string }).output_text;
  if (!rawText) throw new Error("Gemini returned an empty response. Draft preserved.");

  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    throw new Error("Gemini returned malformed JSON. Draft preserved.");
  }

  const strict = followupCandidateSchema.safeParse(json);
  if (!strict.success) {
    throw new Error(
      `Gemini follow-up candidate failed contract validation (${strict.error.issues[0]?.message ?? "schema mismatch"}). Draft preserved.`,
    );
  }

  const fc = strict.data;
  const conflicts: NonNullable<RawModelOutput["conflicts"]> = [
    {
      decisionId: fc.decisionId,
      conflict: fc.verdict === "conflict",
      severity: fc.verdict === "conflict" ? "high" : fc.verdict === "clarify" ? "low" : "none",
      priorEvidence: target.quote,
      replyEvidence: fc.replySource.quote,
      replyMessageId: fc.replySource.messageId,
      changedDimensions: fc.changedFields.map(mapFollowupKindToDimension),
      explanation:
        fc.verdict === "conflict"
          ? `Proposed change to ${target.id}: ${fc.proposed?.value ?? "updated scope"}`
          : fc.verdict === "clarify"
            ? "Ambiguous or insufficient evidence — needs clarification before changing approved scope."
            : "Reply reaffirms or rephrases the agreed decision with no scope change.",
      possibleImpacts: fc.possibleImpact ? [fc.possibleImpact] : [],
      followUpQuestion: fc.question,
      draftClientReply: fc.suggestedReply,
    },
  ];

  // Attach verdict field separately inside route/verify so callers can show compatible/clarify/conflict cleanly
  return {
    raw: {
      findings: [],
      questions: fc.question ? [{ decisionId: fc.decisionId, text: fc.question }] : [],
      conflicts,
    },
    model,
    latencyMs: Math.round(performance.now() - t0),
    promptVersion: `m2-followup-v1:${fc.verdict}`,
  };
}
