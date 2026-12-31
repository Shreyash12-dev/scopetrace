"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileText,
  FlaskConical,
  FolderOpen,
  History,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Plus,
  Printer,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  ConflictFinding,
  EditableBriefFields,
  Finding,
  ProjectRecord,
  ReviewResponse,
} from "@/lib/contracts";
import { DEMO_SCENARIOS, type DemoScenario } from "@/lib/demo/scenarios";
import { RED_TEAM_ATTACKS } from "@/lib/demo/red-team";
import { detectDivergentInterpretations } from "@/lib/nlp/clarify-gpt";
import { diagnoseOrchidAmbiguity } from "@/lib/nlp/orchid";
import { parseClientThread } from "@/lib/nlp/thread-parser";
import {
  DEFAULT_PII_CATEGORIES,
  redactBatch,
  redactPii,
  restorePii,
  type PiiCategory,
  type RedactionEntry,
} from "@/lib/nlp/privacy";
import {
  clearAllLocalData,
  commitNewVersionPure,
  createProjectPure,
  deleteProject,
  extractPriorDecisions,
  formatBriefAsMarkdown,
  formatChecklistAsCsv,
  formatQuestionsForChat,
  listProjects,
  recordChangeOrderPure,
  saveProject,
  StaleVersionError,
} from "@/lib/storage/db";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { PrivacyPreviewModal } from "@/components/privacy/PrivacyPreviewModal";
import { SourceHighlightPane } from "@/components/review/SourceHighlightPane";
import { DivergentPathsCard } from "@/components/review/DivergentPathsCard";
import { ScopeGuardPanel } from "@/components/changes/ScopeGuardPanel";
import { VersionTimelinePanel } from "@/components/history/VersionTimelinePanel";

type ActiveTab = "review" | "changes" | "history" | "privacy";

