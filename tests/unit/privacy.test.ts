import { expect, test } from "vitest";
import { redactBatch, redactPii, restorePii } from "../../src/lib/nlp/privacy";

test("mask Indian phone numbers and entire URLs containing email addresses", () => {
  const text = "+91 98765 43210 or 98765-43210 https://example.com/a@b.com/private";
  const result = redactPii(text);
  expect(result.redactedText).toBe("[PHONE_1] or [PHONE_2] [URL_1]");
  expect(restorePii(result.redactedText, result.entries)).toBe(text);
});

test("preserve literal placeholders across client replies", () => {
  const texts = ["a@example.com", "[EMAIL_1] a@example.com"];
  const batch = redactBatch(texts);
  expect(batch.redactedTexts).toEqual(["[EMAIL_2]", "[EMAIL_1] [EMAIL_2]"]);
  expect(batch.redactedTexts.map(t => restorePii(t, batch.entries))).toEqual(texts);
  expect(redactPii(texts[1]).countsByCategory.email).toBe(1);
});
