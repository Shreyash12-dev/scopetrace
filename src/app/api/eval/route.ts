import { NextResponse } from "next/server";
import { z } from "zod";
import { SCOPE_PAIR_CASES } from "@/lib/demo/scenarios";
import {
  aggregateEvalReport,
  runLocalBenchmarkSuite,
} from "@/lib/server/eval-runner";
import { callGeminiReview, isGeminiConfigured } from "@/lib/ai/gemini";
import { verifyModelOutput } from "@/lib/server/verify";
import { runRuleConflictCheck } from "@/lib/server/diff";
import type { EvalCaseOutcome, PriorDecision } from "@/lib/contracts";

const EvalRequestSchema = z.object({
  engineMode: z.enum(["local_only", "hybrid", "gemini_baseline"]).default("local_only"),
  maxCases: z.number().int().min(1).max(12).default(12),
});

export async function POST(request: Request) {
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = EvalRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid eval request.", code: "VALIDATION_ERROR" },
      { status: 400 },
    );
  }

  const { engineMode, maxCases } = parsed.data;
  const subset = SCOPE_PAIR_CASES.slice(0, maxCases);

  if (engineMode === "local_only" || !isGeminiConfigured()) {
    const report = runLocalBenchmarkSuite(
      subset,
      `scope-pairs.json (${subset.length} cases)`,
    );
    return NextResponse.json(
      {
        report,
        fallbackUsed: engineMode !== "local_only" && !isGeminiConfigured(),
        note:
          engineMode !== "local_only" && !isGeminiConfigured()
            ? "GEMINI_API_KEY not configured — ran Local-Only Rule Engine benchmark transparently."
            : undefined,
      },
      { status: 200 },
    );
  }

  // Live Gemini / Hybrid ablation run
  const outcomes: EvalCaseOutcome[] = [];
  let modelName = "gemini-3.8-flash";

  for (const c of subset) {
    const t0 = performance.now();
    try {
      const isBaseline = engineMode === "gemini_baseline";
      const initRaw = await callGeminiReview({
        mode: "initial",
        messages: [{ id: "m1", text: c.request }],
        priorDecisions: [],
        variant: isBaseline ? "fast" : "accurate",
        baseline: isBaseline,
        signal: request.signal,
      });
      modelName = initRaw.model;

      const initVer = isBaseline
        ? {
            findings: initRaw.raw.findings,
            rejectedQuoteCount: initRaw.raw.findings.filter(
              (f) => f.status !== "missing" && f.source?.quote && !c.request.includes(f.source.quote),
            ).length,
          }
        : verifyModelOutput(initRaw.raw, [{ id: "m1", text: c.request }], []);

      const priorDecisions: PriorDecision[] = initVer.findings
        .filter((f) => f.status === "confirmed" && f.source?.quote && c.request.includes(f.source.quote))
        .map((f) => ({
          id: f.id,
          kind: f.kind,
          value: f.value ?? f.source!.quote,
          quote: f.source!.quote,
          messageId: "m1",
          status: "confirmed",
          triple: f.triple,
          locked: true,
        }));

      const followRaw = await callGeminiReview({
        mode: "followup",
        messages: [
          { id: "m1", text: c.request },
          { id: "m2", text: c.reply },
        ],
        priorDecisions,
        variant: isBaseline ? "fast" : "accurate",
        baseline: isBaseline,
        signal: request.signal,
      });

      const followVer = isBaseline
        ? { conflicts: followRaw.raw.conflicts ?? [] }
        : verifyModelOutput(
            followRaw.raw,
            [
              { id: "m1", text: c.request },
              { id: "m2", text: c.reply },
            ],
            priorDecisions,
          );

      const ruleHits = !isBaseline
        ? runRuleConflictCheck(priorDecisions, [
            { id: "m1", text: c.request },
            { id: "m2", text: c.reply },
          ])
        : [];

      const predictedConflict =
        followVer.conflicts.some((cf) => cf.conflict) || ruleHits.length > 0;

      const findingText = initVer.findings
        .map((f) => `${f.value ?? ""} ${f.source?.quote ?? ""}`.toLowerCase())
        .join(" ");
      let matched = 0;
      for (const t of c.expected.initialTaskChecks) {
        const ws = t.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
        if (ws.length === 0 || ws.filter((w) => findingText.includes(w)).length >= Math.max(1, Math.floor(ws.length * 0.45))) {
          matched += 1;
        }
      }
      const taskRecall =
        c.expected.initialTaskChecks.length > 0
          ? matched / c.expected.initialTaskChecks.length
          : 1;

      const exclusionPreserved = c.expected.initialExclusion
        ? initVer.findings.some(
            (f) => f.kind === "exclusion" && f.source?.quote && c.request.includes(f.source.quote),
          )
        : true;

      outcomes.push({
        id: c.id,
        domain: c.domain,
        expectedConflict: c.expected.conflict,
        predictedConflict,
        correct: predictedConflict === c.expected.conflict,
        inventedQuotes: initVer.rejectedQuoteCount,
        exclusionPreserved,
        taskRecall: Math.round(taskRecall * 100) / 100,
        latencyMs: Math.round(performance.now() - t0),
        engine: engineMode,
        priorEvidenceFound: priorDecisions.some((d) =>
          d.quote.toLowerCase().includes(c.expected.priorEvidence.toLowerCase().slice(0, 16)),
        ),
      });
    } catch (err) {
      outcomes.push({
        id: c.id,
        domain: c.domain,
        expectedConflict: c.expected.conflict,
        predictedConflict: false,
        correct: false,
        inventedQuotes: 0,
        exclusionPreserved: false,
        taskRecall: 0,
        latencyMs: Math.round(performance.now() - t0),
        engine: engineMode,
        priorEvidenceFound: false,
        note: err instanceof Error ? err.message : "Error during eval",
      });
    }
  }

  const report = aggregateEvalReport(
    `scope-pairs.json (${subset.length} cases)`,
    engineMode,
    modelName,
    outcomes,
  );
  return NextResponse.json({ report }, { status: 200 });
}
