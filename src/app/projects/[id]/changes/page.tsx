"use client";

import { requestReview } from "@/lib/request-review";

import { computeReadiness } from "@/lib/readiness";

import React, { Suspense, use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ScopeGuardPanel } from "@/components/changes/ScopeGuardPanel";
import { VersionTimelinePanel } from "@/components/history/VersionTimelinePanel";
import type {
  ConflictFinding,
  ProjectRecord,
  ReviewResponse,
} from "@/lib/contracts";
import { ROUND1_EXAMPLE } from "@/lib/demo/scenarios";
import {
  commitNewVersionPure,
  commitVersionToDb,
  extractPriorDecisions,
  getProject,
  recordChangeOrderPure,
  updateProjectAtVersion,
  appendProjectEvent,
  buildEditableBriefFromReview,
  StaleVersionError,
} from "@/lib/storage/db";
import { redactBatch, restorePii } from "@/lib/nlp/privacy";

const PENDING_REPLY_PREFIX = "scopetrace-pending-reply-";

export default function ProjectChangesPage({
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
      <ProjectChangesInner params={params} />
    </Suspense>
  );
}

function ProjectChangesInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [followUpText, setFollowUpText] = useState("");
  const [selectedDecisionId, setSelectedDecisionId] = useState("");
  const [pendingBaseVersion, setPendingBaseVersion] = useState<number | null>(null);
  const [pendingReview, setPendingReview] = useState<ReviewResponse | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanSummary, setScanSummary] = useState<{ checked: number; total: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => { scanAbortRef.current?.abort(); }, []);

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
          let raw: string | null = null;
          try {
            raw = sessionStorage.getItem(`${PENDING_REPLY_PREFIX}${found.id}`);
          } catch {
            raw = null;
          }
          if (raw) {
            try {
              const parsed = JSON.parse(raw) as {
                baseVersion: number;
                replyText: string;
                review: ReviewResponse;
              };
              setFollowUpText(parsed.replyText);
              setPendingBaseVersion(parsed.baseVersion);
              setPendingReview(parsed.review);
            } catch {
              // ignore corrupt session entry
            }
          }
        }
      })
      .catch(() => setError("Could not read this project from browser storage."))
      .finally(() => setLoading(false));
  }, [id]);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }

  function clearPending() {
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    setPendingReview(null);
    setPendingBaseVersion(null);
    setScanProgress(null);
    setScanSummary(null);
    if (project) {
      try {
        sessionStorage.removeItem(`${PENDING_REPLY_PREFIX}${project.id}`);
      } catch {
        // ignore blocked sessionStorage
      }
    }
  }

  async function requestDecisionCheck(
    current: ProjectRecord,
    targetDecisionId: string | null,
    reply: string,
    signal: AbortSignal,
  ): Promise<ReviewResponse> {
    const latest = current.versions[current.versions.length - 1];
    const extracted = extractPriorDecisions(latest);
    const priorDecs = targetDecisionId
      ? [
          ...extracted.filter((d) => d.id === targetDecisionId),
          ...extracted.filter((d) => d.id !== targetDecisionId),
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

    const res = await fetch("/api/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        mode: "followup",
        baseVersion: current.currentVersion,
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
        engineMode: current.localOnly ? "local_only" : "hybrid",
        modelVariant: "accurate",
        piiRedactedCount: batch.entries.length,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error ?? "Follow-up check failed.");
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
    return review;
  }

  async function runFollowUpCheck() {
    if (!project || !followUpText.trim()) return;
    clearPending();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setAnalyzing(true);
    setError(null);
    try {
<<<<<<< HEAD
      const review = await requestDecisionCheck(
        project,
        selectedDecisionId || null,
        followUpText.trim(),
        controller.signal,
      );
      if (controller.signal.aborted) return;
=======
      const reply = followUpText.trim();
      const extracted = extractPriorDecisions(latest);
      // Put user-selected decision first so single-finding follow-up compares the chosen decision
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
      if (!res.ok) throw new Error(data?.error ?? "Follow-up check failed.");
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
>>>>>>> 854caf6 (Save latest ScopeTrace Astra development changes)
      setPendingBaseVersion(project.currentVersion);
      setPendingReview(review);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Could not check change.");
    } finally {
      if (scanAbortRef.current === controller) scanAbortRef.current = null;
      setAnalyzing(false);
    }
  }

  async function runAllDecisionsCheck() {
    if (!project || !followUpText.trim()) return;
    const latest = project.versions[project.versions.length - 1];
    const decisions = extractPriorDecisions(latest);
    if (decisions.length <= 1) {
      await runFollowUpCheck();
      return;
    }
    clearPending();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setAnalyzing(true);
    setError(null);
    setScanProgress({ done: 0, total: decisions.length });

    const reply = followUpText.trim();
    const mergedByDecision = new Map<string, ConflictFinding>();
    let baseReview: ReviewResponse | null = null;
    let checked = 0;

    try {
      for (const decision of decisions) {
        if (controller.signal.aborted) return;
        const review = await requestDecisionCheck(project, decision.id, reply, controller.signal);
        if (controller.signal.aborted) return;
        if (!baseReview) baseReview = review;
        for (const c of review.conflicts) {
          const existing = mergedByDecision.get(c.decisionId);
          // Prefer conflict > clarify > compatible when merging rule + AI entries.
          if (!existing || (c.conflict && !existing.conflict) || (c.verdict === "clarify" && existing.verdict === "compatible")) {
            mergedByDecision.set(c.decisionId, c);
          }
        }
        checked += 1;
        setScanProgress({ done: checked, total: decisions.length });
        const conflicts = Array.from(mergedByDecision.values());
        const combined: ReviewResponse = {
          ...baseReview,
          conflicts,
          ...computeReadiness(baseReview.findings, conflicts),
        };
        setPendingBaseVersion(project.currentVersion);
        setPendingReview(combined);
        setScanSummary({ checked, total: decisions.length });
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      const reason = err instanceof Error ? err.message : "Could not finish scanning all decisions.";
      setError(
        checked > 0
          ? `Stopped after checking ${checked} of ${decisions.length} decisions: ${reason}`
          : reason,
      );
    } finally {
      if (scanAbortRef.current === controller) scanAbortRef.current = null;
      setScanProgress(null);
      setAnalyzing(false);
    }
  }

  async function handleAccept(conflict: ConflictFinding | null) {
    if (!project || !pendingReview) return;
    if (pendingReview.conflicts.filter(c => c.conflict).length > 1) {
      setError("Check one change at a time so each decision can be approved separately.");
      return;
    }
    const latest = project.versions[project.versions.length - 1];
    const review = { ...pendingReview };
    if (conflict) {
      const prior = latest.review.findings.find(f => f.id === conflict.decisionId);
      const replacement = review.findings.find(f => f.status === "confirmed" &&
        f.source?.messageId === conflict.replyMessageId &&
        (f.source.quote.includes(conflict.replyEvidence) || conflict.replyEvidence.includes(f.source.quote)));
      if (!prior || !replacement) {
        setError("Please clarify the replacement decision before accepting it.");
        return;
      }
      review.findings = review.findings.filter(f => f.source?.messageId !== prior.source?.messageId ||
        f.source?.quote !== prior.source?.quote);
      review.conflicts = review.conflicts.filter(c => c !== conflict);
      review.questions = review.questions.filter(q => q.decisionId !== conflict.decisionId);
      review.checklistIds = review.checklistIds.filter(id => review.findings.some(f => f.id === id));
    }
    Object.assign(review, computeReadiness(review.findings, review.conflicts));
    const brief = buildEditableBriefFromReview(latest.brief.title, review);
    brief.summary = latest.brief.summary;
    // Match by evidence because new findings can renumber the old decision IDs.
    for (const item of brief.deliverables) {
      const old = latest.brief.deliverables.find(d => d.messageId === item.messageId && d.quote === item.quote);
      if (old) Object.assign(item, { text: old.text, confirmed: old.confirmed });
    }
    for (const question of brief.questions) {
      const old = latest.brief.questions.find(q => q.text === question.text);
      if (old) question.answered = old.answered;
    }
    try {
      const updated = await commitVersionToDb(project.id, {
        baseVersion: pendingBaseVersion ?? project.currentVersion,
        messages: [
          ...latest.messages,
          { id: `m${latest.messages.length + 1}`, text: followUpText.trim() },
        ],
        review,
        brief,
        note: conflict
          ? `Accepted change on ${conflict.decisionId}`
          : "Logged compatible client reply",
        approved: true,
        eventType: "change_accepted",
        eventDetail: followUpText.trim(),
      });
      setProject(updated);
      clearPending();
      setFollowUpText("");
      notify(`Saved new version v${updated.currentVersion}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Stale update blocked.");
    }
  }

  async function saveDecision(
    update: (latest: ProjectRecord) => ProjectRecord,
    message: string,
  ) {
    if (!project || !pendingReview || pendingBaseVersion === null) return;
    try {
      const updated = await updateProjectAtVersion(project.id, pendingBaseVersion, update);
      setProject(updated);
      clearPending();
      setError(null);
      notify(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this decision.");
    }
  }

  async function handleDecline() {
    const now = new Date().toISOString();
    await saveDecision((latest) => ({
      ...latest,
      updatedAt: now,
      auditLog: [
        {
          id: `ev-${Date.now()}`,
          timestamp: now,
          type: "change_declined",
          version: latest.currentVersion,
          summary: `Declined change; kept v${latest.currentVersion} intact.`,
          detail: followUpText.trim() || undefined,
        },
        ...latest.auditLog,
      ],
    }), `Declined change — v${pendingBaseVersion} unchanged.`);
  }

  async function handleQuoteSeparately(
    conflict: ConflictFinding,
    draftReply: string,
  ) {
    await saveDecision((latest) => recordChangeOrderPure(latest, {
      decisionId: conflict.decisionId,
      summary: conflict.explanation,
      priorQuote: conflict.priorEvidence,
      replyQuote: conflict.replyEvidence,
      possibleImpacts: conflict.possibleImpacts,
      status: "proposed",
      draftReply,
    }), `Saved separate quote — v${pendingBaseVersion} unchanged.`);
  }

  async function handleRestore(versionNumber: number) {
    if (!project) return;
    const target = project.versions.find((v) => v.version === versionNumber);
    if (!target) return;
    try {
      const updated = await commitVersionToDb(project.id, {
        baseVersion: project.currentVersion,
        messages: target.messages,
        review: target.review,
        brief: target.brief,
        note: `Restored v${versionNumber}`,
        approved: true,
        eventType: "version_restored",
      });
      setProject(updated);
      clearPending();
      notify(`Restored v${versionNumber} as v${updated.currentVersion}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore version.");
    }
  }

  async function handleSimulateStale() {
    if (!project) return;
    const latest = project.versions[project.versions.length - 1];
    const staleBase = Math.max(0, project.currentVersion - 1);
    try {
      await commitNewVersionPure(project, {
        baseVersion: staleBase === project.currentVersion ? -1 : staleBase,
        messages: latest.messages,
        review: latest.review,
        brief: latest.brief,
        note: "Simulated stale reply",
        approved: false,
        eventType: "stale_reply_blocked",
      });
    } catch (err) {
      if (err instanceof StaleVersionError) {
        const now = new Date().toISOString();
        try {
          const updated = await updateProjectAtVersion(project.id, project.currentVersion, (current) => ({
            ...current,
            auditLog: [
              {
                id: `ev-${Date.now()}`,
                timestamp: now,
                type: "stale_reply_blocked",
                version: current.currentVersion,
                summary: "Blocked stale reply from overwriting current brief.",
                detail: err.message,
              },
              ...current.auditLog,
            ],
          }));
          setProject(updated);
          setError(err.message);
        } catch (saveError) {
          setError(saveError instanceof Error ? saveError.message : "Could not record the blocked reply.");
        }
        notify("Stale reply blocked.");
      }
    }
  }

  if (loading) {
    return (
      <AppShell active="changes" projectId={id}>
        <div className="skeleton h-80 w-full" />
      </AppShell>
    );
  }

  if (!project) {
    return (
      <AppShell active="changes">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-10 text-center space-y-3">
          <h1 className="text-2xl font-semibold">Project not found</h1>
          <Link href="/projects" className="text-sm text-[var(--accent)] underline">
            Back to Projects
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      active="changes"
      projectId={project.id}
      projectName={project.name}
      version={project.currentVersion}
    >
      <div className="space-y-8">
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

        <div className="border-b border-[var(--border)] pb-5">
          <h1 className="text-3xl font-semibold text-[var(--accent)]">
            Changes &amp; Version History
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Compare old and new quotes side by side, preview possible impact, and decide before approved <span className="font-mono">v{project.currentVersion}</span> ever changes.
          </p>
        </div>

        <ScopeGuardPanel
          project={project}
          scenario={{
            id: "round1-example",
            title: ROUND1_EXAMPLE.title,
            domain: ROUND1_EXAMPLE.domain,
            tag: "Example",
            initialRequest: ROUND1_EXAMPLE.initialRequest,
            compatibleFollowUp: ROUND1_EXAMPLE.replies.join(" "),
            conflictingFollowUp: ROUND1_EXAMPLE.changeRequest,
          }}
          followUpText={followUpText}
          onChangeFollowUpText={(text) => {
            if (analyzing) return;
            clearPending();
            setFollowUpText(text);
          }}
          selectedDecisionId={selectedDecisionId}
          onSelectDecisionId={(decision) => {
            if (analyzing) return;
            clearPending();
            setSelectedDecisionId(decision);
          }}
          analyzing={analyzing}
          scanProgress={scanProgress}
          scanSummary={scanSummary}
          pendingReview={pendingReview}
          onRunFollowUp={() => void runFollowUpCheck()}
          onRunAllDecisions={() => void runAllDecisionsCheck()}
          onAcceptChange={(c) => void handleAccept(c)}
          onDeclineChange={() => void handleDecline()}
          onQuoteSeparately={(c, reply) => void handleQuoteSeparately(c, reply)}
          onCopyText={(txt, label) =>
            navigator.clipboard?.writeText(txt).then(
              () => notify(`${label} copied.`),
              () => setError(`Could not copy ${label}.`),
            )
          }
        />

        <VersionTimelinePanel
          project={project}
          onRestoreVersion={(v) => void handleRestore(v)}
          onSimulateStaleReply={() => void handleSimulateStale()}
        />
      </div>
    </AppShell>
  );
}
