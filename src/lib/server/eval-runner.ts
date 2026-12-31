import type {
  EvalCaseOutcome,
  EvalReport,
  PriorDecision,
  ScopePairCase,
} from "../contracts";
import { runLocalHeuristicReview } from "../nlp/heuristic";
import { inferSemanticTriple } from "../nlp/signals";

/**
 * Computes exact classification & grounding metrics over any labeled ScopePairCase list.
 */
export function aggregateEvalReport(
  datasetName: string,
  engineMode: EvalReport["engineMode"],
  model: string,
  outcomes: EvalCaseOutcome[],
): EvalReport {
  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  let invented = 0;
  let exclPreserved = 0;
  let exclTotal = 0;
  let recallSum = 0;
  let latencySum = 0;

  for (const o of outcomes) {
    if (o.expectedConflict && o.predictedConflict) tp += 1;
    else if (!o.expectedConflict && !o.predictedConflict) tn += 1;
    else if (!o.expectedConflict && o.predictedConflict) fp += 1;
    else fn += 1;

    invented += o.inventedQuotes;
    exclTotal += 1;
    if (o.exclusionPreserved) exclPreserved += 1;
    recallSum += o.taskRecall;
    latencySum += o.latencyMs;
  }

  const total = outcomes.length;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const accuracy = total > 0 ? (tp + tn) / total : 0;
  const falseAlarmRate = fp + tn > 0 ? fp / (fp + tn) : 0;

  return {
    id: `eval-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    dataset: datasetName,
    engineMode,
    model,
    totalCases: total,
    tp,
    tn,
    fp,
    fn,
    precision: Math.round(precision * 1000) / 1000,
    recall: Math.round(recall * 1000) / 1000,
    f1: Math.round(f1 * 1000) / 1000,
    accuracy: Math.round(accuracy * 1000) / 1000,
    falseAlarmRate: Math.round(falseAlarmRate * 1000) / 1000,
    inventedQuoteCount: invented,
    exclusionPreservationRate: exclTotal > 0 ? Math.round((exclPreserved / exclTotal) * 1000) / 1000 : 1,
    avgTaskRecall: total > 0 ? Math.round((recallSum / total) * 1000) / 1000 : 0,
    avgLatencyMs: total > 0 ? Math.round(latencySum / total) : 0,
    cases: outcomes,
  };
}

/**
 * Runs deterministic local NLP + Rule Engine evaluation synchronously over scope pairs.
 * Used both in Vitest regression checks and inside /eval live Local-Only benchmark runs.
 */
export function runLocalBenchmarkSuite(
  cases: ScopePairCase[],
  datasetName = "scope-pairs.json (12 cases)",
): EvalReport {
  const outcomes: EvalCaseOutcome[] = [];

  for (const c of cases) {
    const t0 = performance.now();

    // 1. Initial review
    const init = runLocalHeuristicReview({
      mode: "initial",
      baseVersion: 0,
      messages: [{ id: "m1", text: c.request }],
      priorDecisions: [],
      engineMode: "local_only",
      modelVariant: "fast",
      piiRedactedCount: 0,
    });

    // Check task recall via content word match
    const findingText = init.findings.map((f) => `${f.value ?? ""} ${f.source?.quote ?? ""}`.toLowerCase()).join(" ");
    let matchedTasks = 0;
    for (const expectedTask of c.expected.initialTaskChecks) {
      const words = expectedTask
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3);
      const hitCount = words.filter((w) => findingText.includes(w)).length;
      if (words.length === 0 || hitCount >= Math.max(1, Math.floor(words.length * 0.45))) {
        matchedTasks += 1;
      }
    }
    const taskRecall =
      c.expected.initialTaskChecks.length > 0
        ? matchedTasks / c.expected.initialTaskChecks.length
        : 1;

    // Check quote hallucination (must be 0!)
    let inventedQuotes = 0;
    for (const f of init.findings) {
      if (f.status !== "missing" && f.source?.quote && !c.request.includes(f.source.quote)) {
        inventedQuotes += 1;
      }
    }

    // Check exclusion preservation
    const exclusionPreserved = c.expected.initialExclusion
      ? init.findings.some(
          (f) =>
            (f.kind === "exclusion" || f.triple?.polarity === "excluded") &&
            f.source?.quote &&
            c.request.includes(f.source.quote),
        )
      : true;

    // Build prior decisions from initial findings
    const priorDecisions: PriorDecision[] = init.findings
      .filter((f) => f.status === "confirmed" && f.source?.quote)
      .map((f) => ({
        id: f.id,
        kind: f.kind,
        value: f.value ?? f.source!.quote,
        quote: f.source!.quote,
        messageId: "m1",
        status: "confirmed",
        triple: f.triple ?? inferSemanticTriple(f.source!.quote),
        locked: true,
      }));

    // 2. Follow-up review
    const follow = runLocalHeuristicReview({
      mode: "followup",
      baseVersion: 1,
      messages: [
        { id: "m1", text: c.request },
        { id: "m2", text: c.reply },
      ],
      priorDecisions,
      engineMode: "local_only",
      modelVariant: "fast",
      piiRedactedCount: 0,
    });

    const predictedConflict = follow.conflicts.some((cf) => cf.conflict);
    const priorEvidenceFound = follow.conflicts.some(
      (cf) => cf.priorEvidence.toLowerCase().includes(c.expected.priorEvidence.toLowerCase().slice(0, 18)),
    ) || priorDecisions.some((d) => d.quote.includes(c.expected.priorEvidence.replace(/[.!?]+$/, "")));

    outcomes.push({
      id: c.id,
      domain: c.domain,
      expectedConflict: c.expected.conflict,
      predictedConflict,
      correct: predictedConflict === c.expected.conflict,
      inventedQuotes,
      exclusionPreserved,
      taskRecall: Math.round(taskRecall * 100) / 100,
      latencyMs: Math.max(1, Math.round(performance.now() - t0)),
      engine: "local_heuristic",
      agreement: follow.conflicts[0]?.ensemble?.agreement ?? "single_engine",
      priorEvidenceFound,
      note:
        predictedConflict === c.expected.conflict
          ? undefined
          : `Expected conflict=${c.expected.conflict}, got ${predictedConflict}`,
    });
  }

  return aggregateEvalReport(datasetName, "local_only", "scopetrace-local-nlp-v1", outcomes);
}
