"use client";

import React from "react";
import type { ClientMessage, Finding } from "@/lib/contracts";
import { findQuoteSpan } from "@/lib/nlp/clauses";

interface SourceHighlightPaneProps {
  messages: ClientMessage[];
  findings: Finding[];
  activeFindingId: string | null;
  onSelectFinding: (id: string) => void;
}

interface HighlightSpan {
  findingId: string;
  start: number;
  end: number;
  status: Finding["status"];
  kind: Finding["kind"];
}

function getHighlightStyle(span: HighlightSpan, isActive: boolean): string {
  const base = "cursor-pointer rounded px-0.5 transition-colors border-b-2 ";
  if (isActive) {
    return base + "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)] font-medium ring-1 ring-[var(--accent)]";
  }
  if (span.kind === "exclusion") {
    return base + "bg-[var(--exclusion-bg)] border-[var(--exclusion-fg)]/60 hover:bg-[var(--exclusion-bd)]/50";
  }
  if (span.status === "confirmed") {
    return base + "bg-[var(--confirmed-bg)] border-[var(--confirmed-fg)]/50 hover:bg-[var(--confirmed-bd)]/50";
  }
  if (span.status === "unclear") {
    return base + "bg-[var(--unclear-bg)] border-[var(--unclear-fg)]/60 hover:bg-[var(--unclear-bd)]/50";
  }
  return base + "bg-[var(--missing-bg)] border-[var(--missing-fg)]/40";
}

function renderAnnotatedText(
  message: ClientMessage,
  findings: Finding[],
  activeFindingId: string | null,
  onSelectFinding: (id: string) => void,
): React.ReactNode {
  const spans: HighlightSpan[] = [];

  for (const f of findings) {
    if (!f.source || f.source.messageId !== message.id || !f.source.quote) continue;
    const start = f.source.charStart;
    const end = f.source.charEnd;
    if (typeof start === "number" && typeof end === "number" && end > start && end <= message.text.length) {
      spans.push({ findingId: f.id, start, end, status: f.status, kind: f.kind });
    } else {
      const located = findQuoteSpan(message.text, f.source.quote);
      if (located) {
        spans.push({
          findingId: f.id,
          start: located.charStart,
          end: located.charEnd,
          status: f.status,
          kind: f.kind,
        });
      }
    }
  }

  // Sort by start offset, prefer active or shorter non-overlapping spans
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  const nonOverlapping: HighlightSpan[] = [];
  for (const sp of spans) {
    const prev = nonOverlapping[nonOverlapping.length - 1];
    if (!prev || sp.start >= prev.end) {
      nonOverlapping.push(sp);
    } else if (sp.findingId === activeFindingId) {
      nonOverlapping[nonOverlapping.length - 1] = sp;
    }
  }

  if (nonOverlapping.length === 0) {
    return <span>{message.text}</span>;
  }

  const parts: React.ReactNode[] = [];
  let cursor = 0;

  for (const sp of nonOverlapping) {
    if (sp.start > cursor) {
      parts.push(
        <span key={`t-${cursor}`}>{message.text.slice(cursor, sp.start)}</span>,
      );
    }
    const isActive = sp.findingId === activeFindingId;
    parts.push(
      <button
        key={`h-${sp.findingId}-${sp.start}`}
        type="button"
        onClick={() => onSelectFinding(sp.findingId)}
        title={`Jump to ${sp.kind === "exclusion" ? "exclusion" : sp.status} (${sp.findingId})`}
        className={`inline text-left ${getHighlightStyle(sp, isActive)}`}
      >
        {message.text.slice(sp.start, sp.end)}
      </button>,
    );
    cursor = sp.end;
  }

  if (cursor < message.text.length) {
    parts.push(<span key={`t-end`}>{message.text.slice(cursor)}</span>);
  }

  return parts;
}

export function SourceHighlightPane({
  messages,
  findings,
  activeFindingId,
  onSelectFinding,
}: SourceHighlightPaneProps) {
  return (
    <div className="space-y-3">
      {messages.map((msg, idx) => (
        <div
          key={msg.id}
          className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)] mb-2">
            <span className="font-mono uppercase tracking-wide">
              {msg.id} · {idx === 0 ? "Original Request" : "Follow-up Reply"}
            </span>
            <span>Click any highlight to inspect</span>
          </div>
          <div className="text-sm leading-7 whitespace-pre-wrap break-words">
            {renderAnnotatedText(msg, findings, activeFindingId, onSelectFinding)}
          </div>
        </div>
      ))}

      <div className="flex flex-wrap gap-3 text-[11px] text-[var(--text-muted)] pt-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--confirmed-bg)] border border-[var(--confirmed-fg)]" />
          Confirmed
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--exclusion-bg)] border border-[var(--exclusion-fg)]" />
          Exclusion
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--unclear-bg)] border border-[var(--unclear-fg)]" />
          Unclear / Vague
        </span>
      </div>
    </div>
  );
}
