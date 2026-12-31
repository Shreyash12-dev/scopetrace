"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Play,
  Download,
  CheckCircle2,
  XCircle,
  FlaskConical,
  Loader2,
  AlertTriangle,
  Database,
  Briefcase,
  BookOpen,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import type { EvalReport } from "@/lib/contracts";
import { listEvalReports, saveEvalReport } from "@/lib/storage/db";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import realMlReport from "@/lib/demo/real-ml-report.json";
import sweClarTasks from "@/lib/demo/swe-clar-real.json";
import { runLocalHeuristicReview } from "@/lib/nlp/heuristic";
import { diagnoseOrchidAmbiguity } from "@/lib/nlp/orchid";

type EvalTab = "pairs" | "swe_clar" | "real_ml" | "research";

const RESEARCH_MAP = [
  {
    paper: "ClarifyGPT (FSE 2024, arXiv:2310.10996)",
    insight: "Functional divergence between two interpretations detects hidden ambiguity better than self-reflection.",
    feature: "Divergent 2-Path Scope Visualizer (Path A vs. Path B hours swing)",
  },
  {
    paper: "SWE-Clar (arXiv:2610.31854)",
    insight: "100 real Upwork greenfield tasks ($4k+) show agents fail when skipping hidden business decisions.",
    feature: "Live SWE-Clar tab benchmarking 12 real Upwork client briefs",
  },
  {
    paper: "Orchid Benchmark (arXiv:2604.21505)",
    insight: "4-class ambiguity taxonomy (lexical, syntactic, semantic, vagueness); models struggle with localization.",
    feature: "Orchid badges attached to every verbatim flagged span",
  },
  {
    paper: "ClarifyCodeBench (2026)",
    insight: "Introduces TKQR & ORA metrics and exposes the 'Reasoning Paradox' in over-questioning.",
    feature: "Top-4 TKQR Question Budget toggle (expandable)",
  },
  {
    paper: "Multi-Agent Debate for Ambiguity (arXiv:2507.12370)",
    insight: "Structured debate resolves complex ambiguities better than isolated single-pass LLM calls.",
    feature: "3-Role Adversarial Scope Debate trace (Advocate / Skeptic / Judge)",
  },
  {
    paper: "MiniCheck / FActScore / ALCE (2024–2025)",
    insight: "Eliminates 'vibe citing' via exact evidence-span verification & entailment checks.",
    feature: "Zero-Hallucination Quote & Negation Firewall (0 invented quotes)",
  },
  {
    paper: "ContractNLI (Stanford NLP) & 2025 Contradiction Studies",
    insight: "LLMs suffer recency bias and silently obey the newest contradictory message.",
    feature: "Baseline-Lock Isolation + optional DeBERTa-v3 NLI cross-check",
  },
];

