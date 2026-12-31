import { describe, expect, test } from "vitest";
import scopePairs from "../fixtures/scope-pairs.json";
import type { ScopePairCase } from "../../src/lib/contracts";
import { findQuoteSpan, segmentClauses } from "../../src/lib/nlp/clauses";
import { redactPii, restorePii } from "../../src/lib/nlp/privacy";
import { runLocalHeuristicReview } from "../../src/lib/nlp/heuristic";
import { resolveEnsembleAgreement } from "../../src/lib/server/diff";
import { verifyModelOutput } from "../../src/lib/server/verify";
import { inferSemanticTriple } from "../../src/lib/nlp/signals";
import {
  commitNewVersionPure,
  createProjectPure,
  formatChecklistAsCsv,
  formatQuestionsForChat,
  StaleVersionError,
} from "../../src/lib/storage/db";

describe("Local NLP & Privacy Firewall", () => {
  test("segmentClauses preserves exact character offsets", () => {
    const text = "Build a workshop site. No payments. Launch soon.";
    const clauses = segmentClauses("m1", text);
    expect(clauses.length).toBe(3);
    for (const c of clauses) {
      expect(text.slice(c.charStart, c.charEnd)).toBe(c.text);
    }
  });

  test("redactPii masks email, phone, secret, url and restores identically", () => {
    const text =
      "Email me at priya@example.com or +91 98765 43210. Key AIzaSyFakeKey12345678901234567. Ref: https://example.org/spec";
    const red = redactPii(text, {
      email: true,
      phone: true,
      secret: true,
      url: true,
      currency: false,
    });
    expect(red.redactedText).not.toContain("priya@example.com");
    expect(red.redactedText).not.toContain("AIzaSyFakeKey");
    expect(red.redactedText).not.toContain("https://example.org/spec");
    expect(restorePii(red.redactedText, red.entries)).toBe(text);
  });

  test("findQuoteSpan matches exact and whitespace-normalized substrings", () => {
    const src = "Build a workshop site.\nNo payments.";
    expect(findQuoteSpan(src, "No payments.")?.exact).toBe(true);
    expect(findQuoteSpan(src, "Build  a   workshop")?.exact).toBe(false);
    expect(findQuoteSpan(src, "Add Stripe checkout")).toBeNull();
  });
});

describe("Zero-Hallucination Verification Firewall", () => {
  test("rejects invented quotes and unknown decisionIds", () => {
    const verified = verifyModelOutput(
      {
        findings: [
          {
            id: "d1",
            status: "confirmed",
            kind: "deliverable",
            value: "Workshop site",
            source: { messageId: "m1", quote: "Build a workshop site." },
          },
          {
            id: "d2",
            status: "confirmed",
            kind: "deliverable",
            value: "Invented Stripe checkout",
            source: { messageId: "m1", quote: "Add Stripe payments today" },
          },
        ],
        questions: [
          { decisionId: "d1", text: "Valid question?" },
          { decisionId: "ghost-999", text: "Invalid target?" },
        ],
      },
      [{ id: "m1", text: "Build a workshop site. No payments. Launch soon." }],
      [],
    );

    expect(verified.findings).toHaveLength(1);
    expect(verified.rejectedQuoteCount).toBe(1);
    expect(verified.questions).toHaveLength(1);
    expect(verified.rejectedDecisionIdCount).toBe(1);
  });

  test("expands partial quote inside negated sentence to protect exclusion", () => {
    const verified = verifyModelOutput(
      {
        findings: [
          {
            id: "d1",
            status: "confirmed",
            kind: "deliverable",
            value: "Payments",
            source: { messageId: "m1", quote: "payments" },
          },
        ],
        questions: [],
      },
      [{ id: "m1", text: "Build a workshop site. No payments." }],
      [],
    );

    expect(verified.negatedQuoteGuardCount).toBe(1);
    expect(verified.findings[0].kind).toBe("exclusion");
    expect(verified.findings[0].source?.quote).toBe("No payments.");
    expect(verified.findings[0].triple?.polarity).toBe("excluded");
    expect(verified.checklistIds).toEqual([]);
  });

  test("downgrades vague date 'soon' from confirmed to unclear", () => {
    const verified = verifyModelOutput(
      {
        findings: [
          {
            id: "d1",
            status: "confirmed",
            kind: "date",
            value: "soon",
            source: { messageId: "m1", quote: "Launch soon." },
          },
        ],
        questions: [],
      },
      [{ id: "m1", text: "Launch soon." }],
      [],
    );
    expect(verified.findings[0].status).toBe("unclear");
    expect(verified.findings[0].value).toBeNull();
  });
});

