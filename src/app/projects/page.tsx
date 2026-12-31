"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  FolderOpen,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PrivacyPreviewModal } from "@/components/privacy/PrivacyPreviewModal";
import type { ProjectRecord, ReviewResponse } from "@/lib/contracts";
import { ROUND1_EXAMPLE } from "@/lib/demo/scenarios";
import {
  DEFAULT_PII_CATEGORIES,
  redactPii,
  restorePii,
  type PiiCategory,
} from "@/lib/nlp/privacy";
import {
  createProjectPure,
  deleteProject,
  listProjects,
  saveProject,
} from "@/lib/storage/db";

export default function ProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [requestText, setRequestText] = useState("");
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [piiCategories, setPiiCategories] =
    useState<Record<PiiCategory, boolean>>(DEFAULT_PII_CATEGORIES);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geminiReady, setGeminiReady] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(() =>
        setError("Browser storage appears blocked. You can still review a request in memory, or check site storage permissions."),
      )
      .finally(() => setLoading(false));

    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setGeminiReady(Boolean(d?.gemini?.configured)))
      .catch(() => {});

    return () => abortRef.current?.abort();
  }, []);

  const redaction = useMemo(
    () => redactPii(requestText, piiCategories),
    [requestText, piiCategories],
  );

  async function runReview(forceLocalOnly: boolean) {
    setPrivacyOpen(false);
    setError(null);
    const trimmed = requestText.trim();
    if (!trimmed) {
      setError("Paste a client project request before reviewing.");
      return;
    }

    setSubmitting(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const masked = forceLocalOnly
      ? { redactedText: trimmed, entries: [] }
      : redactPii(trimmed, piiCategories);

    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          mode: "initial",
          baseVersion: 0,
          messages: [{ id: "m1", text: masked.redactedText }],
          priorDecisions: [],
          engineMode: forceLocalOnly ? "local_only" : "hybrid",
          modelVariant: "accurate",
          piiRedactedCount: masked.entries.length,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.error ?? "Review failed. Your request text was kept safe.",
        );
      }

      const restored = data as ReviewResponse;
      if (masked.entries.length > 0) {
        restored.findings = restored.findings.map((f) => ({
          ...f,
          value: f.value ? restorePii(f.value, masked.entries) : null,
          source: f.source
            ? { ...f.source, quote: restorePii(f.source.quote, masked.entries) }
            : null,
        }));
      }

      const project = await createProjectPure(
        title.trim() || "Untitled Project",
        "Project brief",
        [{ id: "m1", text: trimmed }],
        restored,
      );
      project.localOnly = forceLocalOnly;
      await saveProject(project);
      setProjects((prev) => [project, ...prev]);
      router.push(`/projects/${project.id}/brief`);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Could not complete review.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!window.confirm(`Delete "${name}" from this browser?`)) return;
    try {
      await deleteProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
    } catch {
      setError("Could not delete project from local storage.");
    }
  }

  return (
    <AppShell active="projects">
      <div className="trace-projects space-y-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--accent)]">
            Projects
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Paste one client request to draft a quote-verified brief. Projects stay saved locally in your browser.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-lg border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] p-4 text-sm text-[var(--conflict-fg)]"
          >
            <span className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{error}</span>
            </span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-xs underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* New project form */}
        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">Start a new brief</h2>
            <button
              type="button"
              onClick={() => {
                setTitle(ROUND1_EXAMPLE.title);
                setRequestText(ROUND1_EXAMPLE.initialRequest);
              }}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
            >
              Fill workshop example
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="proj-title"
                className="block text-xs font-medium text-[var(--text-muted)] mb-1.5"
              >
                Project name
              </label>
              <input
                id="proj-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Workshop website"
                className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-end">
              <div className="flex w-full items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--text-muted)]">
                <ShieldCheck className="h-4 w-4 text-[var(--confirmed-fg)] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {geminiReady
                    ? "Preview & mask data before sending to Gemini"
                    : "Local rule review active (add GEMINI_API_KEY in .env.local for AI)"}
                </span>
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="proj-request"
              className="block text-xs font-medium text-[var(--text-muted)] mb-1.5"
            >
              Client project request
            </label>
            <textarea
              id="proj-request"
              rows={5}
              value={requestText}
              onChange={(e) => setRequestText(e.target.value)}
              placeholder="Paste the client's chat message or email here..."
              className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2.5 text-sm leading-relaxed"
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && requestText.trim()) {
                  e.preventDefault();
                  setPrivacyOpen(true);
                }
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-[var(--text-muted)]">
              You will preview what leaves this device before anything is sent.
            </span>
            <button
              type="button"
              disabled={!requestText.trim() || submitting}
              onClick={() => setPrivacyOpen(true)}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[#f7f2e8] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              )}
              Review request
            </button>
          </div>
        </section>

        {/* Saved projects list */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold">
            Saved projects ({projects.length})
          </h2>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="skeleton h-28" />
              <div className="skeleton h-28" />
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-elevated)] p-10 text-center">
              <FolderOpen
                className="mx-auto h-8 w-8 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium">No saved projects yet</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Paste a client request above (or try the workshop example) to create your first brief.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {projects.map((proj) => {
                const latest = proj.versions[proj.versions.length - 1];
                const readiness = latest?.review.readiness?.score ?? 0;
                const blocked =
                  latest?.review.readiness?.blockedByCriticalConflict ?? false;
                return (
                  <article
                    key={proj.id}
                    className="flex flex-col justify-between rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-lg font-semibold truncate">
                          {proj.name}
                        </h3>
                        <button
                          type="button"
                          onClick={() => handleDelete(proj.id, proj.name)}
                          aria-label={`Delete ${proj.name}`}
                          className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--conflict-bg)] hover:text-[var(--conflict-fg)]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--text-muted)]">
                        {latest?.messages[0]?.text}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                        <span className="rounded border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-0.5 font-mono">
                          v{proj.currentVersion}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 font-medium ${
                            blocked
                              ? "border-[var(--conflict-bd)] bg-[var(--conflict-bg)] text-[var(--conflict-fg)]"
                              : "border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)] text-[var(--confirmed-fg)]"
                          }`}
                        >
                          {blocked ? "Conflict blocks approval" : `${readiness}% example score`}
                        </span>
                      </div>
                      <Link
                        href={`/projects/${proj.id}/brief`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                      >
                        Open brief
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <PrivacyPreviewModal
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        onConfirmSend={() => void runReview(false)}
        onRunLocalOnly={() => void runReview(true)}
        originalText={requestText}
        redaction={redaction}
        categories={piiCategories}
        onToggleCategory={(cat) =>
          setPiiCategories((prev) => ({ ...prev, [cat]: !prev[cat] }))
        }
        engineLabel={geminiReady ? "Gemini API + Quote Verification" : "Local Rule Engine"}
      />
    </AppShell>
  );
}
