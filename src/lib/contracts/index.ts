import { z } from "zod";

export const ReviewModeSchema = z.enum(["initial", "followup"]);
export type ReviewMode = z.infer<typeof ReviewModeSchema>;

export const FindingStatusSchema = z.enum(["confirmed", "unclear", "missing"]);
export type FindingStatus = z.infer<typeof FindingStatusSchema>;

export const FindingKindSchema = z.enum([
  "deliverable",
  "exclusion",
  "constraint",
  "date",
  "responsibility",
  "acceptance_criteria",
  "decision",
]);
export type FindingKind = z.infer<typeof FindingKindSchema>;

export const PolaritySchema = z.enum(["affirmed", "excluded"]);
export type Polarity = z.infer<typeof PolaritySchema>;

export const NfrTagSchema = z.enum([
  "functional",
  "security",
  "privacy",
  "performance",
  "usability",
  "integration",
  "billing",
  "reliability",
  "legal",
  "data_sync",
  "scheduling",
]);
export type NfrTag = z.infer<typeof NfrTagSchema>;

export const RiskLevelSchema = z.enum(["low", "medium", "high", "critical"]);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const ChangedDimensionSchema = z.enum([
  "actor",
  "action",
  "timing",
  "condition",
  "polarity",
  "visibility",
  "deliverable_format",
  "channel",
]);
export type ChangedDimension = z.infer<typeof ChangedDimensionSchema>;

export const MessageSchema = z.object({
  id: z.string().min(1).max(64),
  text: z.string().min(1).max(12000),
  role: z.enum(["client", "freelancer"]).optional(),
  timestamp: z.string().optional(),
});
export type ClientMessage = z.infer<typeof MessageSchema>;

export const SourceCitationSchema = z.object({
  messageId: z.string().min(1),
  quote: z.string().min(1),
  charStart: z.number().int().min(0).optional(),
  charEnd: z.number().int().min(0).optional(),
});
export type SourceCitation = z.infer<typeof SourceCitationSchema>;

export const SemanticTripleSchema = z.object({
  actor: z.string().nullable().optional(),
  action: z.string().nullable().optional(),
  timing: z.string().nullable().optional(),
  condition: z.string().nullable().optional(),
  polarity: PolaritySchema.optional(),
});
export type SemanticTriple = z.infer<typeof SemanticTripleSchema>;

export const FindingSchema = z.object({
  id: z.string().min(1).max(64),
  status: FindingStatusSchema,
  kind: FindingKindSchema,
  value: z.string().nullable(),
  source: SourceCitationSchema.nullable(),
  triple: SemanticTripleSchema.optional(),
  nfrTags: z.array(NfrTagSchema).optional(),
  vaguenessTerms: z.array(z.string()).optional(),
  ambiguityScore: z.number().min(0).max(1).optional(),
  confidence: z.number().min(0).max(1).optional(),
  weight: z.number().min(0).max(100).optional(),
  riskNote: z.string().optional(),
});
export type Finding = z.infer<typeof FindingSchema>;

export const PriorDecisionSchema = z.object({
  id: z.string().min(1).max(64),
  kind: FindingKindSchema,
  value: z.string().min(1),
  quote: z.string().min(1),
  messageId: z.string().min(1),
  status: FindingStatusSchema.default("confirmed"),
  triple: SemanticTripleSchema.optional(),
  weight: z.number().min(0).max(100).optional(),
  locked: z.boolean().optional(),
});
export type PriorDecision = z.infer<typeof PriorDecisionSchema>;

export const QuestionSchema = z.object({
  id: z.string().min(1).optional(),
  decisionId: z.string().min(1),
  text: z.string().min(1),
  priority: z.enum(["critical", "high", "medium", "low"]).optional(),
  rationale: z.string().optional(),
  voiScore: z.number().min(0).max(1).optional(),
});
export type ReviewQuestion = z.infer<typeof QuestionSchema>;

export const EngineVerdictSchema = z.enum([
  "conflict",
  "compatible",
  "unclear",
  "unavailable",
]);
export type EngineVerdict = z.infer<typeof EngineVerdictSchema>;

export const EnsembleAgreementSchema = z.enum([
  "agree_conflict",
  "agree_compatible",
  "disagree_review",
  "single_engine",
]);
export type EnsembleAgreement = z.infer<typeof EnsembleAgreementSchema>;

