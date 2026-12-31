"use client";

import React, { useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  Copy,
  FilePlus2,
  Loader2,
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

interface ScopeGuardScenario {
  id: string;
  title: string;
  domain: string;
  tag: string;
  initialRequest: string;
  compatibleFollowUp: string;
  conflictingFollowUp: string;
}

interface ScopeGuardPanelProps {
  project: ProjectRecord;
  scenario: ScopeGuardScenario | null;
  followUpText: string;
  onChangeFollowUpText: (text: string) => void;
  selectedDecisionId: string;
  onSelectDecisionId: (id: string) => void;
  analyzing: boolean;
  scanProgress?: { done: number; total: number } | null;
  scanSummary?: { checked: number; total: number } | null;
  pendingReview: ReviewResponse | null;
  onRunFollowUp: () => void;
  onRunAllDecisions?: () => void;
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
  selectedDecisionId,
  onSelectDecisionId,
  analyzing,
  scanProgress,
  scanSummary,
  pendingReview,
  onRunFollowUp,
  onRunAllDecisions,
  onAcceptChange,
  onDeclineChange,
  onQuoteSeparately,
  onCopyText,
}: ScopeGuardPanelProps) {
  const [replyEdits, setReplyEdits] = useState<Record<string, string>>({});
  const activeVersion = project.versions[project.versions.length - 1];
  const confirmedDecisions = activeVersion.review.findings.filter(
    (f) => f.status === "confirmed" && Boolean(f.source?.quote),
  );
  const conflicts = pendingReview?.conflicts ?? [];
  const clarifyItems = conflicts.filter((c) => !c.conflict && c.verdict === "clarify");
  const hasConflict = conflicts.some((c) => c.conflict);
  const hasClarify = clarifyItems.length > 0;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">
              Check a new client message against v{activeVersion.version}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Approved <strong>v{activeVersion.version}</strong> stays unchanged until you choose Accept, Decline, or Quote separately.
            </p>
          </div>
          {scenario && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onChangeFollowUpText(scenario.compatibleFollowUp)}
                className="rounded-md border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)] px-2.5 py-1 text-xs font-medium text-[var(--confirmed-fg)] hover:opacity-90"
              >
                Example: clarifying replies
              </button>
              <button
                type="button"
                onClick={() => onChangeFollowUpText(scenario.conflictingFollowUp)}
                className="rounded-md border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] px-2.5 py-1 text-xs font-medium text-[var(--conflict-fg)] hover:opacity-90"
              >
                Example: scope change
              </button>
            </div>
          )}
        </div>

        {confirmedDecisions.length > 0 && (
          <div className="mt-4">
            <label
              htmlFor="target-decision"
              className="block text-xs font-medium text-[var(--text-muted)] mb-1.5"
            >
              Compare against approved decision
            </label>
            <select
              id="target-decision" disabled={analyzing}
              value={selectedDecisionId}
              onChange={(e) => onSelectDecisionId(e.target.value)}
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
            >
              {confirmedDecisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.id} · {d.kind.replace("_", " ")} — {(d.value ?? d.source?.quote ?? "").slice(0, 80)}
                </option>
              ))}
            </select>
          </div>
        )}

        <label htmlFor="followup-input" className="sr-only">
          New client message
        </label>
        <textarea
          id="followup-input" disabled={analyzing}
          value={followUpText}
          onChange={(e) => onChangeFollowUpText(e.target.value)}
          rows={3}
          placeholder="Paste the client's new request or reply..."
          className="mt-4 w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm leading-relaxed"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && followUpText.trim()) {
              e.preventDefault();
              onRunFollowUp();
            }
          }}
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[var(--text-muted)]" aria-live="polite">
            {scanProgress
              ? `Checking decision ${Math.min(scanProgress.done + 1, scanProgress.total)} of ${scanProgress.total}…`
              : (
                <>
                  Base version lock: <code className="font-mono">v{activeVersion.version}</code>
                </>
              )}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {onRunAllDecisions && confirmedDecisions.length > 1 && (
              <button
                type="button"
                disabled={!followUpText.trim() || analyzing}
                onClick={onRunAllDecisions}
                className="inline-flex items-center gap-2 rounded-md border border-[var(--accent)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--accent)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
              >
                {scanProgress ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                )}
                Check all ({confirmedDecisions.length})
              </button>
            )}
            <button
              type="button"
              disabled={!followUpText.trim() || analyzing}
              onClick={onRunFollowUp}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[#f7f2e8] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {analyzing && !scanProgress ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              )}
              Check change
            </button>
          </div>
        </div>
      </section>

      {scanSummary && pendingReview && (
        <div
          role="status"
          className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 py-2 text-xs text-[var(--text-primary)]"
        >
          Scanned <strong>{scanSummary.checked} of {scanSummary.total}</strong> confirmed decisions —{" "}
          <strong>{conflicts.filter((c) => c.conflict).length}</strong> conflict(s),{" "}
          <strong>{clarifyItems.length}</strong> clarify,{" "}
          <strong>{conflicts.filter((c) => !c.conflict && c.verdict !== "clarify").length}</strong> compatible.
          {conflicts.filter((c) => c.conflict).length > 1 && (
            <span className="ml-1 text-[var(--text-muted)]">
              Decline or quote separately per card, or re-check one decision at a time to accept into v{activeVersion.version + 1}.
            </span>
          )}
        </div>
      )}

      {pendingReview && !hasConflict && !hasClarify && (
        <div className="rounded-lg border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <ShieldCheck className="h-5 w-5 text-[var(--confirmed-fg)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-[var(--confirmed-fg)]">
                  No conflict detected
                </h3>
                <p className="mt-1 text-sm text-[var(--text-primary)]">
                  This message matches approved <strong>v{activeVersion.version}</strong>. Record it as v{activeVersion.version + 1} or dismiss.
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
                className="rounded-md bg-[var(--confirmed-fg)] px-3 py-1.5 text-xs font-medium text-[#f7f2e8] hover:opacity-90"
              >
                Save in v{activeVersion.version + 1}
              </button>
            </div>
          </div>
        </div>
      )}

      {clarifyItems.map((item, idx) => (
        <div
          key={`clarify-${item.decisionId}-${idx}`}
          className="rounded-lg border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-[var(--unclear-fg)]">
              Needs clarification (v{activeVersion.version} unchanged)
            </h3>
            <span className="rounded border border-[var(--unclear-bd)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--unclear-fg)]">
              verdict: clarify
            </span>
          </div>
          <p className="text-sm text-[var(--text-primary)]">{item.explanation}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded border border-[var(--confirmed-bd)] bg-[var(--surface-elevated)] p-3">
              <div className="font-medium text-[var(--confirmed-fg)] mb-1">
                Agreed in v{activeVersion.version} ({item.decisionId})
              </div>
              <blockquote className="font-mono">&ldquo;{item.priorEvidence}&rdquo;</blockquote>
            </div>
            <div className="rounded border border-[var(--unclear-bd)] bg-[var(--surface-elevated)] p-3">
              <div className="font-medium text-[var(--unclear-fg)] mb-1">
                New message ({item.replyMessageId})
              </div>
              <blockquote className="font-mono">&ldquo;{item.replyEvidence}&rdquo;</blockquote>
            </div>
          </div>
          {item.followUpQuestion && (
            <p className="text-sm font-medium text-[var(--rust)]">
              Question: {item.followUpQuestion}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {item.draftClientReply && (
              <button
                type="button"
                onClick={() => onCopyText(item.draftClientReply!, "Draft reply")}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy draft reply
              </button>
            )}
            <button
              type="button"
              onClick={onDeclineChange}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium"
            >
              Keep v{activeVersion.version} &amp; dismiss
            </button>
          </div>
        </div>
      ))}

      {conflicts
        .filter((c) => c.conflict)
        .map((conflict, idx) => {
          const key = `${conflict.decisionId}-${idx}`;
          const editId = JSON.stringify([activeVersion.version, key, followUpText]);
          const draftReply = replyEdits[editId] ?? conflict.draftClientReply ?? "";
          return (
            <div
              key={key}
              className="rounded-lg border border-[var(--conflict-bd)] bg-[var(--surface-elevated)] overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--conflict-bd)] bg-[var(--conflict-bg)] px-5 py-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--conflict-fg)]">
                  <AlertOctagon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Possible conflict ({conflict.severity.toUpperCase()})
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {conflict.changedDimensions.map((dim) => (
                    <span
                      key={dim}
                      className="rounded border border-[var(--conflict-bd)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[var(--conflict-fg)]"
                    >
                      {dim.replace("_", " ")}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-4 p-5">
                <p className="text-sm text-[var(--text-primary)]">
                  {conflict.explanation}
                </p>

                {/* Improvement A: Old and new quotes side by side */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-md border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)]/50 p-3 min-w-0">
                    <div className="text-[11px] font-medium text-[var(--confirmed-fg)] mb-1">
                      Old quote (agreed in v{activeVersion.version} · {conflict.decisionId})
                    </div>
                    <blockquote className="font-mono text-xs leading-relaxed break-words">
                      &ldquo;{conflict.priorEvidence}&rdquo;
                    </blockquote>
                  </div>
                  <div className="rounded-md border border-[var(--conflict-bd)] bg-[var(--conflict-bg)]/50 p-3 min-w-0">
                    <div className="text-[11px] font-medium text-[var(--conflict-fg)] mb-1">
                      New quote ({conflict.replyMessageId})
                    </div>
                    <blockquote className="font-mono text-xs leading-relaxed break-words">
                      &ldquo;{conflict.replyEvidence}&rdquo;
                    </blockquote>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-2">
                    Change impact preview (possible impact — not confirmed work)
                  </div>
                  <ul className="space-y-1.5 text-sm">
                    {conflict.possibleImpacts.map((imp, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[var(--rust)] shrink-0" />
                        <span>{imp}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor={`reply-${key}`}
                      className="text-xs font-semibold text-[var(--text-muted)]"
                    >
                      Draft reply for the client (editable)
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
                      setReplyEdits((prev) => ({
                        ...prev,
                        [editId]: e.target.value,
                      }))
                    }
                    className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
                  <button
                    type="button"
                    onClick={onDeclineChange}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium hover:bg-[var(--surface-subtle)]"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Decline (keep v{activeVersion.version})
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuoteSeparately(conflict, draftReply)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] px-3 py-2 text-xs font-medium text-[var(--unclear-fg)] hover:opacity-90"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Quote separately (keep v{activeVersion.version})
                  </button>
                  <button
                    type="button"
                    onClick={() => onAcceptChange(conflict)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[#f7f2e8] hover:bg-[var(--accent-hover)]"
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
          <h3 className="text-base font-semibold mb-3">
            Separate quotes ({project.changeOrders.length})
          </h3>
          <div className="space-y-3">
            {project.changeOrders.map((co: ChangeOrderCard) => (
              <div
                key={co.id}
                className="rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)]/40 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {co.summary}
                  </span>
                  <span className="rounded border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-0.5 uppercase tracking-wide text-[10px]">
                    {co.status}
                  </span>
                </div>
                <p className="mt-1 text-[var(--text-muted)]">
                  New quote: &ldquo;{co.replyQuote}&rdquo;
                </p>
                <p className="mt-1">Original agreement: {co.priorQuote}</p>
                {co.draftReply && (
                  <div className="mt-2 whitespace-pre-wrap break-words">
                    <p>{co.draftReply}</p>
                    <button className="mt-2 underline" onClick={() => onCopyText(co.draftReply, "Saved reply")}>
                      Copy saved reply
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
