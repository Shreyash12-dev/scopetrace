"use client";

import { requestReview } from "@/lib/request-review";

import React, { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCopy,
  Loader2,
  Send,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import type {
  EditableBriefFields,
  ProjectRecord,
  ReviewResponse,
} from "@/lib/contracts";
import { ROUND1_EXAMPLE } from "@/lib/demo/scenarios";
import {
  commitVersionToDb,
  extractPriorDecisions,
  formatQuestionsForChat,
  getProject,
} from "@/lib/storage/db";
import { redactBatch, restorePii } from "@/lib/nlp/privacy";

const PENDING_REPLY_PREFIX = "scopetrace-pending-reply-";

export default function ProjectQuestionsPage({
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
      <ProjectQuestionsInner params={params} />
    </Suspense>
  );
}

function ProjectQuestionsInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [replyText, setReplyText] = useState("");
  const [selectedDecisionId, setSelectedDecisionId] = useState("");
  const [checking, setChecking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getProject(id)
      .then((found) => {
        setProject(found ?? null);
        if (found) {
          const latestFound = found.versions[found.versions.length - 1];
          const firstConfirmed = latestFound.review.findings.find(
            (f) => f.status === "confirmed" && Boolean(f.source?.quote),
          );
          if (firstConfirmed) setSelectedDecisionId(firstConfirmed.id);
        }
      })
      .catch(() => setError("Could not read this project from browser storage."))
      .finally(() => setLoading(false));
  }, [id]);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }

  async function updateQuestions(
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save question update.");
    }
  }

  async function submitClientReply() {
    if (!project || !replyText.trim()) return;
    setChecking(true);
    setError(null);
    const latest = project.versions[project.versions.length - 1];
    const reply = replyText.trim();

    try {
      const extracted = extractPriorDecisions(latest);
      const priorDecs = selectedDecisionId
        ? [
            ...extracted.filter((d) => d.id === selectedDecisionId),
            ...extracted.filter((d) => d.id !== selectedDecisionId),
          ]
        : extracted;
      const batch = redactBatch([
        ...latest.messages.map((m) => m.text),
        reply,
        ...priorDecs.flatMap((d) => [
          d.quote, d.value, d.triple?.actor ?? "", d.triple?.action ?? "",
          d.triple?.timing ?? "", d.triple?.condition ?? "",
        ]),
      ]);
      const msgCount = latest.messages.length;

      const res = await requestReview({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "followup",
          baseVersion: project.currentVersion,
          messages: [
            ...latest.messages.map((m, i) => ({ ...m, text: batch.redactedTexts[i] })),
            { id: `m${msgCount + 1}`, text: batch.redactedTexts[msgCount] },
          ],
          priorDecisions: priorDecs.map((d, i) => {
            const offset = msgCount + 1 + i * 6;
            const [quote, value, actor, action, timing, condition] = batch.redactedTexts.slice(offset, offset + 6);
            return {
              ...d, quote, value,
              triple: d.triple && { ...d.triple, actor: actor || null, action: action || null,
                timing: timing || null, condition: condition || null },
            };
          }),
          engineMode: project.localOnly ? "local_only" : "hybrid",
          modelVariant: "accurate",
          piiRedactedCount: batch.entries.length,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error ?? "Could not check reply. Your draft was left unchanged.");
      }

      const review = data as ReviewResponse;
      if (batch.entries.length > 0) {
        review.findings = review.findings.map((f) => ({
          ...f,
          value: f.value && restorePii(f.value, batch.entries),
          source: f.source && { ...f.source, quote: restorePii(f.source.quote, batch.entries) },
        }));
        review.conflicts = review.conflicts.map((c) => ({
          ...c,
          priorEvidence: restorePii(c.priorEvidence, batch.entries),
          replyEvidence: restorePii(c.replyEvidence, batch.entries),
        }));
      }
      try {
        sessionStorage.setItem(
          `${PENDING_REPLY_PREFIX}${project.id}`,
          JSON.stringify({
            baseVersion: project.currentVersion,
            replyText: reply,
            review,
          }),
        );
      } catch {
        // private/blocked sessionStorage: still navigate cleanly
      }
      router.push(`/projects/${project.id}/changes`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to review client reply.");
    } finally {
      setChecking(false);
    }
  }

  if (loading) {
    return (
      <AppShell active="questions" projectId={id}>
        <div className="skeleton h-64 w-full" />
      </AppShell>
    );
  }

  if (!project) {
    return (
      <AppShell active="questions">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-10 text-center space-y-3">
          <h1 className="text-2xl font-semibold">Project not found</h1>
          <Link href="/projects" className="text-sm text-[var(--accent)] underline">
            Back to Projects
          </Link>
        </div>
      </AppShell>
    );
  }

  const latest = project.versions[project.versions.length - 1];

  return (
    <AppShell
      active="questions"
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

        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
          <div>
            <h1 className="text-3xl font-semibold text-[var(--accent)]">
              Questions &amp; Client Replies
            </h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Copy the prioritised list into your client&apos;s usual chat, then paste their reply here to check against <span className="font-mono">v{project.currentVersion}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              navigator.clipboard
                ?.writeText(formatQuestionsForChat(latest.brief.questions))
                .then(
                  () => notify("Questions copied for chat."),
                  () => setError("Copy failed — select text manually."),
                )
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium hover:bg-[var(--surface-subtle)]"
          >
            <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
            Copy questions
          </button>
        </div>

        {/* Questions list */}
        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-3">
          <h2 className="text-lg font-semibold">
            Prioritised questions ({latest.brief.questions.length})
          </h2>

          {latest.brief.questions.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">
              No open questions right now.
            </p>
          ) : (
            <div className="space-y-2.5">
              {latest.brief.questions.map((q) => (
                <div
                  key={q.id}
                  className="flex items-start gap-3 rounded-md border border-[var(--border)] bg-[var(--surface)] p-3"
                >
                  <input
                    type="checkbox"
                    aria-label={`Mark answered: ${q.text}`}
                    checked={q.answered}
                    onChange={() =>
                      void updateQuestions(
                        (b) => ({
                          ...b,
                          questions: b.questions.map((item) =>
                            item.id === q.id
                              ? { ...item, answered: !item.answered }
                              : item,
                          ),
                        }),
                        `Marked question ${q.id} ${q.answered ? "open" : "answered"}`,
                      )
                    }
                    className="mt-2 h-4 w-4 shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-wide">
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          q.priority === "critical"
                            ? "bg-[var(--conflict-bg)] text-[var(--conflict-fg)]"
                            : q.priority === "high"
                              ? "bg-[var(--unclear-bg)] text-[var(--unclear-fg)]"
                              : "bg-[var(--missing-bg)] text-[var(--missing-fg)]"
                        }`}
                      >
                        {q.priority}
                      </span>
                      <span className="font-mono text-[var(--text-muted)]">
                        decision: {q.decisionId}
                      </span>
                    </div>
                    <input
                      type="text"
                      aria-label={`Edit question ${q.id}`}
                      key={`q-${project.currentVersion}-${q.id}`}
                      defaultValue={q.text}
                      onBlur={(e) => {
                        if (e.target.value !== q.text) {
                          void updateQuestions(
                            (b) => ({
                              ...b,
                              questions: b.questions.map((item) =>
                                item.id === q.id
                                  ? { ...item, text: e.target.value }
                                  : item,
                              ),
                            }),
                            `Edited question ${q.id}`,
                          );
                        }
                      }}
                      className={`w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-sm focus:border-[var(--accent)] focus:bg-[var(--surface-elevated)] ${
                        q.answered ? "line-through text-[var(--text-muted)]" : ""
                      }`}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Paste client reply */}
        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Paste client reply</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setReplyText(ROUND1_EXAMPLE.replies.join(" "))}
                className="rounded border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)] px-2.5 py-1 text-xs font-medium text-[var(--confirmed-fg)]"
              >
                Example: clarifying replies
              </button>
              <button
                type="button"
                onClick={() => setReplyText(ROUND1_EXAMPLE.changeRequest)}
                className="rounded border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] px-2.5 py-1 text-xs font-medium text-[var(--conflict-fg)]"
              >
                Example: scope change
              </button>
            </div>
          </div>

          {latest.review.findings.some(
            (f) => f.status === "confirmed" && Boolean(f.source?.quote),
          ) && (
            <div>
              <label
                htmlFor="q-target-decision"
                className="block text-xs font-medium text-[var(--text-muted)] mb-1.5"
              >
                Compare reply against approved decision
              </label>
              <select
                id="q-target-decision"
                value={selectedDecisionId}
                onChange={(e) => setSelectedDecisionId(e.target.value)}
                className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
              >
                {latest.review.findings
                  .filter((f) => f.status === "confirmed" && Boolean(f.source?.quote))
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.id} · {d.kind.replace("_", " ")} — {(d.value ?? d.source?.quote ?? "").slice(0, 80)}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <textarea
            rows={4}
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Paste what the client replied..."
            aria-label="Client reply message"
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm leading-relaxed"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href={`/projects/${project.id}/changes`}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
            >
              View changes &amp; version history
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <button
              type="button"
              disabled={!replyText.trim() || checking}
              onClick={() => void submitClientReply()}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[#f7f2e8] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {checking ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
              Check against v{project.currentVersion}
            </button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
