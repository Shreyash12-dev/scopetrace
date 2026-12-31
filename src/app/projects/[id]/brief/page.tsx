"use client";

import React, { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardCopy,
  FileText,
  Printer,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { SourceHighlightPane } from "@/components/review/SourceHighlightPane";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import type { EditableBriefFields, ProjectRecord } from "@/lib/contracts";
import {
  commitVersionToDb,
  formatBriefAsMarkdown,
  getProject,
} from "@/lib/storage/db";

export default function ProjectBriefPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--surface)] p-6">
          <div className="skeleton h-12 w-72 mx-auto" />
        </div>
      }
    >
      <ProjectBriefInner params={params} />
    </Suspense>
  );
}

function ProjectBriefInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "confirmed" | "unclear" | "missing">("all");
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getProject(id)
      .then((found) => setProject(found ?? null))
      .catch(() => setError("Could not read this project from browser storage."))
      .finally(() => setLoading(false));
  }, [id]);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }

  async function saveBriefEdit(
    mutator: (b: EditableBriefFields) => EditableBriefFields,
    note: string,
  ) {
    if (!project) return;
    const latest = project.versions[project.versions.length - 1];
    try {
      const updated = await commitVersionToDb(project.id, {
        baseVersion: project.currentVersion,
        messages: latest.messages,
        review: latest.review,
        brief: mutator(latest.brief),
        note,
        approved: true,
        eventType: "manual_edit",
      });
      setProject(updated);
      notify(`Saved edit as v${updated.currentVersion}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save edit.");
    }
  }

  function copyBrief() {
    if (!project) return;
    const latest = project.versions[project.versions.length - 1];
    const md = formatBriefAsMarkdown(project, latest);
    navigator.clipboard?.writeText(md).then(
      () => notify("Brief copied to clipboard."),
      () => setError("Copy failed — select text manually."),
    );
  }

  if (loading) {
    return (
      <AppShell active="brief" projectId={id}>
        <div className="space-y-4">
          <div className="skeleton h-12 w-72" />
          <div className="skeleton h-80 w-full" />
        </div>
      </AppShell>
    );
  }

  if (!project) {
    return (
      <AppShell active="brief">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-10 text-center space-y-3">
          <h1 className="text-2xl font-semibold">Project not found</h1>
          <p className="text-sm text-[var(--text-muted)]">
            It may have been deleted from this browser.
          </p>
          <Link
            href="/projects"
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[#f7f2e8]"
          >
            Back to Projects
          </Link>
        </div>
      </AppShell>
    );
  }

  const latest = project.versions[project.versions.length - 1];
  const findings =
    filter === "all"
      ? latest.review.findings
      : latest.review.findings.filter((f) => f.status === filter);
  const readiness = latest.review.readiness;

  return (
    <AppShell
      active="brief"
      projectId={project.id}
      projectName={project.name}
      version={project.currentVersion}
    >
      <div className="space-y-6">
        {toast && (
          <div
            role="status"
            className="fixed bottom-6 right-6 z-40 rounded-md border border-[var(--confirmed-bd)] bg-[var(--surface-elevated)] px-4 py-2 text-xs font-medium shadow-md"
          >
            {toast}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] p-4 text-sm text-[var(--conflict-fg)]"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Heading + Readiness Score (weights labeled as examples) */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold text-[var(--accent)] truncate">
              {latest.brief.title}
            </h1>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Version <span className="font-mono">v{project.currentVersion}</span> ·{" "}
              Quote verification rejected{" "}
              <strong className="tabular-nums">
                {latest.review.meta?.rejectedQuoteCount ?? 0}
              </strong>{" "}
              unmatched quote(s) · Negation guards:{" "}
              <strong className="tabular-nums">
                {latest.review.meta?.negatedQuoteGuardCount ?? 0}
              </strong>
            </p>
          </div>

          <div className="no-print flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copyBrief}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-subtle)]"
            >
              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy brief
            </button>
            <button type="button" className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium"
              onClick={() => {
                const file = new Blob([formatBriefAsMarkdown(project, latest)], { type: "text/markdown;charset=utf-8" });
                const link = document.createElement("a");
                link.href = URL.createObjectURL(file);
                link.download = (project.name.replace(/[^a-z0-9_-]+/gi, "-").slice(0, 80) || "brief") + "-v" + latest.version + ".md";
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 10000);
              }}>Download brief (.md)</button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs hover:bg-[var(--surface-subtle)]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print
            </button>
            <Link
              href={`/projects/${project.id}/questions`}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[#f7f2e8] hover:bg-[var(--accent-hover)]"
            >
              Questions ({latest.brief.questions.length})
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {readiness && (
          <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="text-sm font-medium">
                Brief readiness:{" "}
                <strong className="tabular-nums text-[var(--accent)]">
                  {readiness.score}%
                </strong>{" "}
                <span className="text-xs font-normal text-[var(--text-muted)]">
                  (weights are examples only)
                </span>
              </div>
              {readiness.blockedByCriticalConflict && (
                <span className="rounded border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--conflict-fg)]">
                  Approval blocked: unresolved critical conflict
                </span>
              )}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
              <div
                className={`h-full transition-all ${
                  readiness.blockedByCriticalConflict
                    ? "bg-[var(--conflict-fg)]"
                    : readiness.score >= 80
                      ? "bg-[var(--confirmed-fg)]"
                      : "bg-[var(--rust)]"
                }`}
                style={{ width: `${readiness.score}%` }}
              />
            </div>
          </section>
        )}

        {latest.review.meta?.warnings && latest.review.meta.warnings.length > 0 && (
          <div className="rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] p-3 text-xs text-[var(--unclear-fg)] space-y-1">
            {latest.review.meta.warnings.map((w, i) => (
              <div key={i}>• {w}</div>
            ))}
          </div>
        )}

        {/* Side-by-side: Original + Labels | Editable Brief + Checklist */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-6 min-w-0">
            <ErrorBoundary label="Original message">
              <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5">
                <h2 className="text-lg font-semibold mb-3">
                  Original client message
                </h2>
                <SourceHighlightPane
                  messages={latest.messages}
                  findings={latest.review.findings}
                  activeFindingId={activeFindingId}
                  onSelectFinding={setActiveFindingId}
                />
              </section>
            </ErrorBoundary>

            <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">
                  Source-checked findings ({findings.length})
                </h2>
                <div className="flex flex-wrap gap-1">
                  {(["all", "confirmed", "unclear", "missing"] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setFilter(st)}
                      className={`rounded border px-2 py-1 text-[11px] font-medium capitalize ${
                        filter === st
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                {findings.map((f) => {
                  const isActive = f.id === activeFindingId;
                  const badge =
                    f.kind === "exclusion"
                      ? "bg-[var(--exclusion-bg)] text-[var(--exclusion-fg)] border-[var(--exclusion-bd)]"
                      : f.status === "confirmed"
                        ? "bg-[var(--confirmed-bg)] text-[var(--confirmed-fg)] border-[var(--confirmed-bd)]"
                        : f.status === "unclear"
                          ? "bg-[var(--unclear-bg)] text-[var(--unclear-fg)] border-[var(--unclear-bd)]"
                          : "bg-[var(--missing-bg)] text-[var(--missing-fg)] border-[var(--missing-bd)]";
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setActiveFindingId(f.id)}
                      className={`w-full text-left rounded-md border p-3 transition-colors ${
                        isActive
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]/60"
                          : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${badge}`}>
                          {f.kind === "exclusion" ? "Confirmed · Exclusion" : f.status}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          {f.id} · {f.kind.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-sm font-medium break-words">
                        {f.value ??
                          (f.status === "missing"
                            ? "To be confirmed — not stated in request"
                            : "Unclear — needs client clarification")}
                      </p>
                      {f.source?.quote ? (
                        <p className="mt-1 font-mono text-xs text-[var(--text-muted)] break-words">
                          Source: &ldquo;{f.source.quote}&rdquo;
                        </p>
                      ) : (
                        <p className="mt-1 text-xs italic text-[var(--text-muted)]">
                          No quote (missing from message)
                        </p>
                      )}
                      {f.vaguenessTerms && f.vaguenessTerms.length > 0 && (
                        <p className="mt-1 text-xs text-[var(--rust)]">
                          Vague wording: {f.vaguenessTerms.join(", ")}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          <div className="space-y-6 min-w-0">
            <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-5">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <h2 className="text-lg font-semibold">Editable brief &amp; checklist</h2>
              </div>

              <div>
                <label
                  htmlFor="brief-summary"
                  className="block text-xs font-medium text-[var(--text-muted)] mb-1"
                >
                  Brief summary (confirmed details only)
                </label>
                <textarea
                  id="brief-summary"
                  rows={3}
                  key={`sum-${project.currentVersion}`}
                  defaultValue={latest.brief.summary}
                  onBlur={(e) => {
                    if (e.target.value !== latest.brief.summary) {
                      void saveBriefEdit(
                        (b) => ({ ...b, summary: e.target.value }),
                        "Edited brief summary",
                      );
                    }
                  }}
                  className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm leading-relaxed"
                />
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--confirmed-fg)] mb-2">
                  Deliverables checklist (Confirmed only)
                </div>
                {latest.brief.deliverables.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] italic">
                    To be confirmed — no explicit deliverables confirmed yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {latest.brief.deliverables.map((d) => (
                      <div key={d.id} className="flex items-start gap-2">
                        <span className="mt-2 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[var(--confirmed-fg)] bg-[var(--confirmed-bg)] text-[var(--confirmed-fg)]">
                          <Check className="h-3 w-3" aria-hidden="true" />
                        </span>
                        <input
                          type="text"
                          aria-label={`Edit deliverable ${d.id}`}
                          key={`del-${project.currentVersion}-${d.id}`}
                          defaultValue={d.text}
                          onBlur={(e) => {
                            if (e.target.value !== d.text) {
                              void saveBriefEdit(
                                (b) => ({
                                  ...b,
                                  deliverables: b.deliverables.map((item) =>
                                    item.id === d.id
                                      ? { ...item, text: e.target.value }
                                      : item,
                                  ),
                                }),
                                `Edited deliverable ${d.id}`,
                              );
                            }
                          }}
                          className="flex-1 min-w-0 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-sm"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {latest.brief.exclusions.length > 0 && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-[var(--exclusion-fg)] mb-2">
                    Confirmed exclusions (not in scope)
                  </div>
                  <ul className="space-y-1.5">
                    {latest.brief.exclusions.map((ex) => (
                      <li
                        key={ex.id}
                        className="rounded-md border border-[var(--exclusion-bd)] bg-[var(--exclusion-bg)] px-3 py-2 text-xs text-[var(--exclusion-fg)]"
                      >
                        {ex.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--unclear-fg)] mb-2">
                  Unresolved fields (To be confirmed)
                </div>
                {latest.brief.openFields.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No open fields remaining.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {latest.brief.openFields.map((of) => (
                      <div
                        key={of.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
                      >
                        <span className="font-medium">{of.label}</span>
                        <span className="text-[var(--rust)] break-words">
                          {of.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
