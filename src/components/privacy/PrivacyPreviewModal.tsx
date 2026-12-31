"use client";

import React, { useEffect } from "react";
import { ShieldCheck, X, EyeOff, Send } from "lucide-react";
import type { PiiCategory, RedactionResult } from "@/lib/nlp/privacy";

interface PrivacyPreviewModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmSend: () => void;
  onRunLocalOnly: () => void;
  originalText: string;
  redaction: RedactionResult;
  categories: Record<PiiCategory, boolean>;
  onToggleCategory: (category: PiiCategory) => void;
  engineLabel: string;
}

const CATEGORY_LABELS: Array<{ key: PiiCategory; label: string }> = [
  { key: "secret", label: "API keys & secrets" },
  { key: "email", label: "Email addresses" },
  { key: "phone", label: "Phone numbers" },
  { key: "url", label: "URLs / links" },
  { key: "currency", label: "Amounts / budgets" },
];

export function PrivacyPreviewModal({
  open,
  onClose,
  onConfirmSend,
  onRunLocalOnly,
  originalText,
  redaction,
  categories,
  onToggleCategory,
  engineLabel,
}: PrivacyPreviewModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-4">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-5 w-5 text-[var(--confirmed-fg)] shrink-0" aria-hidden="true" />
            <h2 id="privacy-modal-title" className="text-base font-semibold truncate">
              Privacy Firewall — Preview Before Sending
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy preview"
            className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <p className="text-sm text-[var(--text-muted)]">
            Review the exact payload that will be sent to <strong className="text-[var(--text-primary)]">{engineLabel}</strong>.
            Detected sensitive items are masked locally and restored only inside your browser.
          </p>

          <div className="flex flex-wrap gap-2">
            {CATEGORY_LABELS.map(({ key, label }) => {
              const active = categories[key];
              const count = redaction.countsByCategory[key] ?? 0;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onToggleCategory(key)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]"
                  }`}
                >
                  <span>{label}</span>
                  <span className="tabular-nums rounded px-1.5 py-0.5 text-[11px] bg-[var(--surface-elevated)] border border-[var(--border)]">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 min-w-0">
              <div className="text-xs font-medium text-[var(--text-muted)] mb-2">
                Original (stays on device)
              </div>
              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed max-h-56 overflow-y-auto">
                {originalText}
              </pre>
            </div>
            <div className="rounded-md border border-[var(--confirmed-bd)] bg-[var(--confirmed-bg)]/40 p-3 min-w-0">
              <div className="flex items-center justify-between text-xs font-medium text-[var(--confirmed-fg)] mb-2">
                <span>Redacted Payload (leaves device)</span>
                <span className="tabular-nums">{redaction.entries.length} masked</span>
              </div>
              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed max-h-56 overflow-y-auto">
                {redaction.redactedText}
              </pre>
            </div>
          </div>

          {redaction.entries.length > 0 && (
            <div className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
              <div className="text-xs font-medium text-[var(--text-muted)] mb-2">
                Local Token Vault (never transmitted)
              </div>
              <div className="flex flex-wrap gap-2">
                {redaction.entries.map((entry) => (
                  <span
                    key={entry.token}
                    className="inline-flex items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-1 font-mono text-[11px]"
                  >
                    <span className="text-[var(--accent)] font-semibold">{entry.token}</span>
                    <span className="text-[var(--text-muted)]">→ {entry.original}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 border-t border-[var(--border)] bg-[var(--surface)] px-6 py-4">
          <button
            type="button"
            onClick={onRunLocalOnly}
            className="inline-flex items-center justify-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
          >
            <EyeOff className="h-4 w-4" aria-hidden="true" />
            Keep Local Only
          </button>
          <button
            type="button"
            onClick={onConfirmSend}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            Send Redacted Payload
          </button>
        </div>
      </div>
    </div>
  );
}
