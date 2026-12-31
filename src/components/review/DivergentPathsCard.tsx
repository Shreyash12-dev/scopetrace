"use client";

import React from "react";
import { GitFork, ArrowRight } from "lucide-react";
import type { DivergentPathPair } from "@/lib/nlp/clarify-gpt";

interface DivergentPathsCardProps {
  pairs: DivergentPathPair[];
  onCopyQuestion: (question: string) => void;
}

/**
 * ClarifyGPT-inspired 2-path visualizer showing two plausible readings of an
 * ambiguous phrase and the resulting effort swing (clearly labeled internal estimate).
 */
export function DivergentPathsCard({
  pairs,
  onCopyQuestion,
}: DivergentPathsCardProps) {
  if (pairs.length === 0) return null;

  return (
    <section className="print-card rounded-lg border border-[var(--unclear-bd)] bg-[var(--surface-elevated)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitFork className="h-4 w-4 text-[var(--unclear-fg)]" aria-hidden="true" />
          <h3 className="text-sm font-semibold">
            Divergent Interpretation Preview (ClarifyGPT Check)
          </h3>
        </div>
        <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
          Internal estimate — not agreed scope
        </span>
      </div>

      <div className="space-y-4">
        {pairs.map((pair) => (
          <div
            key={pair.id}
            className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium">
                Trigger:{" "}
                <span className="rounded bg-[var(--unclear-bg)] border border-[var(--unclear-bd)] px-1.5 py-0.5 font-mono text-[var(--unclear-fg)]">
                  &ldquo;{pair.triggerPhrase}&rdquo;
                </span>{" "}
                <span className="ml-1 uppercase text-[10px] text-[var(--text-muted)]">
                  ({pair.category})
                </span>
              </div>
              <span className="rounded-full bg-[var(--conflict-bg)] border border-[var(--conflict-bd)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--conflict-fg)] tabular-nums">
                {pair.effortMultiplier}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-md border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)]/40 p-3 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-semibold text-[var(--confirmed-fg)] truncate">
                    {pair.pathA.label}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[var(--confirmed-fg)] shrink-0 tabular-nums">
                    {pair.pathA.hoursRange}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">{pair.pathA.description}</p>
                <ul className="mt-2 space-y-1 text-[11px]">
                  {pair.pathA.keyWork.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-md border border-[var(--conflict-bd)] bg-[var(--conflict-bg)]/40 p-3 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-semibold text-[var(--conflict-fg)] truncate">
                    {pair.pathB.label}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[var(--conflict-fg)] shrink-0 tabular-nums">
                    {pair.pathB.hoursRange}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">{pair.pathB.description}</p>
                <ul className="mt-2 space-y-1 text-[11px]">
                  {pair.pathB.keyWork.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)] text-xs">
              <span className="flex items-center gap-1.5 text-[var(--text-primary)] min-w-0">
                <ArrowRight className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">{pair.question}</span>
              </span>
              <button
                type="button"
                onClick={() => onCopyQuestion(pair.question)}
                className="shrink-0 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--surface-subtle)]"
              >
                Copy question
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
