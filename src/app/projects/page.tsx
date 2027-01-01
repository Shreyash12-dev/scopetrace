"use client";

import { requestReview } from "@/lib/request-review";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  FolderOpen, Search, FilePlus2, Layers,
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

const subscribeUrl = (cb: () => void) => {
  window.addEventListener("popstate", cb);
  window.addEventListener("scopetrace:urlchange", cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener("scopetrace:urlchange", cb);
  };
};

export default function ProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const search = useSyncExternalStore(
    subscribeUrl,
    () => window.location.search,
    () => "",
  );
  const searchParams = new URLSearchParams(search);
  const query = searchParams.get("q") ?? "";
  const order: "recent" | "name" = searchParams.get("sort") === "name" ? "name" : "recent";
  const updateListParams = (nextQ: string, nextOrder: string) => {
    const params = new URLSearchParams(window.location.search);
    if (nextQ) params.set("q", nextQ);
    else params.delete("q");
    if (nextOrder === "name") params.set("sort", "name");
    else params.delete("sort");
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `/projects?${qs}` : "/projects");
    window.dispatchEvent(new Event("scopetrace:urlchange"));
  };
  const visibleProjects = projects.filter(p => p.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b) => order === "name" ? a.name.localeCompare(b.name) : b.updatedAt.localeCompare(a.updatedAt));
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [requestText, setRequestText] = useState("");
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [piiCategories, setPiiCategories] =
    useState<Record<PiiCategory, boolean>>(DEFAULT_PII_CATEGORIES);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offerLocalRetry, setOfferLocalRetry] = useState(false);
  const [geminiReady, setGeminiReady] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(() =>
        setError("Browser storage appears blocked, so projects cannot be saved here. Check site storage permissions or open /demo for a no-save walkthrough."),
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
    setOfferLocalRetry(false);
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
      const res = await requestReview({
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
        const retryAfter = res.headers.get("retry-after");
        const canFallback = !forceLocalOnly && [429, 502, 503, 504].includes(res.status);
        setOfferLocalRetry(canFallback);
        const baseMsg =
          (typeof data?.error === "string" ? data.error : data?.error?.message) ??
          "Review failed. Your request text was kept safe.";
        const waitHint =
          res.status === 429 && retryAfter
            ? ` Try Gemini again in ~${retryAfter}s, or retry with local rules now.`
            : canFallback
              ? " Your draft is safe — you can retry with local rules now."
              : "";
        throw new Error(baseMsg + waitHint);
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
      <div className="trace-projects">
        <div>
          <div className="scope-model" aria-hidden="true">
            <div><i/><i/><i><Layers size={46} strokeWidth={1.4}/></i></div>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--accent)]">
            Projects
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Turn a client message into a brief or continue a saved project. <Link href="/demo" className="inline-block underline underline-offset-4">Try the demo →</Link>
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] p-4 text-sm text-[var(--conflict-fg)]"
          >
            <span className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{error}</span>
            </span>
            <div className="flex items-center gap-3 shrink-0">
              {offerLocalRetry && requestText.trim() && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void runReview(true)}
                  className="rounded-md border border-[var(--conflict-bd)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
                >
                  Retry with local rules
                </button>
              )}
              <button
                type="button"
                onClick={() => { setError(null); setOfferLocalRetry(false); }}
                className="text-xs underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* New project form */}
        <section className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold"><FilePlus2 size={19}/> Start a new brief</h2>
            <button
              type="button"
              onClick={() => {
                if ((title.trim() || requestText.trim()) && !confirm("Replace your draft with the workshop example?")) return;
                setTitle(ROUND1_EXAMPLE.title);
                setRequestText(ROUND1_EXAMPLE.initialRequest);
              }}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
            >
              Fill workshop example
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4">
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
                    ? "Gemini review available"
                    : "Local review active"}
                </span>
              </div>
            </div>
          </div>

          <div>
            <span className="float-right text-xs text-[var(--text-muted)] tabular-nums">{requestText.length} characters</span>
            <label
              htmlFor="proj-request"
              className="block text-xs font-medium text-[var(--text-muted)] mb-1.5"
            >
              Client project request
            </label>
            <textarea
              id="proj-request"
              rows={7}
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
              Preview before sending · Ctrl / ⌘ + Enter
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
        <section className="library space-y-4">
          <h2 className="text-xl font-semibold">
            <Layers size={19}/> Saved projects <span className="count">{projects.length}</span>
          </h2>

          {projects.length > 0 && (
            <div className="library-tools">
              <label><Search size={16}/><input type="search" aria-label="Search saved projects" placeholder="Find a project" value={query} onChange={e=>updateListParams(e.target.value, order)}/></label>
              <select aria-label="Sort projects" value={order} onChange={e=>updateListParams(query, e.target.value)}>
                <option value="recent">Recent</option><option value="name">A–Z</option>
              </select>
            </div>
          )}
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
                Your first brief will appear here after review.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {!visibleProjects.length && <p role="status">No matches. <button className="underline" onClick={()=>updateListParams("", order)}>Clear search</button></p>}
              {visibleProjects.map((proj) => {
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

                    <div className="progress-track" aria-hidden="true"><div style={{width: readiness+"%", background: blocked ? "var(--rust)" : "var(--accent)"}}/></div>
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
