import { z } from "zod";

const findingIdRegex = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const nonBlankString = z.string().refine((s) => s.trim().length > 0, {
  message: "Must not be blank",
});

export const findingKindSchema = z.enum([
  "deliverable",
  "exclusion",
  "decision",
  "date",
  "responsibility",
  "constraint",
]);

export const findingStatusSchema = z.enum(["confirmed", "unclear", "missing"]);

export const changedFieldSchema = z.enum([
  "action",
  "actor",
  "timing",
  "condition",
  "access",
  "format",
  "method",
  "exclusion",
]);

export const sourceCitationStrictSchema = z
  .object({
    messageId: nonBlankString,
    quote: nonBlankString,
  })
  .strict();

export const candidateFindingSchema = z
  .object({
    id: z.string().regex(findingIdRegex, "Invalid finding ID"),
    status: findingStatusSchema,
    kind: findingKindSchema,
    value: z.string().nullable(),
    source: sourceCitationStrictSchema.nullable(),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (f.status === "confirmed") {
      if (!f.value || f.value.trim().length === 0) {
        ctx.addIssue({
          code: "custom",
          message: "Confirmed finding requires a nonblank value",
          path: ["value"],
        });
      }
      if (!f.source) {
        ctx.addIssue({
          code: "custom",
          message: "Confirmed finding requires a source quote",
          path: ["source"],
        });
      }
    } else if (f.status === "unclear") {
      if (f.value !== null) {
        ctx.addIssue({
          code: "custom",
          message: "Unclear finding must have value: null",
          path: ["value"],
        });
      }
      if (!f.source) {
        ctx.addIssue({
          code: "custom",
          message: "Unclear finding requires a source quote",
          path: ["source"],
        });
      }
    } else if (f.status === "missing") {
      if (f.value !== null) {
        ctx.addIssue({
          code: "custom",
          message: "Missing finding must have value: null",
          path: ["value"],
        });
      }
      if (f.source !== null) {
        ctx.addIssue({
          code: "custom",
          message: "Missing finding must have source: null",
          path: ["source"],
        });
      }
    }
  });

export const candidateQuestionSchema = z
  .object({
    decisionId: z.string().regex(findingIdRegex),
    text: nonBlankString,
  })
  .strict();

/**
 * Shared strict initial model candidate contract (matches src/lib/ai/initial.ts
 * and enables all 16 schema tests in tests/unit/ai/initial.test.ts).
 */
export const initialCandidateSchema = z
  .object({
    findings: z.array(candidateFindingSchema),
    questions: z.array(candidateQuestionSchema).max(3),
  })
  .strict()
  .superRefine((data, ctx) => {
    const byId = new Map<string, z.infer<typeof candidateFindingSchema>>();
    for (let i = 0; i < data.findings.length; i += 1) {
      const f = data.findings[i];
      if (byId.has(f.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate finding ID: ${f.id}`,
          path: ["findings", i, "id"],
        });
      }
      byId.set(f.id, f);
    }

    const seenQuestionText = new Set<string>();
    const linkedMissing = new Set<string>();
    for (let i = 0; i < data.questions.length; i += 1) {
      const q = data.questions[i];
      const normText = q.text.trim().toLowerCase();
      if (seenQuestionText.has(normText)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate question: ${q.text}`,
          path: ["questions", i, "text"],
        });
      }
      seenQuestionText.add(normText);

      const target = byId.get(q.decisionId);
      if (!target) {
        ctx.addIssue({
          code: "custom",
          message: `Question references unknown decisionId: ${q.decisionId}`,
          path: ["questions", i, "decisionId"],
        });
      } else if (target.status === "confirmed") {
        ctx.addIssue({
          code: "custom",
          message: `Question must not link to confirmed finding: ${q.decisionId}`,
          path: ["questions", i, "decisionId"],
        });
      } else if (target.status === "missing") {
        linkedMissing.add(target.id);
      }
    }

    for (const f of data.findings) {
      if (f.status === "missing" && !linkedMissing.has(f.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Missing finding ${f.id} must have a linked question`,
          path: ["questions"],
        });
      }
    }
  });

export type InitialCandidate = z.infer<typeof initialCandidateSchema>;

/**
 * Shared strict follow-up model candidate contract (matches src/lib/ai/followup.ts).
 */
export const followupCandidateSchema = z
  .object({
    decisionId: z.string().regex(findingIdRegex),
    verdict: z.enum(["compatible", "clarify", "conflict"]),
    replySource: sourceCitationStrictSchema,
    changedFields: z.array(changedFieldSchema),
    proposed: z
      .object({
        kind: findingKindSchema,
        value: nonBlankString,
      })
      .strict()
      .nullable(),
    possibleImpact: nonBlankString.nullable(),
    question: nonBlankString.nullable(),
    suggestedReply: nonBlankString,
  })
  .strict()
  .superRefine((c, ctx) => {
    if (new Set(c.changedFields).size !== c.changedFields.length) {
      ctx.addIssue({
        code: "custom",
        message: "changedFields must contain unique entries",
        path: ["changedFields"],
      });
    }

    if (c.verdict === "compatible") {
      if (c.changedFields.length > 0) {
        ctx.addIssue({ code: "custom", message: "compatible must have empty changedFields", path: ["changedFields"] });
      }
      if (c.proposed !== null || c.possibleImpact !== null || c.question !== null) {
        ctx.addIssue({ code: "custom", message: "compatible must have null proposed, possibleImpact, and question" });
      }
    } else if (c.verdict === "clarify") {
      if (c.changedFields.length > 0) {
        ctx.addIssue({ code: "custom", message: "clarify must have empty changedFields", path: ["changedFields"] });
      }
      if (c.proposed !== null || c.possibleImpact !== null) {
        ctx.addIssue({ code: "custom", message: "clarify must have null proposed and possibleImpact" });
      }
      if (c.question === null) {
        ctx.addIssue({ code: "custom", message: "clarify requires a nonblank question", path: ["question"] });
      }
    } else if (c.verdict === "conflict") {
      if (c.changedFields.length === 0) {
        ctx.addIssue({ code: "custom", message: "conflict requires at least one changedField", path: ["changedFields"] });
      }
      if (c.proposed === null) {
        ctx.addIssue({ code: "custom", message: "conflict requires proposed replacement", path: ["proposed"] });
      }
      if (c.question === null) {
        ctx.addIssue({ code: "custom", message: "conflict requires a nonblank question", path: ["question"] });
      }
    }
  });

export type FollowupCandidate = z.infer<typeof followupCandidateSchema>;
