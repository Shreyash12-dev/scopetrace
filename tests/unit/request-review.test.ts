import { afterEach, expect, test, vi } from "vitest";
import { requestReview } from "../../src/lib/request-review";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("returns 400 JSON on malformed request body without calling fetch", async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
  const res = await requestReview({ method: "POST", body: "{not valid json" });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: expect.stringContaining("Invalid") });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("returns 400 JSON on non-object JSON payload", async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
  const res = await requestReview({ method: "POST", body: "null" });
  expect(res.status).toBe(400);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("local_only runs client heuristic review without calling fetch", async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
  const res = await requestReview({
    method: "POST",
    body: JSON.stringify({
      mode: "initial",
      baseVersion: 0,
      engineMode: "local_only",
      messages: [{ id: "m1", text: "Build a workshop site. No payments. Launch soon." }],
      priorDecisions: [],
    }),
  });
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.meta?.engine).toBe("local_heuristic");
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("local_only honours a pre-aborted AbortSignal", async () => {
  await expect(
    requestReview({
      method: "POST",
      signal: AbortSignal.abort(),
      body: JSON.stringify({ mode: "initial", engineMode: "local_only" }),
    }),
  ).rejects.toThrow();
});

test("local_only rejects invalid schema with 400", async () => {
  const res = await requestReview({
    method: "POST",
    body: JSON.stringify({ mode: "initial", engineMode: "local_only", messages: [] }),
  });
  expect(res.status).toBe(400);
});

test("hybrid delegates to /api/review via fetch", async () => {
  const fetchSpy = vi.fn().mockResolvedValue(Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetchSpy);
  const opts = {
    method: "POST",
    body: JSON.stringify({ mode: "initial", engineMode: "hybrid" }),
  };
  const res = await requestReview(opts);
  expect(res.status).toBe(200);
  expect(fetchSpy).toHaveBeenCalledWith("/api/review", opts);
});
