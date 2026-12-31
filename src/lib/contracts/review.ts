import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);
// Zod's string max counts code points. C1 counts JavaScript UTF-16 units.
const nonBlank = (limit: number) => z.string()
  .regex(/\S/, "Must not be blank")
  .refine((text) => text.length <= limit, "Maximum length is " + limit + " UTF-16 units");
const prose = nonBlank(600);
const message = z.strictObject({ id, text: nonBlank(6000) });
const positiveVersion = z.int().positive();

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

export const sourceCitationStrictSchema = z.strictObject({
  messageId: id,
  quote: nonBlank(1000),
});

const findingFields = { id, kind: findingKindSchema };
const confirmedFinding = z.strictObject({
  ...findingFields,
  status: z.literal("confirmed"),
  value: prose,
  source: sourceCitationStrictSchema,
});

export const candidateFindingSchema = z.discriminatedUnion("status", [
  confirmedFinding,
  z.strictObject({
    ...findingFields,
    status: z.literal("unclear"),
    value: z.null(),
    source: sourceCitationStrictSchema,
  }),
  z.strictObject({
    ...findingFields,
    status: z.literal("missing"),
    value: z.null(),
    source: z.null(),
  }),
]);
export type Finding = z.infer<typeof candidateFindingSchema>;

export const reviewRequestSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("initial"),
    baseVersion: z.literal(0),
    messages: z.tuple([message]),
    priorDecisions: z.tuple([]),
  }),
  z.strictObject({
    mode: z.literal("followup"),
    baseVersion: positiveVersion,
    messages: z.tuple([message, message]).refine(([original, reply]) => original.id !== reply.id, {
      message: "Reply ID must differ from the original message ID",
      path: [1, "id"],
    }),
    priorDecisions: z.tuple([confirmedFinding]),
  }),
]);
export type ReviewRequest = z.infer<typeof reviewRequestSchema>;

export const candidateQuestionSchema = z
  .object({
    decisionId: id,
    text: prose,
  })
  .strict();

/**
 * Shared strict initial model candidate contract (matches src/lib/ai/initial.ts
 * and enables all 16 schema tests in tests/unit/ai/initial.test.ts).
 */
export const initialCandidateSchema = z
  .object({
    findings: z.array(candidateFindingSchema).max(30),
    questions: z.array(candidateQuestionSchema).max(3),
  })
  .strict()
  .superRefine((data, ctx) => {
    const byId = new Map<string, Finding>();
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

// safeExtend retains the candidate's uniqueness and question-link checks.
export const initialResponseSchema = initialCandidateSchema.safeExtend({
  baseVersion: z.literal(0),
  checklistIds: z.array(id).max(30).refine((ids) => new Set(ids).size === ids.length, {
    message: "Checklist IDs must be distinct",
  }),
});
export type InitialResponse = z.infer<typeof initialResponseSchema>;

/**
 * Shared strict follow-up model candidate contract (matches src/lib/ai/followup.ts).
 */
export const followupCandidateSchema = z
  .object({
    decisionId: id,
    verdict: z.enum(["compatible", "clarify", "conflict"]),
    replySource: sourceCitationStrictSchema,
    changedFields: z.array(changedFieldSchema).max(changedFieldSchema.options.length),
    proposed: z
      .object({
        kind: findingKindSchema,
        value: prose,
      })
      .strict()
      .nullable(),
    possibleImpact: prose.nullable(),
    question: prose.nullable(),
    suggestedReply: prose,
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

export const followupResponseSchema = followupCandidateSchema.safeExtend({
  baseVersion: positiveVersion,
  previousSource: sourceCitationStrictSchema,
  proposalId: id.regex(/^p_.+$/).nullable(),
}).refine((result) => (result.verdict === "conflict") === (result.proposalId !== null), {
  message: "Only conflicts require a proposal ID",
  path: ["proposalId"],
});
export type FollowupResponse = z.infer<typeof followupResponseSchema>;

export const errorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: prose,
    message: prose,
    field: prose.optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
