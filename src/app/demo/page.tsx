"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import pairs from "../../../tests/fixtures/scope-pairs.json";
import { runLocalHeuristicReview as review } from "@/lib/nlp/heuristic";
import { createProjectPure, saveProject } from "@/lib/storage/db";
import { ROUND1_EXAMPLE } from "@/lib/demo/scenarios";

function evaluate(request: string, reply: string) {
  const messages = [{ id: "m1", text: request }];
  const options = { engineMode: "local_only", modelVariant: "accurate", piiRedactedCount: 0 } as const;
  const initial = review({ ...options, mode: "initial", baseVersion: 0, messages, priorDecisions: [] });
  const priorDecisions = initial.findings.flatMap(f => f.status === "confirmed" && f.source ? [{
    id: f.id, kind: f.kind, status: f.status, quote: f.source.quote, messageId: f.source.messageId,
    value: f.value ?? f.source.quote, triple: f.triple, locked: true,
  }] : []);
  const result = review({ ...options, mode: "followup", baseVersion: 1,
    messages: [...messages, { id: "m2", text: reply }], priorDecisions });
  return { initial, result, change: result.conflicts.find(c => c.conflict) };
}

const workshop = "Build a workshop website. Staff approve registrations. No payments. Launch on 15 March.";
const examples = [ROUND1_EXAMPLE.changeRequest, pairs[0].reply, pairs[1].reply];
const rows = pairs.map(pair => ({ ...pair, detected: !!evaluate(pair.request, pair.reply).change }));
const positives = rows.filter(r => r.expected.conflict);

export default function Demo() {
  const router = useRouter();
  const [reply, setReply] = useState(examples[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { initial, result, change } = evaluate(workshop, reply.trim());

  async function openProject() {
    setBusy(true);
    try {
      const project = await createProjectPure("Workshop demo", "Workshop registration", [{id:"m1", text:workshop}], initial);
      project.localOnly = true;
      const key = "scopetrace-pending-reply-" + project.id;
      sessionStorage.setItem(key, JSON.stringify({ replyText: reply.trim(), baseVersion: 1, review: result }));
      try { await saveProject(project); } catch (err) { sessionStorage.removeItem(key); throw err; }
      router.push("/projects/" + project.id + "/changes");
    } catch {
      setError("Could not save this demo. Check browser storage and try again.");
      setBusy(false);
    }
  }

  return <main className="mx-auto w-full max-w-5xl space-y-6 px-5 py-7">
    <nav className="flex justify-between text-sm font-semibold"><Link href="/">← ScopeTrace</Link><Link href="/projects">My projects →</Link></nav>
    <section className="rounded-lg bg-[#103c34] p-7 sm:p-10">
      <p className="text-xs tracking-widest text-[#ccfa98]">LIVE DEMO · LOCAL RULES</p>
      <h1 className="mt-4 text-[#fff9ed]">When does a request become a booking?</h1>
      <p className="mt-3 text-sm text-[#deeee5]">Compare the client’s wording with the agreed work. Try another reply to see what changes.</p>
    </section>
    <div className="grid gap-5 md:grid-cols-2">
      <section className="rounded-lg border border-[var(--border)] bg-white p-6">
        <h2 className="text-2xl">Agreed brief · v1</h2>
        <p className="mt-4 leading-7">Build a workshop website. <mark className="bg-[#dcf4bc]">Staff approve registrations.</mark> No payments. Launch on 15 March.</p>
        <label className="mt-6 block font-semibold" htmlFor="reply">Client reply</label>
        <textarea id="reply" rows={3} maxLength={1500} className="mt-2 w-full border border-[var(--border-strong)] p-3" value={reply} onChange={e=>setReply(e.target.value)}/>
        <div className="mt-3 flex flex-wrap gap-2">{examples.map((text,i)=><button key={text} aria-pressed={reply===text} className="rounded-full border border-[var(--border)] px-3 py-2 text-xs aria-pressed:bg-[#104c40] aria-pressed:text-white" onClick={()=>setReply(text)}>{["Wording change","Staff approval","Instant booking"][i]}</button>)}</div>
      </section>
      <section aria-live="polite" className="rounded-lg border border-[var(--border)] bg-white p-6">
        {!reply.trim() ? <h2>Enter a reply to compare</h2> : change ? <>
          <h2 className="text-2xl text-[var(--rust)]">Possible scope change</h2>
          <p className="my-3 text-sm">{change.explanation}</p>
          <ul className="list-disc space-y-2 pl-4 text-sm">{change.possibleImpacts.map(item=><li key={item}>{item}</li>)}</ul>
          <p className="mt-4 rounded-md bg-[#fff0dc] p-4 text-sm font-medium">{change.followUpQuestion}</p>
        </> : <><h2 className="text-2xl">No conflict detected</h2><p className="mt-3">Check the reply yourself before accepting. Local rules can miss changes.</p></>}
        <button disabled={busy || !reply.trim()} className="mt-5 rounded-md bg-[#104c40] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50" onClick={openProject}>Save demo &amp; review changes →</button>
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
    <section className="rounded-lg border border-[var(--border)] bg-white p-6">
      <h2 className="text-2xl">Local benchmark</h2>
      <p className="my-3 text-sm">{positives.filter(r=>r.detected).length}/{positives.length} conflicts detected · {rows.filter(r=>r.detected && !r.expected.conflict).length} false alarms · {rows.length} fictional exchanges</p>
      <p className="mb-4 text-xs text-[var(--text-muted)]">These examples helped shape the local rules, so the counts above measure regression coverage only. Live Gemini comparison results (6/6 conflicts, 0/6 false alarms, 0 bad quotes on the specialised adapter) are recorded separately in our evaluation report.</p>
      {rows.map(r=><details key={r.id} className="border-t border-[var(--border)] py-3 text-sm">
        <summary className="cursor-pointer">{r.id} · {r.domain} — {r.detected ? "Flagged" : "No flag"} {r.detected!==r.expected.conflict && "(mismatch)"}</summary>
        <p className="mt-2">{r.request}</p><p className="my-2 italic">“{r.reply}”</p><strong>Expected {r.expected.conflict?"conflict":"compatible"}</strong>
      </details>)}
    </section>
  </main>;
}