export function ScopeTraceApp() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const tabParam = searchParams.get("tab") as ActiveTab | null;
  const activeTab: ActiveTab =
    tabParam && ["review", "changes", "history", "privacy"].includes(tabParam)
      ? tabParam
      : "review";

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);

  const [draftTitle, setDraftTitle] = useState("Workshop Website");
  const [draftRequest, setDraftRequest] = useState(DEMO_SCENARIOS[0].initialRequest);
  const [selectedScenario, setSelectedScenario] = useState<DemoScenario | null>(DEMO_SCENARIOS[0]);

  const [engineMode, setEngineMode] = useState<"hybrid" | "local_only">("hybrid");
  const [piiCategories, setPiiCategories] = useState<Record<PiiCategory, boolean>>(DEFAULT_PII_CATEGORIES);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<"initial" | "followup">("initial");

  const [analyzing, setAnalyzing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "confirmed" | "unclear" | "missing" | "exclusion">("all");
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null);

  const [followUpText, setFollowUpText] = useState("");
  const [pendingFollowUpReview, setPendingFollowUpReview] = useState<ReviewResponse | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [health, setHealth] = useState<{ gemini: boolean; model: string; sidecar: boolean } | null>(null);
  const [showAllQuestions, setShowAllQuestions] = useState(false);
  const [isRecording, setIsRecording] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );
  const currentVersion = activeProject
    ? activeProject.versions[activeProject.versions.length - 1]
    : null;

  const setTab = useCallback(
    (tab: ActiveTab) => {
      const next = new URLSearchParams(searchParams.toString());
      next.set("tab", tab);
      router.replace(`/?${next.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  useEffect(() => {
    listProjects()
      .then((saved) => {
        setProjects(saved);
        if (saved.length > 0) setActiveProjectId(saved[0].id);
      })
      .catch(() => {})
      .finally(() => setLoadingProjects(false));

    fetch("/api/health")
      .then((r) => r.json())
      .then((d) =>
        setHealth({
          gemini: Boolean(d?.gemini?.configured),
          model: d?.gemini?.model ?? "gemini-3.8-flash",
          sidecar: Boolean(d?.mlSidecar?.online),
        }),
      )
      .catch(() => {});

    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const previewSourceText = pendingAction === "initial" ? draftRequest : followUpText;
  const redaction = useMemo(
    () => redactPii(previewSourceText, piiCategories),
    [previewSourceText, piiCategories],
  );

  async function executeReview(
    action: "initial" | "followup",
    forceLocalOnly: boolean,
  ) {
    setPrivacyModalOpen(false);
    setError(null);
    setAnalyzing(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const rawText = action === "initial" ? draftRequest.trim() : followUpText.trim();
    if (!rawText) {
      setAnalyzing(false);
      return;
    }

    const useLocal = forceLocalOnly || engineMode === "local_only";
    const parsedInitial = action === "initial" ? parseClientThread(rawText) : [];
    const priorMsgs = action === "followup" ? (currentVersion?.messages ?? []) : [];
    const priorDecs =
      action === "followup" && currentVersion
        ? extractPriorDecisions(currentVersion)
        : [];

    const allTexts =
      action === "initial"
        ? parsedInitial.map((m) => m.text)
        : [
            ...priorMsgs.map((m) => m.text),
            rawText,
            ...priorDecs.map((d) => d.quote),
          ];
    const batch = useLocal
      ? { redactedTexts: allTexts, entries: [] as RedactionEntry[] }
      : redactBatch(allTexts, piiCategories);

    const masked = { entries: batch.entries };

    try {
      const messages =
        action === "initial"
          ? parsedInitial.map((m, i) => ({
              ...m,
              text: batch.redactedTexts[i],
            }))
          : [
              ...priorMsgs.map((m, i) => ({
                ...m,
                text: batch.redactedTexts[i],
              })),
              {
                id: `m${priorMsgs.length + 1}`,
                text: batch.redactedTexts[priorMsgs.length],
              },
            ];

      const priorDecisions = priorDecs.map((d, i) => ({
        ...d,
        quote: batch.redactedTexts[priorMsgs.length + 1 + i],
      }));

      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          mode: action,
          baseVersion: action === "initial" ? 0 : currentVersion?.version ?? 0,
          messages,
          priorDecisions,
          engineMode: useLocal ? "local_only" : "hybrid",
          modelVariant: "accurate",
          piiRedactedCount: masked.entries.length,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error ?? "Review failed. Your draft was preserved.");
      }

      // Restore redacted PII tokens strictly in the browser
      const restored = data as ReviewResponse;
      if (masked.entries.length > 0) {
        restored.findings = restored.findings.map((f) => ({
          ...f,
          value: f.value ? restorePii(f.value, masked.entries) : null,
          source: f.source
            ? { ...f.source, quote: restorePii(f.source.quote, masked.entries) }
            : null,
        }));
        restored.conflicts = restored.conflicts.map((c) => ({
          ...c,
          priorEvidence: restorePii(c.priorEvidence, masked.entries),
          replyEvidence: restorePii(c.replyEvidence, masked.entries),
        }));
      }

      if (action === "initial") {
        const project = await createProjectPure(
          draftTitle.trim() || "Untitled Brief",
          selectedScenario?.domain ?? "Software project",
          parsedInitial,
          restored,
        );
        await saveProject(project);
        setProjects((prev) => [project, ...prev]);
        setActiveProjectId(project.id);
        setPendingFollowUpReview(null);
        setTab("review");
        showToast(
          `Saved "${project.name}" as v1 (${restored.meta?.engine === "hybrid" ? "Hybrid AI" : "Local NLP"})`,
        );
      } else {
        setPendingFollowUpReview(restored);
        const foundConflicts = restored.conflicts.filter((c) => c.conflict).length;
        showToast(
          foundConflicts > 0
            ? `Flagged ${foundConflicts} possible scope conflict(s) — v${currentVersion?.version} untouched`
            : `No scope conflicts detected against v${currentVersion?.version}`,
        );
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Failed to review request.");
    } finally {
      setAnalyzing(false);
    }
  }

  function triggerAnalyze(action: "initial" | "followup") {
    const raw = action === "initial" ? draftRequest.trim() : followUpText.trim();
    if (!raw) return;
    setPendingAction(action);
    if (engineMode === "local_only") {
      void executeReview(action, true);
    } else {
      setPrivacyModalOpen(true);
    }
  }

  async function updateBriefFields(mutator: (b: EditableBriefFields) => EditableBriefFields, note = "Manual edit") {
    if (!activeProject || !currentVersion) return;
    const nextBrief = mutator(currentVersion.brief);
    try {
      const updated = await commitNewVersionPure(activeProject, {
        baseVersion: activeProject.currentVersion,
        messages: currentVersion.messages,
        review: currentVersion.review,
        brief: nextBrief,
        note,
        approved: true,
        eventType: "manual_edit",
      });
      await saveProject(updated);
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save edit.");
    }
  }

  async function handleAcceptFollowUp(conflict: ConflictFinding | null) {
    if (!activeProject || !currentVersion || !pendingFollowUpReview) return;
    const nextMessages = [
      ...currentVersion.messages,
      { id: `m${currentVersion.messages.length + 1}`, text: followUpText.trim() },
    ];
    try {
      const updated = await commitNewVersionPure(activeProject, {
        baseVersion: activeProject.currentVersion,
        messages: nextMessages,
        review: pendingFollowUpReview,
        brief: {
          ...currentVersion.brief,
          summary: conflict
            ? `${currentVersion.brief.summary} (Updated: ${conflict.explanation})`
            : currentVersion.brief.summary,
        },
        note: conflict
          ? `Accepted scope change on ${conflict.decisionId}`
          : "Logged compatible follow-up reply",
        approved: true,
        eventType: "change_accepted",
        eventDetail: followUpText.trim(),
      });
      await saveProject(updated);
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setPendingFollowUpReview(null);
      setFollowUpText("");
      showToast(`Committed v${updated.currentVersion} safely.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to accept change.");
    }
  }

  async function handleDeclineFollowUp() {
    if (!activeProject) return;
    const now = new Date().toISOString();
    const updated: ProjectRecord = {
      ...activeProject,
      updatedAt: now,
      auditLog: [
        {
          id: `ev-${Date.now()}`,
          timestamp: now,
          type: "change_declined",
          version: activeProject.currentVersion,
          summary: `Declined proposed change; kept v${activeProject.currentVersion} intact.`,
          detail: followUpText.trim() || undefined,
        },
        ...activeProject.auditLog,
      ],
    };
    await saveProject(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setPendingFollowUpReview(null);
    showToast(`Declined change — v${activeProject.currentVersion} preserved unchanged.`);
  }

  async function handleQuoteSeparately(conflict: ConflictFinding, draftReply: string) {
    if (!activeProject) return;
    const updated = await recordChangeOrderPure(activeProject, {
      decisionId: conflict.decisionId,
      summary: conflict.explanation,
      priorQuote: conflict.priorEvidence,
      replyQuote: conflict.replyEvidence,
      possibleImpacts: conflict.possibleImpacts,
      status: "proposed",
      draftReply,
    });
    await saveProject(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setPendingFollowUpReview(null);
    showToast(`Queued separate quote — v${activeProject.currentVersion} unchanged.`);
  }

  async function handleSimulateStaleReply() {
    if (!activeProject || !currentVersion) return;
    const staleBase = Math.max(0, activeProject.currentVersion - 1);
    try {
      await commitNewVersionPure(activeProject, {
        baseVersion: staleBase === activeProject.currentVersion ? -1 : staleBase,
        messages: currentVersion.messages,
        review: currentVersion.review,
        brief: currentVersion.brief,
        note: "Simulated stale reply attempt",
        approved: false,
        eventType: "stale_reply_blocked",
      });
    } catch (err) {
      if (err instanceof StaleVersionError) {
        const now = new Date().toISOString();
        const updated: ProjectRecord = {
          ...activeProject,
          auditLog: [
            {
              id: `ev-${Date.now()}`,
              timestamp: now,
              type: "stale_reply_blocked",
              version: activeProject.currentVersion,
              summary: "Optimistic lock blocked a stale reply overwrite.",
              detail: err.message,
            },
            ...activeProject.auditLog,
          ],
        };
        await saveProject(updated);
        setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        setError(err.message);
        showToast("Stale reply blocked! Approved brief preserved.");
      }
    }
  }

  async function handleRestoreVersion(versionNumber: number) {
    if (!activeProject) return;
    const target = activeProject.versions.find((v) => v.version === versionNumber);
    if (!target) return;
    const updated = await commitNewVersionPure(activeProject, {
      baseVersion: activeProject.currentVersion,
      messages: target.messages,
      review: target.review,
      brief: target.brief,
      note: `Restored snapshot from v${versionNumber}`,
      approved: true,
      eventType: "version_restored",
    });
    await saveProject(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    showToast(`Restored v${versionNumber} as v${updated.currentVersion}.`);
  }

  async function handleDeleteProject(id: string) {
    await deleteProject(id);
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (activeProjectId === id) setActiveProjectId(next[0]?.id ?? null);
      return next;
    });
    showToast("Project deleted from local device.");
  }

  async function handleWipeAll() {
    if (!window.confirm("Delete all locally saved ScopeTrace projects and benchmark logs?")) return;
    await clearAllLocalData();
    setProjects([]);
    setActiveProjectId(null);
    setPendingFollowUpReview(null);
    showToast("All local data permanently deleted.");
  }

  function copyToClipboard(text: string, label: string) {
    navigator.clipboard?.writeText(text).then(
      () => showToast(`${label} copied to clipboard.`),
      () => setError(`Could not copy ${label}. Please select and copy manually.`),
    );
  }

  function downloadFile(content: string, filename: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function toggleVoiceDictation() {
    if (isRecording && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsRecording(false);
      return;
    }
    type SpeechRecognitionLike = {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setError("Voice dictation is not supported in this browser. Try Chrome/Edge or paste text.");
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const last = ev.results[ev.results.length - 1]?.[0]?.transcript ?? "";
      if (last) setDraftRequest((prev) => (prev ? `${prev} ${last}` : last));
    };
    rec.onerror = () => setIsRecording(false);
    rec.onend = () => setIsRecording(false);
    recognitionRef.current = rec;
    rec.start();
    setIsRecording(true);
    showToast("Listening locally — speak the client request.");
  }

  function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 100_000) {
      setError("File exceeds 100 KB limit for text/email imports.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? "");
      setDraftRequest(content);
      setDraftTitle(file.name.replace(/\.(txt|md|eml|log)$/i, ""));
      showToast(`Loaded "${file.name}" (${parseClientThread(content).length} message turn(s) detected).`);
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  const filteredFindings: Finding[] = useMemo(() => {
    if (!currentVersion) return [];
    const list = currentVersion.review.findings;
    if (statusFilter === "all") return list;
    if (statusFilter === "exclusion") return list.filter((f) => f.kind === "exclusion");
    return list.filter((f) => f.status === statusFilter);
  }, [currentVersion, statusFilter]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface)] text-[var(--text-primary)]">
      {/* Header */}
      <header className="no-print sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface-elevated)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-white font-mono text-xs font-bold">
              ST
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight truncate">ScopeTrace</h1>
                <span className="hidden sm:inline rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  Is that in the quote?
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Quote-verified brief review &amp; scope-conflict guard
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setEngineMode("hybrid")}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  engineMode === "hybrid"
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Hybrid AI
              </button>
              <button
                type="button"
                onClick={() => setEngineMode("local_only")}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  engineMode === "local_only"
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Local Only
              </button>
            </div>

            {health && (
              <span
                title={health.gemini ? `Gemini ready (${health.model})` : "Local NLP fallback active"}
                className="hidden md:inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] text-[var(--text-muted)]"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    health.gemini ? "bg-emerald-600" : "bg-amber-500"
                  }`}
                />
                {health.gemini ? "Gemini Live" : "Local Fallback"}
                {health.sidecar ? " + NLI" : ""}
              </span>
            )}

            <Link
              href="/eval"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-subtle)]"
            >
              <FlaskConical className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              Eval Lab
            </Link>
          </div>
        </div>
      </header>

      {/* Main layout */}
      <div className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 px-4 sm:px-6 py-6">
        {/* Sidebar: Projects + Quick Scenarios */}
        <aside className="no-print space-y-6 min-w-0">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Saved Projects ({projects.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveProjectId(null);
                  setPendingFollowUpReview(null);
                  setTab("review");
                }}
                aria-label="Start new brief"
                className="rounded p-1 hover:bg-[var(--surface-subtle)]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {loadingProjects ? (
              <div className="space-y-2">
                <div className="skeleton h-10 w-full" />
                <div className="skeleton h-10 w-full" />
              </div>
            ) : projects.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No saved briefs yet. Paste a client request and run review to save v1 locally.
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-56 overflow-y-auto">
                {projects.map((p) => {
                  const selected = p.id === activeProjectId;
                  return (
                    <li key={p.id} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProjectId(p.id);
                          setPendingFollowUpReview(null);
                          setError(null);
                        }}
                        className={`flex-1 min-w-0 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                          selected
                            ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium border border-[var(--accent)]/30"
                            : "hover:bg-[var(--surface-subtle)] border border-transparent"
                        }`}
                      >
                        <div className="truncate">{p.name}</div>
                        <div className="flex items-center gap-2 text-[10px] text-[var(--text-muted)] tabular-nums mt-0.5">
                          <span>v{p.currentVersion}</span>
                          <span>·</span>
                          <span>{p.versions[p.versions.length - 1]?.review.readiness?.score ?? 0}% ready</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${p.name}`}
                        onClick={() => handleDeleteProject(p.id)}
                        className="rounded p-1.5 text-[var(--text-muted)] opacity-70 hover:opacity-100 hover:text-[var(--conflict-fg)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--conflict-fg)] mb-2">
              Try to Break ScopeTrace
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mb-3">
              One-click judge red-team tests proving prompt-injection, negation, PII &amp; thread defenses.
            </p>
            <div className="space-y-1.5">
              {RED_TEAM_ATTACKS.map((rt) => (
                <button
                  key={rt.id}
                  type="button"
                  onClick={() => {
                    setDraftTitle(rt.title);
                    setDraftRequest(rt.initialRequest);
                    setFollowUpText(rt.followUpReply ?? "");
                    setActiveProjectId(null);
                    setPendingFollowUpReview(null);
                    setTab("review");
                    showToast(`Loaded Red-Team test: ${rt.label}`);
                  }}
                  className="w-full rounded-md border border-[var(--conflict-bd)]/70 bg-[var(--conflict-bg)]/30 px-2.5 py-2 text-left text-xs hover:bg-[var(--conflict-bg)]/60 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">{rt.label}</span>
                    <span className="rounded bg-[var(--surface-elevated)] border border-[var(--conflict-bd)] px-1.5 py-0.5 text-[9px] uppercase text-[var(--conflict-fg)] shrink-0">
                      {rt.badge}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-2">
              Fictional Demo Inputs
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mb-3">
              Loads real sample text into the editor (runs live analysis — never canned).
            </p>
            <div className="space-y-1.5">
              {DEMO_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setSelectedScenario(sc);
                    setDraftTitle(sc.title.replace(/\s*\(.*\)/, ""));
                    setDraftRequest(sc.initialRequest);
                    setFollowUpText(sc.conflictingFollowUp);
                    setActiveProjectId(null);
                    setPendingFollowUpReview(null);
                    setTab("review");
                  }}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-left text-xs hover:border-[var(--accent)]/50 hover:bg-[var(--surface-subtle)] transition-colors"
                >
                  <div className="font-medium truncate">{sc.title}</div>
                  <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{sc.tag}</div>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Main workspace */}
        <main className="min-w-0 space-y-5">
          {toast && (
            <div
              role="status"
              className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 rounded-md border border-[var(--confirmed-bd)] bg-[var(--surface-elevated)] px-4 py-2.5 text-xs font-medium shadow-lg"
            >
              <CheckCircle2 className="h-4 w-4 text-[var(--confirmed-fg)]" aria-hidden="true" />
              {toast}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-lg border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] p-4 text-sm text-[var(--conflict-fg)]"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="break-words">{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-xs underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* New Brief Composer when no project selected */}
          {!activeProject || !currentVersion ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-6 space-y-5">
              <div>
                <h2 className="text-xl font-semibold tracking-tight">
                  Turn a client chat or email into a quote-verified brief
                </h2>
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  ScopeTrace separates confirmed requirements from vague wording and missing decisions, quotes the client verbatim, and refuses to invent scope.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="brief-title" className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
                    Project Name
                  </label>
                  <input
                    id="brief-title"
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="e.g., Workshop Registration Site"
                    className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex items-end">
                  <div className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--text-muted)] w-full">
                    <ShieldCheck className="h-4 w-4 text-[var(--confirmed-fg)] shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {engineMode === "local_only"
                        ? "Local-only NLP: nothing leaves your device"
                        : "Privacy Firewall previews & masks PII before send"}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="request-input" className="block text-xs font-medium text-[var(--text-muted)]">
                    Client Project Request (paste chat, email, or WhatsApp export)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.md,.eml,.log"
                      onChange={handleFileImport}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--surface-subtle)]"
                    >
                      <Upload className="h-3 w-3" aria-hidden="true" />
                      Import .txt/.eml
                    </button>
                    <button
                      type="button"
                      onClick={toggleVoiceDictation}
                      aria-pressed={isRecording}
                      className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium ${
                        isRecording
                          ? "border-[var(--conflict-fg)] bg-[var(--conflict-bg)] text-[var(--conflict-fg)]"
                          : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)]"
                      }`}
                    >
                      {isRecording ? (
                        <MicOff className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Mic className="h-3 w-3" aria-hidden="true" />
                      )}
                      {isRecording ? "Stop Voice" : "Voice Note"}
                    </button>
                  </div>
                </div>
                <textarea
                  id="request-input"
                  rows={5}
                  value={draftRequest}
                  onChange={(e) => setDraftRequest(e.target.value)}
                  placeholder="Paste a project email, WhatsApp/Slack message, or client brief..."
                  className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2.5 text-sm leading-relaxed"
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && draftRequest.trim()) {
                      e.preventDefault();
                      triggerAnalyze("initial");
                    }
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[var(--text-muted)]">
                  Press <kbd className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[11px]">Ctrl/Cmd + Enter</kbd> to review
                </span>
                <button
                  type="button"
                  disabled={!draftRequest.trim() || analyzing}
                  onClick={() => triggerAnalyze("initial")}
                  className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {analyzing ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  )}
                  Review &amp; Draft Brief
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Project Action Bar & Tabs */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold truncate">{currentVersion.brief.title}</h2>
                      <span className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[11px]">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        v{currentVersion.version} · {currentVersion.contentHash}
                      </span>
                      {currentVersion.review.readiness?.blockedByCriticalConflict ? (
                        <span className="rounded border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--conflict-fg)]">
                          Approval Blocked
                        </span>
                      ) : (
                        <span className="rounded border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--confirmed-fg)] tabular-nums">
                          {currentVersion.review.readiness?.score ?? 0}% Ready
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      Engine: <code className="font-mono">{currentVersion.review.meta?.model ?? "local"}</code> ·{" "}
                      Rejected invented quotes: <strong className="tabular-nums">{currentVersion.review.meta?.rejectedQuoteCount ?? 0}</strong> ·{" "}
                      Negation guards: <strong className="tabular-nums">{currentVersion.review.meta?.negatedQuoteGuardCount ?? 0}</strong>
                    </p>
                  </div>

                  <div className="no-print flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => copyToClipboard(formatQuestionsForChat(currentVersion.brief.questions), "Client questions")}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-subtle)]"
                    >
                      <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy Questions
                    </button>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(formatBriefAsMarkdown(activeProject, currentVersion), "Markdown brief")}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-subtle)]"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy Brief
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          formatChecklistAsCsv(currentVersion.brief),
                          `${activeProject.name.toLowerCase().replace(/\s+/g, "-")}-checklist.csv`,
                          "text/csv",
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-subtle)]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          JSON.stringify(activeProject, null, 2),
                          `${activeProject.name.toLowerCase().replace(/\s+/g, "-")}-v${currentVersion.version}.json`,
                          "application/json",
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-subtle)]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs hover:bg-[var(--surface-subtle)]"
                    >
                      <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                      Print
                    </button>
                  </div>
                </div>

                {/* Readiness progress bar */}
                {currentVersion.review.readiness && (
                  <div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                      <div
                        className={`h-full transition-all ${
                          currentVersion.review.readiness.blockedByCriticalConflict
                            ? "bg-[var(--conflict-fg)]"
                            : currentVersion.review.readiness.score >= 80
                              ? "bg-[var(--confirmed-fg)]"
                              : "bg-[var(--unclear-fg)]"
                        }`}
                        style={{ width: `${currentVersion.review.readiness.score}%` }}
                      />
                    </div>
                  </div>
                )}

                <nav aria-label="Workspace views" className="no-print flex flex-wrap gap-1 border-t border-[var(--border)] pt-3">
                  {(
                    [
                      { id: "review", label: "Review & Brief", icon: FileText },
                      { id: "changes", label: "Scope Guard", icon: ShieldAlert },
                      { id: "history", label: `Versions (${activeProject.versions.length})`, icon: History },
                      { id: "privacy", label: "Privacy & Data", icon: ShieldCheck },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    const active = activeTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTab(t.id)}
                        aria-current={active ? "page" : undefined}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? "bg-[var(--accent)] text-white"
                            : "text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        {t.label}
                      </button>
                    );
                  })}
                </nav>
              </div>

              {currentVersion.review.meta?.warnings && currentVersion.review.meta.warnings.length > 0 && (
                <div className="rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] p-3 text-xs text-[var(--unclear-fg)] space-y-1">
                  {currentVersion.review.meta.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {/* TAB 1: REVIEW & EDITABLE BRIEF */}
              {activeTab === "review" && (
                <div className="space-y-6">
                  <DivergentPathsCard
                    pairs={detectDivergentInterpretations(
                      currentVersion.messages.map((m) => m.text).join(" "),
                    )}
                    onCopyQuestion={(q) => copyToClipboard(q, "Clarifying question")}
                  />

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  {/* Left column: Original client wording + Findings */}
                  <div className="space-y-5 min-w-0">
                    <ErrorBoundary label="Source highlights">
                      <section className="print-card rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5">
                        <h3 className="text-sm font-semibold mb-3">
                          Original Client Wording (Verbatim Source)
                        </h3>
                        <SourceHighlightPane
                          messages={currentVersion.messages}
                          findings={currentVersion.review.findings}
                          activeFindingId={activeFindingId}
                          onSelectFinding={setActiveFindingId}
                        />
                      </section>
                    </ErrorBoundary>

                    <section className="print-card rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold">
                          Extracted Findings ({filteredFindings.length})
                        </h3>
                        <div className="flex flex-wrap gap-1">
                          {(["all", "confirmed", "exclusion", "unclear", "missing"] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setStatusFilter(st)}
                              className={`rounded px-2 py-1 text-[11px] font-medium capitalize border ${
                                statusFilter === st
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
                        {filteredFindings.map((f) => {
                          const isActive = f.id === activeFindingId;
                          const badgeClass =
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
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                                  : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
                              }`}
                            >
                              <div className="flex flex-wrap items-center gap-2 mb-1">
                                <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${badgeClass}`}>
                                  {f.kind === "exclusion" ? "Exclusion" : f.status}
                                </span>
                                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                  {f.id} · {f.kind.replace("_", " ")}
                                </span>
                                {f.nfrTags?.map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded border border-[var(--border)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                              <p className="text-sm font-medium break-words">
                                {f.value ?? (f.status === "missing" ? "To be confirmed (not stated in request)" : "Clarification needed")}
                              </p>
                              {f.source?.quote && (
                                <p className="mt-1 font-mono text-xs text-[var(--text-muted)] break-words">
                                  &ldquo;{f.source.quote}&rdquo;
                                </p>
                              )}
                              {f.source?.quote && (() => {
                                const orchid = diagnoseOrchidAmbiguity(f.source.quote);
                                if (orchid.length === 0) return null;
                                return (
                                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {orchid.slice(0, 2).map((o, oi) => (
                                      <span
                                        key={oi}
                                        title={o.reason}
                                        className="rounded border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] px-1.5 py-0.5 text-[10px] text-[var(--unclear-fg)]"
                                      >
                                        Orchid · {o.category}: {o.term}
                                      </span>
                                    ))}
                                  </div>
                                );
                              })()}
                              {f.riskNote && (
                                <p className="mt-1 text-xs text-[var(--unclear-fg)]">
                                  Risk note: {f.riskNote}
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  </div>

                  {/* Right column: Editable Brief, Checklist & Questions */}
                  <div className="space-y-5 min-w-0">
                    <section className="print-card rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-4">
                      <h3 className="text-sm font-semibold">Editable Draft Brief</h3>

                      <div>
                        <label htmlFor="edit-summary" className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                          Summary
                        </label>
                        <textarea
                          id="edit-summary"
                          rows={2}
                          defaultValue={currentVersion.brief.summary}
                          key={`sum-${currentVersion.version}`}
                          onBlur={(e) => {
                            if (e.target.value !== currentVersion.brief.summary) {
                              void updateBriefFields((b) => ({ ...b, summary: e.target.value }), "Edited brief summary");
                            }
                          }}
                          className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm"
                        />
                      </div>

                      <div>
                        <div className="text-xs font-semibold text-[var(--confirmed-fg)] uppercase tracking-wide mb-2">
                          Deliverables Checklist (Confirmed Only)
                        </div>
                        {currentVersion.brief.deliverables.length === 0 ? (
                          <p className="text-xs text-[var(--text-muted)] italic">
                            No confirmed deliverables yet — clarify open questions before quoting.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {currentVersion.brief.deliverables.map((d) => (
                              <div key={d.id} className="flex items-start gap-2">
                                <span className="mt-2 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[var(--confirmed-fg)] bg-[var(--confirmed-bg)] text-[var(--confirmed-fg)]">
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                </span>
                                <input
                                  type="text"
                                  aria-label={`Deliverable ${d.id}`}
                                  defaultValue={d.text}
                                  key={`del-${currentVersion.version}-${d.id}`}
                                  onBlur={(e) => {
                                    if (e.target.value !== d.text) {
                                      void updateBriefFields(
                                        (b) => ({
                                          ...b,
                                          deliverables: b.deliverables.map((item) =>
                                            item.id === d.id ? { ...item, text: e.target.value } : item,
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

                      {currentVersion.brief.exclusions.length > 0 && (
                        <div>
                          <div className="text-xs font-semibold text-[var(--exclusion-fg)] uppercase tracking-wide mb-2">
                            Explicit Exclusions (Out of Scope)
                          </div>
                          <ul className="space-y-1.5">
                            {currentVersion.brief.exclusions.map((ex) => (
                              <li
                                key={ex.id}
                                className="rounded-md border border-[var(--exclusion-bd)] bg-[var(--exclusion-bg)] px-3 py-1.5 text-xs text-[var(--exclusion-fg)]"
                              >
                                {ex.text}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {currentVersion.brief.openFields.length > 0 && (
                        <div>
                          <div className="text-xs font-semibold text-[var(--unclear-fg)] uppercase tracking-wide mb-2">
                            Unresolved Fields (To Be Confirmed)
                          </div>
                          <div className="space-y-2">
                            {currentVersion.brief.openFields.map((of) => (
                              <div
                                key={of.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
                              >
                                <span className="font-medium">{of.label}</span>
                                <span className="text-[var(--unclear-fg)] break-words">{of.value}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </section>

                    <section className="print-card rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold">
                            Prioritized Client Questions ({currentVersion.brief.questions.length})
                          </h3>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            TKQR budget caps default view to the top 4 highest-impact questions.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            copyToClipboard(
                              formatQuestionsForChat(
                                showAllQuestions
                                  ? currentVersion.brief.questions
                                  : currentVersion.brief.questions.slice(0, 4),
                              ),
                              "Top questions",
                            )
                          }
                          className="no-print inline-flex items-center gap-1 rounded border border-[var(--border)] px-2.5 py-1 text-xs hover:bg-[var(--surface-subtle)]"
                        >
                          <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                          Copy for chat
                        </button>
                      </div>

                      <div className="space-y-2">
                        {(showAllQuestions
                          ? currentVersion.brief.questions
                          : currentVersion.brief.questions.slice(0, 4)
                        ).map((q) => (
                          <div
                            key={q.id}
                            className="flex items-start gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] p-2.5"
                          >
                            <input
                              type="checkbox"
                              aria-label={`Mark question answered: ${q.text}`}
                              checked={q.answered}
                              onChange={() =>
                                void updateBriefFields(
                                  (b) => ({
                                    ...b,
                                    questions: b.questions.map((item) =>
                                      item.id === q.id
                                        ? { ...item, answered: !item.answered }
                                        : item,
                                    ),
                                  }),
                                  `Toggled question ${q.id}`,
                                )
                              }
                              className="mt-2 h-4 w-4 shrink-0"
                            />
                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="flex items-center gap-2 text-[10px] uppercase tracking-wide">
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
                                  ref: {q.decisionId}
                                </span>
                              </div>
                              <input
                                type="text"
                                aria-label={`Edit question ${q.id}`}
                                defaultValue={q.text}
                                key={`q-${currentVersion.version}-${q.id}`}
                                onBlur={(e) => {
                                  if (e.target.value !== q.text) {
                                    void updateBriefFields(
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
                      {currentVersion.brief.questions.length > 4 && (
                        <button
                          type="button"
                          onClick={() => setShowAllQuestions((v) => !v)}
                          className="text-xs font-medium text-[var(--accent)] hover:underline"
                        >
                          {showAllQuestions
                            ? "Show top 4 only (TKQR budget)"
                            : `Show ${currentVersion.brief.questions.length - 4} lower-priority question(s)`}
                        </button>
                      )}
                    </section>
                  </div>
                </div>
                </div>
              )}

              {/* TAB 2: FOLLOW-UP SCOPE GUARD */}
              {activeTab === "changes" && (
                <ScopeGuardPanel
                  project={activeProject}
                  scenario={selectedScenario}
                  followUpText={followUpText}
                  onChangeFollowUpText={setFollowUpText}
                  analyzing={analyzing}
                  pendingReview={pendingFollowUpReview}
                  onRunFollowUp={() => triggerAnalyze("followup")}
                  onAcceptChange={handleAcceptFollowUp}
                  onDeclineChange={handleDeclineFollowUp}
                  onQuoteSeparately={handleQuoteSeparately}
                  onCopyText={copyToClipboard}
                />
              )}

              {/* TAB 3: IMMUTABLE VERSION LEDGER */}
              {activeTab === "history" && (
                <VersionTimelinePanel
                  project={activeProject}
                  onRestoreVersion={handleRestoreVersion}
                  onSimulateStaleReply={handleSimulateStaleReply}
                />
              )}

              {/* TAB 4: PRIVACY & DATA */}
              {activeTab === "privacy" && (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-6 space-y-5">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      <ShieldCheck className="h-5 w-5 text-[var(--confirmed-fg)]" aria-hidden="true" />
                      Local-First Privacy &amp; Data Controls
                    </h2>
                    <p className="mt-1 text-sm text-[var(--text-muted)]">
                      All projects, edits, version hashes, and evaluation reports are stored locally in your browser&apos;s IndexedDB. Raw private text is never logged on the server.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setPendingAction("initial");
                        setPrivacyModalOpen(true);
                      }}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-xs font-medium hover:bg-[var(--surface-subtle)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Test PII Redaction Preview
                    </button>
                    <button
                      type="button"
                      onClick={handleWipeAll}
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] px-4 py-2 text-xs font-medium text-[var(--conflict-fg)] hover:opacity-90"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Delete All Local Data
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      <PrivacyPreviewModal
        open={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
        onConfirmSend={() => void executeReview(pendingAction, false)}
        onRunLocalOnly={() => void executeReview(pendingAction, true)}
        originalText={previewSourceText}
        redaction={redaction}
        categories={piiCategories}
        onToggleCategory={(cat) =>
          setPiiCategories((prev) => ({ ...prev, [cat]: !prev[cat] }))
        }
        engineLabel={
          health?.gemini ? `Gemini (${health.model}) + Verification Firewall` : "Local Fallback Engine"
        }
      />
    </div>
  );
}
