import type { EngineVerdict, NfrTag } from "../contracts";

export interface NliPrediction {
  label: "entailment" | "neutral" | "contradiction";
  entailment: number;
  neutral: number;
  contradiction: number;
  verdict: EngineVerdict;
  model: string;
}

export interface NfrPrediction {
  tags: NfrTag[];
  scores: Record<string, number>;
  model: string;
}

const DEFAULT_TIMEOUT_MS = 3500;

function getSidecarUrl(): string | null {
  const raw = process.env.ML_SIDECAR_URL?.trim();
  return raw ? raw.replace(/\/+$/, "") : null;
}

export async function checkSidecarHealth(): Promise<{ online: boolean; url: string | null; models?: string[] }> {
  const baseUrl = getSidecarUrl();
  if (!baseUrl) return { online: false, url: null };
  try {
    const res = await fetch(`${baseUrl}/health`, {
      signal: AbortSignal.timeout(1800),
      cache: "no-store",
    });
    if (!res.ok) return { online: false, url: baseUrl };
    const data = (await res.json()) as { models?: string[] };
    return { online: true, url: baseUrl, models: data.models ?? [] };
  } catch {
    return { online: false, url: baseUrl };
  }
}

/**
 * Calls the optional Python FastAPI ML sidecar (/nli) running DeBERTa-v3 NLI
 * to cross-check (premise=priorQuote, hypothesis=replyQuote).
 * Returns null cleanly if offline or unconfigured.
 */
export async function queryNliSidecar(
  premise: string,
  hypothesis: string,
  signal?: AbortSignal,
): Promise<NliPrediction | null> {
  const baseUrl = getSidecarUrl();
  if (!baseUrl) return null;

  try {
    const combinedSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(DEFAULT_TIMEOUT_MS)])
      : AbortSignal.timeout(DEFAULT_TIMEOUT_MS);

    const res = await fetch(`${baseUrl}/nli`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ premise, hypothesis }),
      signal: combinedSignal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      label: "entailment" | "neutral" | "contradiction";
      entailment: number;
      neutral: number;
      contradiction: number;
      model?: string;
    };
    const verdict: EngineVerdict =
      data.contradiction >= 0.55
        ? "conflict"
        : data.entailment >= 0.55
          ? "compatible"
          : "unclear";
    return {
      label: data.label,
      entailment: data.entailment,
      neutral: data.neutral,
      contradiction: data.contradiction,
      verdict,
      model: data.model ?? "deberta-v3-nli",
    };
  } catch {
    return null;
  }
}

/**
 * Calls /classify-nfr on the optional FastAPI ML sidecar (DistilBERT / LinearSVC).
 */
export async function queryNfrSidecar(
  text: string,
  signal?: AbortSignal,
): Promise<NfrPrediction | null> {
  const baseUrl = getSidecarUrl();
  if (!baseUrl) return null;

  try {
    const combinedSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(DEFAULT_TIMEOUT_MS)])
      : AbortSignal.timeout(DEFAULT_TIMEOUT_MS);

    const res = await fetch(`${baseUrl}/classify-nfr`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: combinedSignal,
    });
    if (!res.ok) return null;
    return (await res.json()) as NfrPrediction;
  } catch {
    return null;
  }
}
