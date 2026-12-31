"use client";

import React, { useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  Copy,
  Download,
  FilePlus2,
  Loader2,
  Scale,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  ChangeOrderCard,
  ConflictFinding,
  ProjectRecord,
  ReviewResponse,
} from "@/lib/contracts";
import type { DemoScenario } from "@/lib/demo/scenarios";
import { buildAdversarialDebateTrace } from "@/lib/nlp/debate";
import { formatChangeOrderHtml } from "@/lib/export/change-order-html";

interface ScopeGuardPanelProps {
  project: ProjectRecord;
  scenario: DemoScenario | null;
  followUpText: string;
  onChangeFollowUpText: (text: string) => void;
  analyzing: boolean;
  pendingReview: ReviewResponse | null;
  onRunFollowUp: () => void;
  onAcceptChange: (conflict: ConflictFinding | null) => void;
  onDeclineChange: () => void;
  onQuoteSeparately: (conflict: ConflictFinding, draftReply: string) => void;
  onCopyText: (text: string, label: string) => void;
}

export function ScopeGuardPanel({
  project,
  scenario,
  followUpText,
  onChangeFollowUpText,
  analyzing,
  pendingReview,
  onRunFollowUp,
  onAcceptChange,
  onDeclineChange,
  onQuoteSeparately,
  onCopyText,
}: ScopeGuardPanelProps) {
  const [replyEdits, setReplyEdits] = useState<Record<string, string>>({});
  const [effortEdits, setEffortEdits] = useState<Record<string, { min: number; max: number }>>({});
  const activeVersion = project.versions[project.versions.length - 1];
  const conflicts = pendingReview?.conflicts ?? [];
  const hasConflict = conflicts.some((c) => c.conflict);

  function downloadChangeOrderHtml(conflict: ConflictFinding, draftReply: string, key: string) {
    const est = effortEdits[key] ?? {
      min: conflict.severity === "critical" ? 16 : 6,
      max: conflict.severity === "critical" ? 32 : 14,
    };
    const html = formatChangeOrderHtml(project, conflict, draftReply, est.min, est.max);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `scopetrace-change-order-v${activeVersion.version}-${conflict.decisionId}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              Follow-Up Scope Guard — &ldquo;Is that in the quote?&rdquo;
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Paste a later client message. Approved <strong>v{activeVersion.version}</strong> stays untouched until you explicitly accept a change.
            </p>
          </div>
          {scenario && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onChangeFollowUpText(scenario.compatibleFollowUp)}
                className="rounded-md border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)] px-2.5 py-1 text-xs font-medium text-[var(--confirmed-fg)] hover:opacity-90"
              >
                Load Compatible Reply
              </button>
              <button
                type="button"
                onClick={() => onChangeFollowUpText(scenario.conflictingFollowUp)}
                className="rounded-md border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] px-2.5 py-1 text-xs font-medium text-[var(--conflict-fg)] hover:opacity-90"
              >
                Load Conflicting Reply
              </button>
            </div>
          )}
        </div>

        <label htmlFor="followup-input" className="sr-only">
          Follow-up client message
        </label>
        <textarea
          id="followup-input"
          value={followUpText}
          onChange={(e) => onChangeFollowUpText(e.target.value)}
          rows={3}
          placeholder="Example: Can we just change 'Request received' to 'Seat confirmed' immediately when the form is submitted?"
          className="mt-4 w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm leading-relaxed"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && followUpText.trim()) {
              e.preventDefault();
              onRunFollowUp();
            }
          }}
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[var(--text-muted)]">
            Base lock: <code className="font-mono">v{activeVersion.version}</code> · hash{" "}
            <code className="font-mono">{activeVersion.contentHash}</code>
          </span>
          <button
            type="button"
            disabled={!followUpText.trim() || analyzing}
            onClick={onRunFollowUp}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {analyzing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            )}
            Check Against v{activeVersion.version}
          </button>
        </div>
      </div>

      {pendingReview && !hasConflict && (
        <div className="rounded-lg border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <ShieldCheck className="h-5 w-5 text-[var(--confirmed-fg)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[var(--confirmed-fg)]">
                  No Scope Conflict Detected
                </h3>
                <p className="mt-1 text-sm text-[var(--text-primary)]">
                  This reply appears compatible with approved <strong>v{activeVersion.version}</strong>. You can record it as v{activeVersion.version + 1} or dismiss it without altering the current brief.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onDeclineChange}
                className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-subtle)]"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => onAcceptChange(null)}
                className="rounded-md bg-[var(--confirmed-fg)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                Log in v{activeVersion.version + 1}
              </button>
            </div>
          </div>
        </div>
      )}

      {conflicts.filter((c) => c.conflict).map((conflict, idx) => {
        const key = `${conflict.decisionId}-${idx}`;
        const draftReply = replyEdits[key] ?? conflict.draftClientReply ?? "";
        const agreement = conflict.ensemble?.agreement ?? "single_engine";
        return (
          <div
            key={key}
            className="rounded-lg border border-[var(--conflict-bd)] bg-[var(--surface-elevated)] overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--conflict-bd)] bg-[var(--conflict-bg)] px-5 py-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--conflict-fg)]">
                <AlertOctagon className="h-4 w-4 shrink-0" aria-hidden="true" />
                Possible Scope Conflict ({conflict.severity.toUpperCase()})
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {conflict.changedDimensions.map((dim) => (
                  <span
                    key={dim}
                    className="rounded border border-[var(--conflict-bd)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[var(--conflict-fg)]"
                  >
                    Δ {dim.replace("_", " ")}
                  </span>
                ))}
                <span className="rounded bg-[var(--surface-elevated)] border border-[var(--border-strong)] px-2 py-0.5 font-medium">
                  {agreement === "agree_conflict"
                    ? "Ensemble: Confirmed"
                    : agreement === "disagree_review"
                      ? "Ensemble: Disagreed → Review"
                      : "Rule / Single Engine"}
                </span>
              </div>
            </div>

            <div className="space-y-4 p-5">
              <p className="text-sm text-[var(--text-primary)]">{conflict.explanation}</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-md border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)]/50 p-3 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--confirmed-fg)] mb-1">
                    Agreed in v{activeVersion.version} ({conflict.decisionId})
                  </div>
                  <blockquote className="font-mono text-xs leading-relaxed break-words">
                    &ldquo;{conflict.priorEvidence}&rdquo;
                  </blockquote>
                </div>
                <div className="rounded-md border border-[var(--conflict-bd)] bg-[var(--conflict-bg)]/50 p-3 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--conflict-fg)] mb-1">
                    New Client Reply ({conflict.replyMessageId})
                  </div>
                  <blockquote className="font-mono text-xs leading-relaxed break-words">
                    &ldquo;{conflict.replyEvidence}&rdquo;
                  </blockquote>
                </div>
              </div>

              {conflict.ensemble?.nliScores && (
                <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
                  <div className="font-medium mb-1">Independent DeBERTa-v3 NLI Cross-Check</div>
                  <div className="flex flex-wrap gap-4 tabular-nums text-[var(--text-muted)]">
                    <span>Contradiction: <strong className="text-[var(--conflict-fg)]">{Math.round(conflict.ensemble.nliScores.contradiction * 100)}%</strong></span>
                    <span>Entailment: <strong className="text-[var(--confirmed-fg)]">{Math.round(conflict.ensemble.nliScores.entailment * 100)}%</strong></span>
                    <span>Neutral: <strong>{Math.round(conflict.ensemble.nliScores.neutral * 100)}%</strong></span>
                  </div>
                </div>
              )}

              <div>
                <div className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wide mb-2">
                  Possible Engineering Impacts (Not Confirmed Scope)
                </div>
                <ul className="space-y-1.5 text-sm">
                  {conflict.possibleImpacts.map((imp, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[var(--unclear-fg)] shrink-0" />
                      <span>{imp}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* 3-Role Adversarial Scope Debate Trace (arXiv:2507.12370 + recency-bias isolation) */}
              <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Scale className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  Adversarial Scope Debate Trace (Recency-Bias Isolated)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  {buildAdversarialDebateTrace(conflict, activeVersion.version).map((turn) => (
                    <div
                      key={turn.role}
                      className={`rounded border p-2.5 text-[11px] leading-relaxed ${
                        turn.stance === "protect_baseline"
                          ? "border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)]/40"
                          : turn.stance === "surface_expectation"
                            ? "border-[var(--unclear-bd)] bg-[var(--unclear-bg)]/40"
                            : "border-[var(--accent)]/30 bg-[var(--accent-soft)]/50"
                      }`}
                    >
                      <div className="font-semibold mb-1">{turn.role}</div>
                      <p className="text-[var(--text-primary)]">{turn.argument}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Wethos-Style Modular Effort Exposure Delta */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)]/40 px-3 py-2 text-xs">
                <span className="font-medium text-[var(--unclear-fg)]">
                  Internal Effort Exposure Estimate (not agreed quote)
                </span>
                <div className="flex items-center gap-2 tabular-nums">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    aria-label="Minimum extra hours"
                    value={effortEdits[key]?.min ?? (conflict.severity === "critical" ? 16 : 6)}
                    onChange={(e) =>
                      setEffortEdits((prev) => ({
                        ...prev,
                        [key]: {
                          min: Number(e.target.value) || 0,
                          max: prev[key]?.max ?? (conflict.severity === "critical" ? 32 : 14),
                        },
                      }))
                    }
                    className="w-16 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-1 text-xs"
                  />
                  <span>to</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    aria-label="Maximum extra hours"
                    value={effortEdits[key]?.max ?? (conflict.severity === "critical" ? 32 : 14)}
                    onChange={(e) =>
                      setEffortEdits((prev) => ({
                        ...prev,
                        [key]: {
                          min: prev[key]?.min ?? (conflict.severity === "critical" ? 16 : 6),
                          max: Number(e.target.value) || 0,
                        },
                      }))
                    }
                    className="w-16 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-1 text-xs"
                  />
                  <span className="text-[var(--text-muted)]">extra hrs</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor={`reply-${key}`} className="text-xs font-semibold text-[var(--text-muted)]">
                    Draft Client Reply (Editable)
                  </label>
                  <button
                    type="button"
                    onClick={() => onCopyText(draftReply, "Draft reply")}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-xs hover:bg-[var(--surface-subtle)]"
                  >
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    Copy reply
                  </button>
                </div>
                <textarea
                  id={`reply-${key}`}
                  rows={3}
                  value={draftReply}
                  onChange={(e) =>
                    setReplyEdits((prev) => ({ ...prev, [key]: e.target.value }))
                  }
                  className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => downloadChangeOrderHtml(conflict, draftReply, key)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-medium hover:bg-[var(--surface-subtle)]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Client Approval HTML
                </button>
                <button
                  type="button"
                  onClick={onDeclineChange}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium hover:bg-[var(--surface-subtle)]"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Decline (Keep v{activeVersion.version})
                </button>
                <button
                  type="button"
                  onClick={() => onQuoteSeparately(conflict, draftReply)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] px-3 py-2 text-xs font-medium text-[var(--unclear-fg)] hover:opacity-90"
                >
                  <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Quote Separately (Keep v{activeVersion.version})
                </button>
                <button
                  type="button"
                  onClick={() => onAcceptChange(conflict)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Accept into v{activeVersion.version + 1}
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {project.changeOrders.length > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5">
          <h3 className="text-sm font-semibold mb-3">
            Separate Quote Queue ({project.changeOrders.length})
          </h3>
          <div className="space-y-3">
            {project.changeOrders.map((co: ChangeOrderCard) => (
              <div
                key={co.id}
                className="rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)]/40 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">{co.summary}</span>
                  <span className="rounded bg-[var(--surface-elevated)] border border-[var(--border)] px-2 py-0.5 uppercase tracking-wide text-[10px]">
                    {co.status}
                  </span>
                </div>
                <p className="mt-1 text-[var(--text-muted)]">
                  Reply: &ldquo;{co.replyQuote}&rdquo;
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
