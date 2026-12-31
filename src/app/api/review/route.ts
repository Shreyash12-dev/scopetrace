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
import {
  queryNfrSidecar,
  queryNliSidecar,
} from "@/lib/server/ml-client";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { computeReadiness, verifyModelOutput } from "@/lib/server/verify";

const MAX_BODY_BYTES = 24_000;

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const rl = checkRateLimit(ip);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.`,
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

  if (bodyText.length > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: "Request exceeds 24 KB safety limit.", code: "PAYLOAD_TOO_LARGE" },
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

  // Explicit Local-Only Privacy Mode (or clean fallback when GEMINI_API_KEY is unset)
  if (req.engineMode === "local_only" || !isGeminiConfigured()) {
    const localResult = runLocalHeuristicReview(req);
    const warnings = [...(localResult.meta?.warnings ?? [])];

    // If the user asked for hybrid and sidecar is online, enrich with DeBERTa NLI & NFR tags even without Gemini!
    let sidecarUsed = false;
    if (req.engineMode === "hybrid" && req.mode === "followup" && localResult.conflicts.length > 0) {
      const updatedConflicts: ConflictFinding[] = [];
      for (const cf of localResult.conflicts) {
        const nli = await queryNliSidecar(cf.priorEvidence, cf.replyEvidence, request.signal);
        if (nli) {
          sidecarUsed = true;
          const fused = resolveEnsembleAgreement("conflict", "unavailable", nli.verdict);
          updatedConflicts.push({
            ...cf,
            conflict: fused.finalConflict,
            ensemble: {
              ruleEngine: "conflict",
              gemini: "unavailable",
              nliSidecar: nli.verdict,
              nliScores: {
                entailment: nli.entailment,
                neutral: nli.neutral,
                contradiction: nli.contradiction,
              },
              agreement: fused.agreement,
            },
          });
        } else {
          updatedConflicts.push(cf);
        }
      }
      localResult.conflicts = updatedConflicts;
    }

    if (req.engineMode !== "local_only" && !isGeminiConfigured()) {
      warnings.push(
        "GEMINI_API_KEY not configured on server — ran transparent local NLP & rule engine instead. Add your key in .env.local for Gemini 3.8 Flash analysis.",
      );
    }

    const response = {
      ...localResult,
      meta: {
        ...localResult.meta!,
        engine: sidecarUsed ? ("hybrid" as const) : ("local_heuristic" as const),
        sidecarUsed,
        sidecarStatus: sidecarUsed ? ("online" as const) : ("offline" as const),
        latencyMs: Math.round(performance.now() - t0),
        warnings,
      },
    };
    return NextResponse.json(response, { status: 200 });
  }

  // Live Gemini 3.x + Zero-Hallucination Neuro-Symbolic Firewall + Optional DeBERTa NLI Sidecar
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

    const verified = verifyModelOutput(gemini.raw, req.messages, req.priorDecisions);
    const warnings = [...verified.warnings];
    let sidecarUsed = false;
    let sidecarStatus: "online" | "offline" | "skipped" = isBaseline ? "skipped" : "offline";

    let finalConflicts: ConflictFinding[] = verified.conflicts;

    if (!isBaseline && req.mode === "followup" && req.priorDecisions.length > 0) {
      const ruleConflicts = runRuleConflictCheck(req.priorDecisions, req.messages);
      const mergedByDecision = new Map<string, ConflictFinding>();

      for (const gc of verified.conflicts) {
        mergedByDecision.set(gc.decisionId, gc);
      }

      for (const rc of ruleConflicts) {
        const existing = mergedByDecision.get(rc.decisionId);
        if (existing) {
          const fused = resolveEnsembleAgreement(
            "conflict",
            existing.conflict ? "conflict" : "compatible",
            "unavailable",
          );
          mergedByDecision.set(rc.decisionId, {
            ...existing,
            changedDimensions: Array.from(
              new Set([...existing.changedDimensions, ...rc.changedDimensions]),
            ),
            possibleImpacts: Array.from(
              new Set([...existing.possibleImpacts, ...rc.possibleImpacts]),
            ),
            nfrRisks: Array.from(
              new Set([...(existing.nfrRisks ?? []), ...(rc.nfrRisks ?? [])]),
            ),
            ensemble: {
              ruleEngine: "conflict",
              gemini: existing.conflict ? "conflict" : "compatible",
              nliSidecar: "unavailable",
              agreement: fused.agreement,
            },
          });
        } else {
          mergedByDecision.set(rc.decisionId, {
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

      // Cross-check each candidate conflict pair via DeBERTa-v3 NLI sidecar in parallel
      const entries = Array.from(mergedByDecision.values());
      const enriched = await Promise.all(
        entries.map(async (cf) => {
          const nli = await queryNliSidecar(cf.priorEvidence, cf.replyEvidence, request.signal);
          if (!nli) return cf;
          sidecarUsed = true;
          sidecarStatus = "online";
          const ruleV = cf.ensemble?.ruleEngine ?? "unavailable";
          const gemV = cf.ensemble?.gemini ?? "unavailable";
          const fused = resolveEnsembleAgreement(ruleV, gemV, nli.verdict);
          return {
            ...cf,
            conflict: fused.finalConflict,
            ensemble: {
              ruleEngine: ruleV,
              gemini: gemV,
              nliSidecar: nli.verdict,
              nliScores: {
                entailment: nli.entailment,
                neutral: nli.neutral,
                contradiction: nli.contradiction,
              },
              agreement: fused.agreement,
            },
          };
        }),
      );
      finalConflicts = enriched;
    }

    // Optional NFR classifier enrichment for confirmed findings
    if (!isBaseline && verified.findings.length > 0) {
      const sampleText = verified.findings
        .filter((f) => f.source?.quote)
        .slice(0, 1)
        .map((f) => f.source!.quote)
        .join(" ");
      if (sampleText) {
        const nfr = await queryNfrSidecar(sampleText, request.signal);
        if (nfr) {
          sidecarUsed = true;
          sidecarStatus = "online";
        }
      }
    }

    const { readiness, riskLevel } = computeReadiness(verified.findings, finalConflicts);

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
        engine: isBaseline ? ("gemini" as const) : ("hybrid" as const),
        model: gemini.model,
        sidecarUsed,
        sidecarStatus,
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
      err instanceof Error ? err.message : "Unexpected review service error.";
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
