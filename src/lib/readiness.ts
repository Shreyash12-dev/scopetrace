import type { Finding, ConflictFinding, ReadinessReport, RiskLevel } from "./contracts";

export const WEIGHT_BY_KIND: Record<Finding["kind"], number> = {
  deliverable: 30,
  decision: 25,
  date: 20,
  exclusion: 15,
  constraint: 15,
  responsibility: 15,
  acceptance_criteria: 20,
};

/**
 * Computes explainable Brief Readiness Score (0–100%).
 * Any unresolved critical conflict hard-blocks approval even at a high score.
 */
export function computeReadiness(
  findings: Finding[],
  conflicts: ConflictFinding[],
): { readiness: ReadinessReport; riskLevel: RiskLevel } {
  const activeConflicts = conflicts.filter((c) => c.conflict);
  const blockedByCriticalConflict = activeConflicts.some(
    (c) => c.severity === "critical" || c.severity === "high",
  );

  if (findings.length === 0) {
    return {
      readiness: {
        score: 0,
        blockedByCriticalConflict,
        blockReason: blockedByCriticalConflict
          ? "Unresolved scope conflict blocks approval."
          : null,
        breakdown: [],
      },
      riskLevel: blockedByCriticalConflict ? "critical" : "medium",
    };
  }

  let totalWeight = 0;
  let totalEarned = 0;
  const breakdown: ReadinessReport["breakdown"] = [];

  for (const f of findings) {
    const w = f.weight ?? WEIGHT_BY_KIND[f.kind] ?? 15;
    totalWeight += w;
    const isConflicted = activeConflicts.some((c) => c.decisionId === f.id);
    if (isConflicted) {
      breakdown.push({
        label: f.value ?? f.source?.quote ?? f.kind,
        weight: w,
        earned: 0,
        status: "conflict",
      });
    } else if (f.status === "confirmed") {
      totalEarned += w;
      breakdown.push({
        label: f.value ?? f.source?.quote ?? f.kind,
        weight: w,
        earned: w,
        status: "resolved",
      });
    } else if (f.status === "unclear") {
      const partial = Math.round(w * 0.35);
      totalEarned += partial;
      breakdown.push({
        label: f.source?.quote ?? f.kind,
        weight: w,
        earned: partial,
        status: "partial",
      });
    } else {
      breakdown.push({
        label: `Missing ${f.kind.replace("_", " ")}`,
        weight: w,
        earned: 0,
        status: "missing",
      });
    }
  }

  const score = totalWeight > 0 ? Math.round((totalEarned / totalWeight) * 100) : 0;
  const riskLevel: RiskLevel = blockedByCriticalConflict
    ? "critical"
    : score < 50
      ? "high"
      : score < 80
        ? "medium"
        : "low";

  return {
    readiness: {
      score,
      blockedByCriticalConflict,
      blockReason: blockedByCriticalConflict
        ? `${activeConflicts.length} unresolved scope conflict${activeConflicts.length > 1 ? "s" : ""} must be resolved before approval.`
        : null,
      breakdown,
    },
    riskLevel,
  };
}
