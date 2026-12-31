"use client";

import React from "react";
import {
  GitCommitHorizontal,
  History,
  Lock,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import type { ProjectRecord } from "@/lib/contracts";

interface VersionTimelinePanelProps {
  project: ProjectRecord;
  onRestoreVersion: (versionNumber: number) => void;
  onSimulateStaleReply: () => void;
}

export function VersionTimelinePanel({
  project,
  onRestoreVersion,
  onSimulateStaleReply,
}: VersionTimelinePanelProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <History className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            Immutable Version Ledger
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Every approved save creates a new SHA-256-hashed local snapshot. Replies referencing an older <code className="font-mono">baseVersion</code> are blocked automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={onSimulateStaleReply}
          className="inline-flex items-center gap-2 rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] px-3 py-2 text-xs font-medium text-[var(--unclear-fg)] hover:opacity-90"
        >
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          Judge Test: Simulate Stale Reply
        </button>
      </div>

      <div className="space-y-3">
        {[...project.versions].reverse().map((v) => {
          const isCurrent = v.version === project.currentVersion;
          return (
            <div
              key={v.version}
              className={`rounded-lg border p-4 ${
                isCurrent
                  ? "border-[var(--accent)] bg-[var(--surface-elevated)]"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <GitCommitHorizontal className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                  <span className="font-mono text-sm font-semibold">v{v.version}</span>
                  {isCurrent && (
                    <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                      Current Approved
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    {v.contentHash}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {new Date(v.createdAt).toLocaleString()}
                  </span>
                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => onRestoreVersion(v.version)}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--surface-subtle)]"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Restore as v{project.currentVersion + 1}
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-2 text-sm text-[var(--text-primary)]">{v.note}</p>
              <div className="mt-2 flex flex-wrap gap-4 text-xs text-[var(--text-muted)] tabular-nums">
                <span>Deliverables: {v.brief.deliverables.length}</span>
                <span>Exclusions: {v.brief.exclusions.length}</span>
                <span>Open TBC: {v.brief.openFields.length}</span>
                <span>Questions: {v.brief.questions.length}</span>
                <span>Readiness: {v.review.readiness?.score ?? 0}%</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5">
        <h3 className="text-sm font-semibold mb-3">Decision Audit Log</h3>
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {project.auditLog.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border)] pb-2 text-xs last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <span className="font-mono text-[11px] uppercase text-[var(--accent)] mr-2">
                  {ev.type.replaceAll("_", " ")}
                </span>
                <span className="text-[var(--text-primary)]">{ev.summary}</span>
                {ev.detail && (
                  <p className="text-[var(--text-muted)] mt-0.5">{ev.detail}</p>
                )}
              </div>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                v{ev.version} · {new Date(ev.timestamp).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
