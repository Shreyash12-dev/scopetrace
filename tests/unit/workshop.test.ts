import { expect, test } from "vitest";
import { ROUND1_EXAMPLE } from "../../src/lib/demo/scenarios";
import { runLocalHeuristicReview } from "../../src/lib/nlp/heuristic";
import { buildEditableBriefFromReview } from "../../src/lib/storage/db";
import { ReviewRequestSchema } from "../../src/lib/contracts";

test("the workshop reply resolves the date and seat decision but keeps acceptance criteria open", () => {
  const review = runLocalHeuristicReview(ReviewRequestSchema.parse({
    mode: "followup", baseVersion: 1, engineMode: "local_only",
    messages: [
      { id: "m1", text: ROUND1_EXAMPLE.initialRequest },
      { id: "m2", text: ROUND1_EXAMPLE.replies.join(" ") },
    ],
  }));
  const brief = buildEditableBriefFromReview("Workshop", review);
  const items = brief.deliverables.map(d => d.text).join(" ");
  expect(items).toContain("Staff will confirm each place");
  expect(items).toContain("15 March");
  expect(brief.deliverables.some(d => d.quote === ROUND1_EXAMPLE.replies[1])).toBe(true);
  expect(items).toContain("Email us the registration details");
  expect(items).not.toMatch(/payments|we need it soon/i);
  expect(brief.exclusions.some(e => e.quote === "No payments.")).toBe(true);
  expect(brief.openFields.some(f => f.label === "Acceptance criteria")).toBe(true);
  expect(brief.openFields.some(f => f.label === "Launch / delivery date")).toBe(false);
  expect(new Set(brief.questions.map(q => q.id)).size).toBe(brief.questions.length);
});