export * from "./review";

export const ConflictFindingSchema = z.object({
  decisionId: z.string().min(1),
  conflict: z.boolean(),
  verdict: z.enum(["compatible", "clarify", "conflict"]).optional(),
  severity: z.enum(["none", "low", "medium", "high", "critical"]),
  priorEvidence: z.string(),
  replyEvidence: z.string(),
  replyMessageId: z.string(),
  changedDimensions: z.array(ChangedDimensionSchema),
  explanation: z.string(),
  possibleImpacts: z.array(z.string()),
  followUpQuestion: z.string().nullable(),
  draftClientReply: z.string().nullable(),
  nfrRisks: z.array(NfrTagSchema).optional(),
  ensemble: z
    .object({
      ruleEngine: EngineVerdictSchema,
      gemini: EngineVerdictSchema,
      nliSidecar: EngineVerdictSchema,
      nliScores: z
        .object({
          entailment: z.number().min(0).max(1),
          neutral: z.number().min(0).max(1),
          contradiction: z.number().min(0).max(1),
        })
        .optional(),
      agreement: EnsembleAgreementSchema,
    })
    .optional(),
});
export type ConflictFinding = z.infer<typeof ConflictFindingSchema>;

export const ReadinessSchema = z.object({
  score: z.number().min(0).max(100),
  blockedByCriticalConflict: z.boolean(),
  blockReason: z.string().nullable(),
  breakdown: z.array(
    z.object({
      label: z.string(),
      weight: z.number(),
      earned: z.number(),
      status: z.enum(["resolved", "partial", "missing", "conflict"]),
    }),
  ),
});
export type ReadinessReport = z.infer<typeof ReadinessSchema>;

export const ReviewMetaSchema = z.object({
  engine: z.enum(["gemini", "hybrid", "local_heuristic"]),
  model: z.string(),
  sidecarUsed: z.boolean(),
  sidecarStatus: z.enum(["online", "offline", "skipped"]).optional(),
  latencyMs: z.number().min(0),
  promptVersion: z.string(),
  rejectedQuoteCount: z.number().int().min(0),
  rejectedDecisionIdCount: z.number().int().min(0),
  negatedQuoteGuardCount: z.number().int().min(0),
  piiRedactedCount: z.number().int().min(0),
  warnings: z.array(z.string()),
});
export type ReviewMeta = z.infer<typeof ReviewMetaSchema>;

export const ReviewRequestSchema = z.object({
  mode: ReviewModeSchema,
  baseVersion: z.number().int().min(0),
  messages: z.array(MessageSchema).min(1).max(30),
  priorDecisions: z.array(PriorDecisionSchema).max(100).default([]),
  engineMode: z.enum(["hybrid", "gemini_baseline", "local_only"]).default("hybrid"),
  modelVariant: z.enum(["accurate", "fast"]).default("accurate"),
  piiRedactedCount: z.number().int().min(0).default(0),
});
export type ReviewRequest = z.infer<typeof ReviewRequestSchema>;

export const ReviewResponseSchema = z.object({
  baseVersion: z.number().int().min(0),
  findings: z.array(FindingSchema),
  checklistIds: z.array(z.string()),
  questions: z.array(ReviewQuestionSchemaFix()),
  conflicts: z.array(ConflictFindingSchema).default([]),
  readiness: ReadinessSchema.optional(),
  riskLevel: RiskLevelSchema.optional(),
  draftBriefSummary: z.string().optional(),
  meta: ReviewMetaSchema.optional(),
});

function ReviewQuestionSchemaFix() {
  return QuestionSchema;
}

export type ReviewResponse = z.infer<typeof ReviewResponseSchema>;

