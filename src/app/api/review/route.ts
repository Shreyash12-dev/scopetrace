import { NextResponse } from "next/server";
import {
  ReviewRequestSchema,
  ReviewResponseSchema,
  type ConflictFinding,
} from "@/lib/contracts";
import { callGeminiReview, isGeminiConfigured } from "@/lib/ai/gemini";
import { runLocalHeuristicReview } from "@/lib/nlp/heuristic";
import {
  resolveEnsembleAgreement,
  runRuleConflictCheck,
} from "@/lib/server/diff";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { computeReadiness, verifyModelOutput } from "@/lib/server/verify";

const MAX_BODY_BYTES = 24_000;

export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const rl = checkRateLimit(ip);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: `Too many requests. Please wait ${rl.retryAfterSec}s and retry.`,
        code: "RATE_LIMITED",
      },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  let bodyText: string;
  try {
    bodyText = await request.text();
  } catch {
    return NextResponse.json(
      { error: "Unable to read request body.", code: "INVALID_BODY" },
      { status: 400 },
    );
  }

  if (Buffer.byteLength(bodyText, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json(
      {
        error: "Request exceeds 24 KB limit. Paste a shorter excerpt.",
        code: "PAYLOAD_TOO_LARGE",
      },
      { status: 413 },
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(bodyText);
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON.", code: "INVALID_JSON" },
      { status: 400 },
    );
  }

  const parsed = ReviewRequestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid review request payload.",
        code: "VALIDATION_ERROR",
        issues: parsed.error.issues.slice(0, 5),
      },
      { status: 400 },
    );
  }

  const req = parsed.data;
  const t0 = performance.now();

  if (req.engineMode === "local_only" || !isGeminiConfigured()) {
    const localResult = runLocalHeuristicReview(req);
    const warnings = [...(localResult.meta?.warnings ?? [])];

    if (req.engineMode !== "local_only" && !isGeminiConfigured()) {
      warnings.push(
        "GEMINI_API_KEY is not set in .env.local — ran local rule-based review instead. Your draft is safe.",
      );
    }

    return NextResponse.json(
      {
        ...localResult,
        meta: {
          ...localResult.meta!,
          engine: "local_heuristic" as const,
          sidecarUsed: false,
          sidecarStatus: "skipped" as const,
          latencyMs: Math.round(performance.now() - t0),
          warnings,
        },
      },
      { status: 200 },
    );
  }

  try {
    const isBaseline = req.engineMode === "gemini_baseline";
    const gemini = await callGeminiReview({
      mode: req.mode,
      messages: req.messages,
      priorDecisions: req.priorDecisions,
      variant: isBaseline ? "fast" : req.modelVariant,
      baseline: isBaseline,
      signal: request.signal,
    });

    const verified = verifyModelOutput(
      gemini.raw,
      req.messages,
      req.priorDecisions,
    );
    const warnings = [...verified.warnings];
    let finalConflicts: ConflictFinding[] = verified.conflicts.map((cf) => {
      if (gemini.promptVersion.endsWith(":clarify")) {
        return { ...cf, verdict: "clarify" as const };
      }
      if (gemini.promptVersion.endsWith(":compatible")) {
        return { ...cf, verdict: "compatible" as const };
      }
      if (gemini.promptVersion.endsWith(":conflict")) {
        return { ...cf, verdict: "conflict" as const };
      }
      return cf;
    });

    if (!isBaseline && req.mode === "followup" && req.priorDecisions.length > 0) {
      const ruleConflicts = runRuleConflictCheck(
        req.priorDecisions,
        req.messages,
      );
      const byDecision = new Map<string, ConflictFinding>();
      for (const gc of verified.conflicts) {
        byDecision.set(gc.decisionId, gc);
      }
      for (const rc of ruleConflicts) {
        const existing = byDecision.get(rc.decisionId);
        if (existing) {
          const fused = resolveEnsembleAgreement(
            "conflict",
            existing.conflict ? "conflict" : "compatible",
            "unavailable",
          );
          byDecision.set(rc.decisionId, {
            ...existing,
            changedDimensions: Array.from(
              new Set([...existing.changedDimensions, ...rc.changedDimensions]),
            ),
            possibleImpacts: Array.from(
              new Set([...existing.possibleImpacts, ...rc.possibleImpacts]),
            ),
            ensemble: {
              ruleEngine: "conflict",
              gemini: existing.conflict ? "conflict" : "compatible",
              nliSidecar: "unavailable",
              agreement: fused.agreement,
            },
          });
        } else {
          byDecision.set(rc.decisionId, {
            ...rc,
            ensemble: {
              ruleEngine: "conflict",
              gemini: "compatible",
              nliSidecar: "unavailable",
              agreement: "disagree_review",
            },
          });
        }
      }
      finalConflicts = Array.from(byDecision.values());
    }

    const { readiness, riskLevel } = computeReadiness(
      verified.findings,
      finalConflicts,
    );

    const payload = {
      baseVersion: req.baseVersion,
      findings: verified.findings,
      checklistIds: verified.checklistIds,
      questions: verified.questions,
      conflicts: finalConflicts,
      readiness,
      riskLevel,
      draftBriefSummary: gemini.raw.draftBriefSummary,
      meta: {
        engine: "gemini" as const,
        model: gemini.model,
        sidecarUsed: false,
        sidecarStatus: "skipped" as const,
        latencyMs: Math.round(performance.now() - t0),
        promptVersion: gemini.promptVersion,
        rejectedQuoteCount: verified.rejectedQuoteCount,
        rejectedDecisionIdCount: verified.rejectedDecisionIdCount,
        negatedQuoteGuardCount: verified.negatedQuoteGuardCount,
        piiRedactedCount: req.piiRedactedCount,
        warnings,
      },
    };

    const checked = ReviewResponseSchema.parse(payload);
    return NextResponse.json(checked, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Review service failed unexpectedly.";
    return NextResponse.json(
      {
        error: message,
        code: "REVIEW_FAILED",
        draftPreserved: true,
      },
      { status: 502 },
    );
  }
}
