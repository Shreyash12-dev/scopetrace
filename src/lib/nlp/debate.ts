import type { ConflictFinding } from "../contracts";

export interface DebateTurn {
  role: "Builder Advocate" | "Client-Expectation Skeptic" | "Scope Judge";
  stance: "protect_baseline" | "surface_expectation" | "verdict";
  argument: string;
}

/**
 * 3-Role Adversarial Scope Debate Trace (inspired by Multi-Agent Debate for Ambiguity,
 * arXiv:2507.12370, combined with recency-bias isolation).
 *
 * Prevents LLMs from blindly obeying the newest message by explicitly contrasting
 * what was locked in vN vs. what the client likely expects now before rendering a verdict.
 */
export function buildAdversarialDebateTrace(
  conflict: ConflictFinding,
  baseVersion: number,
): DebateTurn[] {
  const dims = conflict.changedDimensions.map((d) => d.replace("_", " ")).join(", ") || "scope";
  return [
    {
      role: "Builder Advocate",
      stance: "protect_baseline",
      argument: `In approved v${baseVersion}, the client agreed to "${conflict.priorEvidence}". Treating the new message as a free tweak would silently change [${dims}] and push unquoted effort (${conflict.possibleImpacts[0] ?? "extra engineering work"}) onto the builder.`,
    },
    {
      role: "Client-Expectation Skeptic",
      stance: "surface_expectation",
      argument: `From the client's perspective, "${conflict.replyEvidence}" may sound like a minor wording or convenience request. Without quoting the old wording side-by-side, they will reasonably assume the new behaviour is included in the original price.`,
    },
    {
      role: "Scope Judge",
      stance: "verdict",
      argument: `Recency-bias lock applied: keep v${baseVersion} unchanged. ${conflict.explanation} Severity: ${conflict.severity.toUpperCase()}. Recommended path: send the clarifying question or queue a separate quote before editing the approved checklist.`,
    },
  ];
}