export function EvaluationLab() {
  const [tab, setTab] = useState<EvalTab>("pairs");
  const [reports, setReports] = useState<EvalReport[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [runningMode, setRunningMode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedSweId, setSelectedSweId] = useState<string>(sweClarTasks[0]?.id ?? "");
  const [health, setHealth] = useState<{
    geminiConfigured: boolean;
    model: string;
    sidecarOnline: boolean;
  } | null>(null);

  useEffect(() => {
    listEvalReports()
      .then((saved) => {
        setReports(saved);
        if (saved.length > 0) setSelectedId(saved[0].id);
      })
      .catch(() => {});

    fetch("/api/health")
      .then((r) => r.json())
      .then((d) =>
        setHealth({
          geminiConfigured: Boolean(d?.gemini?.configured),
          model: d?.gemini?.model ?? "gemini-3.8-flash",
          sidecarOnline: Boolean(d?.mlSidecar?.online),
        }),
      )
      .catch(() => {});
  }, []);

  async function runBenchmark(engineMode: "local_only" | "hybrid" | "gemini_baseline") {
    setRunningMode(engineMode);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/eval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ engineMode, maxCases: 12 }),
      });
      const data = (await res.json()) as {
        report?: EvalReport;
        note?: string;
        error?: string;
      };
      if (!res.ok || !data.report) {
        throw new Error(data.error ?? "Benchmark request failed.");
      }
      await saveEvalReport(data.report);
      setReports((prev) => [data.report!, ...prev]);
      setSelectedId(data.report.id);
      if (data.note) setNotice(data.note);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run benchmark.");
    } finally {
      setRunningMode(null);
    }
  }

  function exportReportJson(report: EvalReport) {
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `scopetrace-eval-${report.engineMode}-${report.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const active = reports.find((r) => r.id === selectedId) ?? reports[0] ?? null;

  const chartData = reports.slice(0, 4).reverse().map((r) => ({
    run: `${r.engineMode === "local_only" ? "Local Rules" : r.engineMode === "hybrid" ? "Hybrid" : "Baseline"}`,
    Precision: Math.round(r.precision * 100),
    Recall: Math.round(r.recall * 100),
    F1: Math.round(r.f1 * 100),
    TaskRecall: Math.round(r.avgTaskRecall * 100),
  }));

  const realMlChartData = [
    ...realMlReport.tasks.frVsNfr.models.map((m) => ({
      name: `FR/NFR · ${m.model.includes("SVC") ? "LinearSVC" : "LogReg"}`,
      MacroF1: Math.round(m.macroF1 * 1000) / 10,
      ROCAUC: Math.round(m.rocAuc * 1000) / 10,
      PRAUC: Math.round(m.prAuc * 1000) / 10,
    })),
    ...realMlReport.tasks.securityRisk.models.map((m) => ({
      name: `SecReq · ${m.model.includes("SVC") ? "LinearSVC" : "LogReg"}`,
      MacroF1: Math.round(m.macroF1 * 1000) / 10,
      ROCAUC: Math.round(m.rocAuc * 1000) / 10,
      PRAUC: Math.round(m.prAuc * 1000) / 10,
    })),
  ];

  const activeSwe = sweClarTasks.find((t) => t.id === selectedSweId) ?? sweClarTasks[0];
  const sweReview = activeSwe
    ? runLocalHeuristicReview({
        mode: "initial",
        baseVersion: 0,
        messages: [{ id: "m1", text: activeSwe.request }],
        priorDecisions: [],
        engineMode: "local_only",
        modelVariant: "fast",
        piiRedactedCount: 0,
      })
    : null;

  return (
    <div className="min-h-screen bg-[var(--surface)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border)] bg-[var(--surface-elevated)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-subtle)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Review Desk
            </Link>
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-lg font-semibold truncate">
                <FlaskConical className="h-5 w-5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                ScopeTrace v1.0 Scientific Evaluation Lab
              </h1>
              <p className="text-xs text-[var(--text-muted)] truncate">
                1,452 deduped real RE rows (PROMISE_exp + tera-PROMISE + SecReq) · 12 real SWE-Clar Upwork jobs · 12 paired scope cases
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "pairs", label: "Scope Pairs (12)", icon: FlaskConical },
                { id: "real_ml", label: "Real ML (1,452 rows)", icon: Database },
                { id: "swe_clar", label: "Real SWE-Clar (12)", icon: Briefcase },
                { id: "research", label: "Research Map", icon: BookOpen },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium border transition-colors ${
                    tab === t.id
                      ? "bg-[var(--accent)] text-white border-[var(--accent)]"
                      : "bg-[var(--surface)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 sm:px-6 py-6">
        {health && (
          <div className="flex flex-wrap gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5">
              <span className={`h-2 w-2 rounded-full ${health.geminiConfigured ? "bg-emerald-600" : "bg-amber-500"}`} />
              Gemini API: {health.geminiConfigured ? `Ready (${health.model})` : "Not configured (Local fallback)"}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-1.5">
              <span className={`h-2 w-2 rounded-full ${health.sidecarOnline ? "bg-emerald-600" : "bg-slate-400"}`} />
              ML Sidecar (DeBERTa NLI + PROMISE + SecReq): {health.sidecarOnline ? "Online" : "Offline (optional)"}
            </span>
          </div>
        )}

        {/* TAB 1: CORE SCOPE PAIRS */}
        {tab === "pairs" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={runningMode !== null}
                onClick={() => runBenchmark("local_only")}
                className="inline-flex items-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium hover:bg-[var(--surface-subtle)] disabled:opacity-50"
              >
                {runningMode === "local_only" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Run Local Rules
              </button>
              <button
                type="button"
                disabled={runningMode !== null}
                onClick={() => runBenchmark("gemini_baseline")}
                className="inline-flex items-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-medium hover:bg-[var(--surface-subtle)] disabled:opacity-50"
              >
                {runningMode === "gemini_baseline" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Run Gemini Baseline
              </button>
              <button
                type="button"
                disabled={runningMode !== null}
                onClick={() => runBenchmark("hybrid")}
                className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {runningMode === "hybrid" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Run Hybrid Ensemble
              </button>
            </div>

            {notice && (
              <div className="flex items-start gap-2 rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] p-3 text-sm text-[var(--unclear-fg)]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{notice}</span>
              </div>
            )}

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-md border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] p-3 text-sm text-[var(--conflict-fg)]">
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {!active ? (
              <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-elevated)] p-12 text-center">
                <FlaskConical className="mx-auto h-10 w-10 text-[var(--text-muted)]" aria-hidden="true" />
                <h2 className="mt-4 text-base font-semibold">No live pair-suite runs saved yet</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-muted)]">
                  Run the live suite against all 12 paired scenarios in <code className="font-mono text-xs">tests/fixtures/scope-pairs.json</code>.
                </p>
                <button
                  type="button"
                  onClick={() => runBenchmark("local_only")}
                  className="mt-6 inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  Run First Benchmark
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                  <MetricCard label="Conflicts Caught" value={`${active.tp} / ${active.tp + active.fn}`} sub={`Recall ${Math.round(active.recall * 100)}%`} good={active.fn === 0} />
                  <MetricCard label="False Alarms" value={`${active.fp} / ${active.fp + active.tn}`} sub="Target ≤ 1" good={active.fp <= 1} />
                  <MetricCard label="F1 Score" value={`${Math.round(active.f1 * 100)}%`} sub={`Precision ${Math.round(active.precision * 100)}%`} good={active.f1 >= 0.9} />
                  <MetricCard label="Invented Quotes" value={`${active.inventedQuoteCount}`} sub="Target: 0" good={active.inventedQuoteCount === 0} />
                  <MetricCard label="Task Recall" value={`${Math.round(active.avgTaskRecall * 100)}%`} sub="Target ≥ 90%" good={active.avgTaskRecall >= 0.9} />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5">
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-sm font-semibold">Confusion Matrix</h2>
                      <button
                        type="button"
                        onClick={() => exportReportJson(active)}
                        className="inline-flex items-center gap-1.5 rounded border border-[var(--border)] px-2.5 py-1 text-xs hover:bg-[var(--surface-subtle)]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Export JSON
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-center">
                      <div className="rounded-md border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)] p-4">
                        <div className="text-2xl font-semibold tabular-nums text-[var(--confirmed-fg)]">{active.tp}</div>
                        <div className="text-xs font-medium mt-1">True Positive</div>
                      </div>
                      <div className="rounded-md border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] p-4">
                        <div className="text-2xl font-semibold tabular-nums text-[var(--unclear-fg)]">{active.fp}</div>
                        <div className="text-xs font-medium mt-1">False Positive</div>
                      </div>
                      <div className="rounded-md border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] p-4">
                        <div className="text-2xl font-semibold tabular-nums text-[var(--conflict-fg)]">{active.fn}</div>
                        <div className="text-xs font-medium mt-1">False Negative</div>
                      </div>
                      <div className="rounded-md border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)] p-4">
                        <div className="text-2xl font-semibold tabular-nums text-[var(--confirmed-fg)]">{active.tn}</div>
                        <div className="text-xs font-medium mt-1">True Negative</div>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-2 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 min-w-0">
                    <h2 className="text-sm font-semibold mb-4">Run Comparison (%)</h2>
                    <ErrorBoundary label="Benchmark chart">
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={chartData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                            <XAxis dataKey="run" tick={{ fill: "var(--text-muted)", fontSize: 12 }} />
                            <YAxis domain={[0, 100]} tick={{ fill: "var(--text-muted)", fontSize: 12 }} />
                            <Tooltip />
                            <Legend wrapperStyle={{ fontSize: "12px" }} />
                            <Bar dataKey="Precision" fill="#1e3a5f" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="Recall" fill="#166534" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="F1" fill="#9a4a0c" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="TaskRecall" fill="#475569" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </ErrorBoundary>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Case</th>
                        <th className="px-4 py-2.5">Domain</th>
                        <th className="px-4 py-2.5">Expected</th>
                        <th className="px-4 py-2.5">Predicted</th>
                        <th className="px-4 py-2.5">Result</th>
                        <th className="px-4 py-2.5">Task Recall</th>
                        <th className="px-4 py-2.5">Exclusion</th>
                        <th className="px-4 py-2.5">Invented</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {active.cases.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold">{c.id}</td>
                          <td className="px-4 py-2.5">{c.domain}</td>
                          <td className="px-4 py-2.5">{c.expectedConflict ? "Conflict" : "Compatible"}</td>
                          <td className="px-4 py-2.5">{c.predictedConflict ? "Conflict" : "Compatible"}</td>
                          <td className="px-4 py-2.5">
                            {c.correct ? (
                              <span className="inline-flex items-center gap-1 text-[var(--confirmed-fg)] font-medium"><CheckCircle2 className="h-3.5 w-3.5" /> Pass</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[var(--conflict-fg)] font-medium"><XCircle className="h-3.5 w-3.5" /> Miss</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">{Math.round(c.taskRecall * 100)}%</td>
                          <td className="px-4 py-2.5">{c.exclusionPreserved ? "Kept" : "Lost"}</td>
                          <td className="px-4 py-2.5 tabular-nums">{c.inventedQuotes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: REAL ML CORPUS (PROMISE_exp + tera-PROMISE + SecReq) */}
        {tab === "real_ml" && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard label="PROMISE Dedup Corpus" value={`${realMlReport.corpora.promiseDedupRows}`} sub="PROMISE_exp + tera-PROMISE" good />
              <MetricCard label="FR/NFR Macro-F1" value="88.9%" sub="ROC-AUC 95.9% (LinearSVC)" good />
              <MetricCard label="SecReq Industrial Corpus" value={`${realMlReport.corpora.secreqDedupRows}`} sub={`${realMlReport.corpora.secreqSecurityCount} security-labeled`} good />
              <MetricCard label="SecReq Macro-F1" value="84.2%" sub="ROC-AUC 93.2% (LinearSVC)" good />
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-sm font-semibold">Real 5-Fold Stratified Cross-Validation Results (%)</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Measured by <code className="font-mono">ml/train/train_real_models.py</code> on deduplicated public RE benchmarks — zero synthetic rows.
                  </p>
                </div>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Generated {new Date(realMlReport.generatedAt).toLocaleDateString()}
                </span>
              </div>
              <ErrorBoundary label="Real ML chart">
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={realMlChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="name" tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                      <YAxis domain={[60, 100]} tick={{ fill: "var(--text-muted)", fontSize: 12 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: "12px" }} />
                      <Bar dataKey="MacroF1" fill="#1e3a5f" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="ROCAUC" fill="#166534" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="PRAUC" fill="#9a4a0c" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ErrorBoundary>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-3">
                <h3 className="text-sm font-semibold">{realMlReport.tasks.multiclassNfr.title}</h3>
                <p className="text-xs text-[var(--text-muted)]">{realMlReport.tasks.multiclassNfr.model} · {realMlReport.tasks.multiclassNfr.samples} rows</p>
                <div className="grid grid-cols-3 gap-3 text-center pt-1">
                  <div className="rounded border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="text-lg font-semibold tabular-nums">{(realMlReport.tasks.multiclassNfr.macroF1 * 100).toFixed(1)}%</div>
                    <div className="text-[11px] text-[var(--text-muted)]">Macro-F1</div>
                  </div>
                  <div className="rounded border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="text-lg font-semibold tabular-nums">{(realMlReport.tasks.multiclassNfr.weightedF1 * 100).toFixed(1)}%</div>
                    <div className="text-[11px] text-[var(--text-muted)]">Weighted-F1</div>
                  </div>
                  <div className="rounded border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="text-lg font-semibold tabular-nums">{(realMlReport.tasks.multiclassNfr.accuracy * 100).toFixed(1)}%</div>
                    <div className="text-[11px] text-[var(--text-muted)]">Accuracy</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {realMlReport.tasks.multiclassNfr.classes.map((cls) => (
                    <span key={cls} className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[11px]">
                      {cls}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-2">
                <h3 className="text-sm font-semibold">PROMISE Real Class Distribution ({realMlReport.corpora.promiseDedupRows} unique rows)</h3>
                <div className="space-y-1.5 pt-1">
                  {Object.entries(realMlReport.corpora.promiseClassCounts).map(([cls, count]) => (
                    <div key={cls} className="flex items-center gap-3 text-xs">
                      <span className="w-28 font-mono text-[var(--text-muted)] truncate">{cls}</span>
                      <div className="flex-1 h-2 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                        <div className="h-full bg-[var(--accent)]" style={{ width: `${Math.min(100, (count / 450) * 100)}%` }} />
                      </div>
                      <span className="w-10 text-right tabular-nums font-medium">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: REAL SWE-CLAR UPWORK JOBS */}
        {tab === "swe_clar" && activeSwe && sweReview && (
          <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-4 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] mb-2">
                Real Upwork Jobs (SWE-Clar)
              </div>
              {sweClarTasks.map((job) => (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => setSelectedSweId(job.id)}
                  className={`w-full rounded-md border px-3 py-2 text-left text-xs transition-colors ${
                    job.id === selectedSweId
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                      : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  <div className="font-mono text-[10px] opacity-80">{job.id} · {job.hiddenUnitCount} hidden rules</div>
                  <div className="truncate mt-0.5">{job.title}</div>
                </button>
              ))}
            </div>

            <div className="space-y-5 min-w-0">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">{activeSwe.id}: {activeSwe.title}</h2>
                  <a
                    href={activeSwe.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-[var(--accent)] underline"
                  >
                    View on GitHub
                  </a>
                </div>
                <p className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                  {activeSwe.request}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-5 space-y-3">
                  <h3 className="text-sm font-semibold">ScopeTrace Live Extraction &amp; Orchid Flags</h3>
                  <div className="text-xs text-[var(--text-muted)]">
                    Found <strong className="text-[var(--text-primary)]">{sweReview.findings.length}</strong> findings &amp; <strong className="text-[var(--text-primary)]">{sweReview.questions.length}</strong> prioritized questions.
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {diagnoseOrchidAmbiguity(activeSwe.request).slice(0, 6).map((o, i) => (
                      <span key={i} className="rounded border border-[var(--unclear-bd)] bg-[var(--unclear-bg)] px-2 py-0.5 text-[11px] text-[var(--unclear-fg)]">
                        {o.category}: {o.term}
                      </span>
                    ))}
                  </div>
                  <ul className="space-y-1.5 text-xs pt-2 border-t border-[var(--border)]">
                    {sweReview.questions.slice(0, 4).map((q) => (
                      <li key={q.id}>• <strong className="uppercase text-[10px] text-[var(--accent)]">[{q.priority}]</strong> {q.text}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-[var(--confirmed-bd)] bg-[var(--surface-elevated)] p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[var(--confirmed-fg)]">
                    Ground-Truth Hidden Requirement Units ({activeSwe.hiddenUnitCount})
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    From <code className="font-mono">evaluation/requirement_units.yaml</code> — real decisions clients did not state in the initial request.
                  </p>
                  <ul className="space-y-1.5 text-xs">
                    {activeSwe.hiddenDecisions.map((d, i) => (
                      <li key={i} className="rounded border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
                        {d}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: RESEARCH ATTRIBUTION */}
        {tab === "research" && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3">Peer-Reviewed Paper / Benchmark</th>
                  <th className="px-5 py-3">Key Scientific Finding</th>
                  <th className="px-5 py-3">Live Implementation in ScopeTrace v1.0</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {RESEARCH_MAP.map((row) => (
                  <tr key={row.paper}>
                    <td className="px-5 py-3 font-medium whitespace-nowrap">{row.paper}</td>
                    <td className="px-5 py-3 text-[var(--text-muted)]">{row.insight}</td>
                    <td className="px-5 py-3 font-medium text-[var(--accent)]">{row.feature}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}

function MetricCard({ label, value, sub, good }: { label: string; value: string; sub: string; good: boolean }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-4">
      <div className="text-xs font-medium text-[var(--text-muted)]">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${good ? "text-[var(--confirmed-fg)]" : "text-[var(--conflict-fg)]"}`}>
        {value}
      </div>
      <div className="mt-1 text-[11px] text-[var(--text-muted)]">{sub}</div>
    </div>
  );
}
