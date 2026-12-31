import { describe, expect, test } from "vitest";
import { diagnoseOrchidAmbiguity } from "../../src/lib/nlp/orchid";
import { parseClientThread } from "../../src/lib/nlp/thread-parser";
import { detectDivergentInterpretations } from "../../src/lib/nlp/clarify-gpt";
import { buildAdversarialDebateTrace } from "../../src/lib/nlp/debate";
import { formatChangeOrderHtml } from "../../src/lib/export/change-order-html";
import { runLocalHeuristicReview } from "../../src/lib/nlp/heuristic";
import { createProjectPure } from "../../src/lib/storage/db";
import realMlReport from "../../src/lib/demo/real-ml-report.json";
import sweClarTasks from "../../src/lib/demo/swe-clar-real.json";

describe("ScopeTrace v1.0 Research-Backed Features", () => {
  test("Orchid 4-class taxonomy identifies vagueness, lexical, and syntactic ambiguity", () => {
    const out = diagnoseOrchidAmbiguity(
      "Build a modern registration portal maybe for different users ASAP.",
    );
    const cats = new Set(out.map((o) => o.category));
    expect(cats.has("vagueness")).toBe(true);
    expect(cats.has("lexical")).toBe(true);
    expect(cats.has("syntactic")).toBe(true);
  });

  test("WhatsApp thread parser splits timestamped multi-turn messages", () => {
    const raw =
      "[10:14] Client: Build a workshop site.\n[10:15] Me: Any payments?\n[10:16] Client: No payments.";
    const msgs = parseClientThread(raw);
    expect(msgs).toHaveLength(3);
    expect(msgs[0].role).toBe("client");
    expect(msgs[1].role).toBe("freelancer");
    expect(msgs[2].text).toBe("No payments.");
  });

  test("ClarifyGPT 2-path detector surfaces effort swing for ambiguous requests", () => {
    const pairs = detectDivergentInterpretations(
      "Build a workshop site with online registration. Launch soon.",
    );
    expect(pairs.length).toBeGreaterThanOrEqual(1);
    expect(pairs[0].pathB.maxHours).toBeGreaterThan(pairs[0].pathA.maxHours);
  });

  test("Adversarial debate trace returns all 3 roles with recency-bias isolation", () => {
    const trace = buildAdversarialDebateTrace(
      {
        decisionId: "d1",
        conflict: true,
        severity: "critical",
        priorEvidence: "Staff approve each place.",
        replyEvidence: "Seat confirmed immediately.",
        replyMessageId: "m2",
        changedDimensions: ["actor", "timing"],
        explanation: "Actor and timing shifted.",
        possibleImpacts: ["Capacity checks"],
        followUpQuestion: "Instant or staff approval?",
        draftClientReply: "Quote separately?",
      },
      1,
    );
    expect(trace.map((t) => t.role)).toEqual([
      "Builder Advocate",
      "Client-Expectation Skeptic",
      "Scope Judge",
    ]);
  });

  test("Zero-login HTML Change-Order exporter escapes XSS payloads", async () => {
    const init = runLocalHeuristicReview({
      mode: "initial",
      baseVersion: 0,
      messages: [{ id: "m1", text: "Build site." }],
      priorDecisions: [],
      engineMode: "local_only",
      modelVariant: "fast",
      piiRedactedCount: 0,
    });
    const proj = await createProjectPure(
      "<script>alert(1)</script>Site",
      "Web",
      [{ id: "m1", text: "Build site." }],
      init,
    );
    const html = formatChangeOrderHtml(
      proj,
      {
        decisionId: "d1",
        conflict: true,
        severity: "high",
        priorEvidence: "<b>Old</b>",
        replyEvidence: "<img src=x onerror=alert(1)>",
        replyMessageId: "m2",
        changedDimensions: ["actor"],
        explanation: "Changed.",
        possibleImpacts: ["Impact"],
        followUpQuestion: null,
        draftClientReply: null,
      },
      "Reply safely",
      10,
      20,
    );
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Internal est. +10–20 hrs");
  });

  test("Real public datasets & CV ML metrics meet international benchmark bar", () => {
    expect(realMlReport.corpora.promiseDedupRows).toBeGreaterThanOrEqual(900);
    expect(realMlReport.corpora.secreqDedupRows).toBeGreaterThanOrEqual(400);
    const bestFr = realMlReport.tasks.frVsNfr.models.reduce((a, b) =>
      a.macroF1 >= b.macroF1 ? a : b,
    );
    expect(bestFr.macroF1).toBeGreaterThanOrEqual(0.85);
    expect(bestFr.rocAuc).toBeGreaterThanOrEqual(0.92);
    expect(sweClarTasks.length).toBeGreaterThanOrEqual(10);
  });
});