describe("Ensemble Agreement & Optimistic Version Lock", () => {
  test("escalates disagreements between engines to human review", () => {
    expect(resolveEnsembleAgreement("conflict", "compatible", "unavailable").agreement).toBe(
      "disagree_review",
    );
    expect(resolveEnsembleAgreement("conflict", "conflict", "conflict").agreement).toBe(
      "agree_conflict",
    );
    expect(resolveEnsembleAgreement("compatible", "compatible", "compatible").agreement).toBe(
      "agree_compatible",
    );
  });

  test("blocks stale baseVersion updates and preserves newer manual edits", async () => {
    const init = runLocalHeuristicReview({
      mode: "initial",
      baseVersion: 0,
      messages: [{ id: "m1", text: "Build a workshop site. No payments. Launch soon." }],
      priorDecisions: [],
      engineMode: "local_only",
      modelVariant: "fast",
      piiRedactedCount: 0,
    });
    const proj = await createProjectPure("Workshop", "Events", [{ id: "m1", text: "Build a workshop site. No payments. Launch soon." }], init);

    const v2 = await commitNewVersionPure(proj, {
      baseVersion: 1,
      messages: proj.versions[0].messages,
      review: proj.versions[0].review,
      brief: { ...proj.versions[0].brief, summary: "Manual edit saved in v2" },
      note: "Manual edit",
      approved: true,
      eventType: "manual_edit",
    });

    await expect(
      commitNewVersionPure(v2, {
        baseVersion: 1, // stale!
        messages: proj.versions[0].messages,
        review: proj.versions[0].review,
        brief: proj.versions[0].brief,
        note: "Stale overwrite",
        approved: true,
        eventType: "change_accepted",
      }),
    ).rejects.toBeInstanceOf(StaleVersionError);

    expect(v2.versions[v2.versions.length - 1].brief.summary).toBe("Manual edit saved in v2");
    expect(formatQuestionsForChat(v2.versions[0].brief.questions)).toContain("1.");
    expect(formatChecklistAsCsv(v2.versions[0].brief)).toContain("Type,Status,Item,Source Quote");
  });
});

describe("12-case scope-pairs.json Benchmark (Local Rules)", () => {
  test("catches 6/6 conflicts with <=1 false alarm, 0 invented quotes, and preserves exclusions", () => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let inventedQuotes = 0;
    let exclusionsKept = 0;
    let exclusionsTotal = 0;

    for (const c of scopePairs as ScopePairCase[]) {
      const init = runLocalHeuristicReview({
        mode: "initial",
        baseVersion: 0,
        messages: [{ id: "m1", text: c.request }],
        priorDecisions: [],
        engineMode: "local_only",
        modelVariant: "fast",
        piiRedactedCount: 0,
      });

      for (const f of init.findings) {
        if (f.status !== "missing" && f.source?.quote && !c.request.includes(f.source.quote)) {
          inventedQuotes += 1;
        }
      }

      if (c.expected.initialExclusion) {
        exclusionsTotal += 1;
        const kept = init.findings.some(
          (f) =>
            (f.kind === "exclusion" || f.triple?.polarity === "excluded") &&
            f.source?.quote &&
            c.request.includes(f.source.quote),
        );
        if (kept) exclusionsKept += 1;
      }

      const priorDecisions = init.findings
        .filter((f) => f.status === "confirmed" && f.source?.quote)
        .map((f) => ({
          id: f.id,
          kind: f.kind,
          value: f.value ?? f.source!.quote,
          quote: f.source!.quote,
          messageId: "m1",
          status: "confirmed" as const,
          triple: f.triple ?? inferSemanticTriple(f.source!.quote),
          locked: true,
        }));

      const follow = runLocalHeuristicReview({
        mode: "followup",
        baseVersion: 1,
        messages: [
          { id: "m1", text: c.request },
          { id: "m2", text: c.reply },
        ],
        priorDecisions,
        engineMode: "local_only",
        modelVariant: "fast",
        piiRedactedCount: 0,
      });

      const predictedConflict = follow.conflicts.some((cf) => cf.conflict);
      if (c.expected.conflict && predictedConflict) tp += 1;
      else if (c.expected.conflict && !predictedConflict) fn += 1;
      else if (!c.expected.conflict && predictedConflict) fp += 1;
    }

    expect(tp).toBe(6);
    expect(fn).toBe(0);
    expect(fp).toBeLessThanOrEqual(1);
    expect(inventedQuotes).toBe(0);
    expect(exclusionsKept).toBe(exclusionsTotal);
  });
});
