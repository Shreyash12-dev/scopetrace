import { setTimeout as wait } from "node:timers/promises";
import cases from "../tests/fixtures/scope-pairs.json" with { type: "json" };

const api = "http://127.0.0.1:" + Number(process.env.BENCHMARK_PORT || 3000) + "/api/";
const compare = process.argv.includes("--gemini");
const health = await (await fetch(api + "health")).json();
if (compare && !health.gemini.configured) {
  console.error("Gemini is unavailable. No comparison was run.");
  process.exit(1);
}

async function review(body) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(api + "review", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, modelVariant: "accurate" }),
    });
    if (response.status === 429 && attempt === 0) {
      await wait(61000);
      continue;
    }
    if (!response.ok) throw new Error("Review failed with HTTP " + response.status);
    return response.json();
  }
}

// Freeze the same local decisions for both prompts to isolate follow-up detection.
const modes = compare ? ["gemini_baseline", "hybrid"] : ["local_only"];
const cache = new Map();
const results = [];
for (const item of cases) {
  const first = { id: "m1", text: item.request };
  if (!cache.has(item.request)) {
    const initial = await review({ mode: "initial", engineMode: "local_only",
      messages: [first], baseVersion: 0, priorDecisions: [] });
    cache.set(item.request, initial.findings.filter(f => f.status === "confirmed" && f.source)
      .map(f => ({ id: f.id, kind: f.kind, value: f.value ?? f.source.quote,
        quote: f.source.quote, messageId: first.id, triple: f.triple, locked: true })));
  }
  for (const engineMode of modes) {
    const result = await review({ mode: "followup", engineMode, baseVersion: 1,
      messages: [first, {id:"m2", text:item.reply}], priorDecisions: cache.get(item.request) });
    if (compare && (result.meta.engine !== "gemini" || result.meta.model !== health.gemini.model)) {
      throw new Error("Unexpected engine or model. Comparison incomplete.");
    }
    results.push({ id:item.id, engineMode, model:result.meta.model, expected:item.expected.conflict,
      detected:result.conflicts.some(c => c.conflict), latencyMs:result.meta.latencyMs });
  }
}
const scores = modes.map(engineMode => {
  const rows = results.filter(r => r.engineMode === engineMode);
  return { engineMode, caught:rows.filter(r => r.expected && r.detected).length,
    missed:rows.filter(r => r.expected && !r.detected).length,
    falseAlarms:rows.filter(r => !r.expected && r.detected).length };
});
console.log(JSON.stringify({ scores, results }, null, 2));