// Strict schema for validating raw Gemini output before guardrails
export const RawModelOutputSchema = z.object({
  findings: z.array(
    z.object({
      id: z.string().min(1),
      status: FindingStatusSchema,
      kind: FindingKindSchema,
      value: z.string().nullable(),
      source: z
        .object({
          messageId: z.string().min(1),
          quote: z.string().min(1),
        })
        .nullable(),
      triple: SemanticTripleSchema.optional(),
      nfrTags: z.array(NfrTagSchema).optional(),
      vaguenessTerms: z.array(z.string()).optional(),
      ambiguityScore: z.number().min(0).max(1).optional(),
      confidence: z.number().min(0).max(1).optional(),
      riskNote: z.string().optional(),
    }),
  ),
  questions: z.array(
    z.object({
      decisionId: z.string().min(1),
      text: z.string().min(1),
      priority: z.enum(["critical", "high", "medium", "low"]).optional(),
      rationale: z.string().optional(),
    }),
  ),
  conflicts: z
    .array(
      z.object({
        decisionId: z.string().min(1),
        conflict: z.boolean(),
        severity: z.enum(["none", "low", "medium", "high", "critical"]),
        priorEvidence: z.string(),
        replyEvidence: z.string(),
        replyMessageId: z.string(),
        changedDimensions: z.array(ChangedDimensionSchema),
        explanation: z.string(),
        possibleImpacts: z.array(z.string()),
        followUpQuestion: z.string().nullable(),
        draftClientReply: z.string().nullable(),
        nfrRisks: z.array(NfrTagSchema).optional(),
      }),
    )
    .optional(),
  draftBriefSummary: z.string().optional(),
});
export type RawModelOutput = z.infer<typeof RawModelOutputSchema>;

// Local IndexedDB storage types
export interface EditableBriefFields {
  title: string;
  summary: string;
  deliverables: Array<{ id: string; text: string; confirmed: boolean; quote?: string; messageId?: string }>;
  exclusions: Array<{ id: string; text: string; quote?: string; messageId?: string }>;
  openFields: Array<{ id: string; label: string; value: string; status: "tbc" | "answered" }>;
  questions: Array<{ id: string; decisionId: string; text: string; priority: "critical" | "high" | "medium" | "low"; answered: boolean }>;
}

export interface ChangeOrderCard {
  id: string;
  createdAt: string;
  decisionId: string;
  summary: string;
  priorQuote: string;
  replyQuote: string;
  possibleImpacts: string[];
  status: "proposed" | "sent" | "accepted" | "declined";
  draftReply: string;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  type:
    | "project_created"
    | "initial_review"
    | "manual_edit"
    | "followup_review"
    | "change_accepted"
    | "change_declined"
    | "quote_separately"
    | "stale_reply_blocked"
    | "version_restored";
  version: number;
  summary: string;
  detail?: string;
}

export interface BriefVersion {
  version: number;
  parentVersion: number | null;
  createdAt: string;
  contentHash: string;
  note: string;
  messages: ClientMessage[];
  review: ReviewResponse;
  brief: EditableBriefFields;
  approved: boolean;
}

export interface ProjectRecord {
  localOnly?: boolean;
  id: string;
  name: string;
  domain: string;
  createdAt: string;
  updatedAt: string;
  currentVersion: number;
  versions: BriefVersion[];
  changeOrders: ChangeOrderCard[];
  auditLog: AuditEvent[];
}

// Evaluation benchmark schemas
export const ScopePairCaseSchema = z.object({
  id: z.string(),
  domain: z.string(),
  request: z.string(),
  reply: z.string(),
  expected: z.object({
    conflict: z.boolean(),
    priorEvidence: z.string(),
    initialTaskChecks: z.array(z.string()),
    initialExclusion: z.string().nullable(),
    followUpIntent: z.string().nullable(),
    possibleImpactOnly: z.string().nullable(),
    approvedVersionUnchangedBeforeReview: z.boolean(),
  }),
});
export type ScopePairCase = z.infer<typeof ScopePairCaseSchema>;

export interface EvalCaseOutcome {
  id: string;
  domain: string;
  expectedConflict: boolean;
  predictedConflict: boolean;
  correct: boolean;
  inventedQuotes: number;
  exclusionPreserved: boolean;
  taskRecall: number;
  latencyMs: number;
  engine: string;
  agreement?: string;
  priorEvidenceFound: boolean;
  note?: string;
}

export interface EvalReport {
  id: string;
  timestamp: string;
  dataset: string;
  engineMode: "hybrid" | "gemini_baseline" | "local_only";
  model: string;
  totalCases: number;
  tp: number;
  tn: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  falseAlarmRate: number;
  inventedQuoteCount: number;
  exclusionPreservationRate: number;
  avgTaskRecall: number;
  avgLatencyMs: number;
  cases: EvalCaseOutcome[];
}
