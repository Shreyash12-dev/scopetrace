"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  GREYBOX_ROOMS,
  STORY_SCENES,
  type RoomId,
} from "./greybox-data";

// Strictly client-only dynamic import so 3D code loads ONLY on "/"
const ScopeTraceGreybox3D = dynamic(() => import("./ScopeTraceGreybox3D"), {
  ssr: false,
  loading: () => <GreyboxStillFallback label="Loading greybox 3D scene..." />,
});

class WebGLErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <GreyboxStillFallback label="3D preview unavailable on this device — showing static greybox." />
      );
    }
    return this.props.children;
  }
}

function GreyboxStillFallback({ label }: { label: string }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#f1ebde] p-6 text-center">
      <svg
        viewBox="0 0 360 190"
        className="w-full max-w-sm"
        role="img"
        aria-label="Paper-craft house illustration showing Confirmed, Unclear, and Missing rooms"
      >
        <ellipse cx="180" cy="158" rx="155" ry="22" fill="#d8c9ae" />
        {/* Solid deep-green Confirmed room */}
        <rect x="65" y="88" width="70" height="62" fill="#1d4737" stroke="#143327" />
        <text x="100" y="122" textAnchor="middle" fontSize="9" fill="#f7f2e8">
          Confirmed
        </text>
        {/* Foggy rust-vellum Unclear room */}
        <rect
          x="145"
          y="88"
          width="70"
          height="62"
          fill="#df9a76"
          fillOpacity="0.48"
          stroke="#b44d2a"
        />
        <text x="180" y="122" textAnchor="middle" fontSize="9" fill="#231f1b">
          Unclear
        </text>
        {/* Empty wireframe Missing room */}
        <rect
          x="225"
          y="88"
          width="70"
          height="62"
          fill="none"
          stroke="#5d554a"
          strokeDasharray="4 3"
        />
        <text x="260" y="122" textAnchor="middle" fontSize="9" fill="#231f1b">
          Missing
        </text>
        {/* Added rust floor */}
        <rect
          x="65"
          y="48"
          width="230"
          height="32"
          fill="#b44d2a"
          stroke="#933a1d"
        />
        <text x="180" y="68" textAnchor="middle" fontSize="9" fill="#f7f2e8">
          New request adds a floor (example)
        </text>
        {/* Roof */}
        <polygon points="55,48 180,14 305,48" fill="#494035" stroke="#231f1b" />
      </svg>
      <p className="mt-3 text-xs text-[#5d554a]">{label}</p>
    </div>
  );
}

export function LandingStory() {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef(0);

  const [sceneIdx, setSceneIdx] = useState(0);
  const [selectedRoom, setSelectedRoom] = useState<RoomId | null>("confirmed");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [webglLost, setWebglLost] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (reducedMotion) return;
    const onScroll = () => {
      const el = scrollContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const total = Math.max(1, el.offsetHeight - window.innerHeight);
      const raw = Math.max(0, Math.min(1, -rect.top / total));
      progressRef.current = raw;
      const found = STORY_SCENES.findIndex(
        (s) => raw >= s.range[0] && raw <= s.range[1],
      );
      if (found !== -1) setSceneIdx(found);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [reducedMotion]);

  function jumpToScene(index: number) {
    setSceneIdx(index);
    const target = STORY_SCENES[index];
    const mid = (target.range[0] + target.range[1]) / 2;
    progressRef.current = mid;

    if (!reducedMotion && scrollContainerRef.current) {
      const el = scrollContainerRef.current;
      const total = Math.max(1, el.offsetHeight - window.innerHeight);
      window.scrollTo({
        top: el.offsetTop + mid * total,
        behavior: "smooth",
      });
    }
  }

  const activeScene = STORY_SCENES[sceneIdx] ?? STORY_SCENES[0];
  const activeRoom =
    GREYBOX_ROOMS.find((r) => r.id === selectedRoom) ?? GREYBOX_ROOMS[0];

  return (
    <div className="trace-home min-h-screen bg-[var(--surface)] text-[var(--text-primary)]">
      {/* Skip-to-app link + minimal landing header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface-elevated)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--accent)] font-serif text-sm font-semibold text-[#f7f2e8]">
              S
            </span>
            <span className="font-serif text-xl font-semibold text-[var(--accent)]">
              ScopeTrace
            </span>
            <span className="hidden sm:inline rounded border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              Scope review
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/projects"
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] underline-offset-4 hover:underline"
            >
              Skip to app
            </Link>
            <Link
              href="/projects"
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[#f7f2e8] hover:bg-[var(--accent-hover)]"
            >
              Open ScopeTrace
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>
      <section className="trace-intro">
        <div className="trace-wrap">
          <div>
            <span className="trace-kicker">01 &nbsp; / &nbsp; PROJECT SCOPING</span>
            <h1>Clear briefs.<br/><em>Fewer surprises.</em></h1>
            <p>Turn client messages into a checklist, trace every decision to its source and catch extra work before you quote.</p>
            <div className="trace-actions">
              <Link href="/projects">Start a brief <ArrowRight size={18}/></Link>
              <Link href="/demo">Try the live demo →</Link>
              <a href="#walkthrough">3D tour ↓</a>
            </div>
          </div>
          <div className="trace-stage" aria-hidden="true" onPointerMove={e=>{
            const el=e.currentTarget, rect=el.getBoundingClientRect();
            el.style.setProperty("--ry", ((e.clientX-rect.left)/rect.width*26-13)+"deg");
            el.style.setProperty("--rx", (13-(e.clientY-rect.top)/rect.height*20)+"deg");
          }} onPointerLeave={e=>{e.currentTarget.style.removeProperty("--rx");e.currentTarget.style.removeProperty("--ry")}}>
            <div className="trace-stack">
              <div className="trace-paper">
                <small>S / T &nbsp; &nbsp; PROJECT BRIEF &nbsp; &nbsp; &nbsp; V.02</small>
                <strong>Workshop site</strong>
                <div>✓ &nbsp; Online registration</div>
                <div>✓ &nbsp; Staff approval</div>
                <div>✓ &nbsp; Launch on 15 March</div>
                <div>− &nbsp; Payments excluded</div>
              </div>
              <div className="trace-note"><small>↗ &nbsp; CLIENT REPLY</small>“Can we confirm seats instantly?”</div>
              <div className="trace-flag">↳ &nbsp; Quote separately</div>
            </div>
          </div>
        </div>
      </section>

      {/* Scroll-driven story container (reversible on scroll up/down) */}
      <div
        id="walkthrough" ref={scrollContainerRef}
        className={reducedMotion ? "py-8" : "relative h-[460vh]"}
      >
        <div
          className={
            reducedMotion
              ? "mx-auto max-w-6xl px-4 sm:px-6"
              : "sticky top-[57px] mx-auto flex min-h-[calc(100vh-57px)] max-w-6xl items-center px-4 sm:px-6 py-6"
          }
        >
          <div className="grid w-full grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-6 items-center">
            {/* Left: Greybox 3D Canvas (or still fallback if reduced motion / no WebGL) */}
            <div className="space-y-3 min-w-0">
              <div className="aspect-[16/10] w-full overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[#f1ebde]">
                {reducedMotion || webglLost ? (
                  <GreyboxStillFallback
                    label={
                      reducedMotion
                        ? "Reduced motion enabled — static paper-craft illustration shown."
                        : "3D graphics context was reset — showing static paper-craft illustration."
                    }
                  />
                ) : (
                  <WebGLErrorBoundary>
                    <ScopeTraceGreybox3D
                      progressRef={progressRef}
                      selectedRoom={selectedRoom}
                      onSelectRoom={setSelectedRoom}
                      onContextLost={() => setWebglLost(true)}
                    />
                  </WebGLErrorBoundary>
                )}
              </div>

              {/* Scene jumper pills so every greybox scene is easy to inspect */}
              <div className="flex flex-wrap items-center gap-1.5">
                {STORY_SCENES.map((s) => (
                  <button
                    key={s.index}
                    type="button"
                    onClick={() => jumpToScene(s.index)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      sceneIdx === s.index
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[#f7f2e8]"
                        : "border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Scene {s.index + 1}
                  </button>
                ))}
              </div>
            </div>

            {/* Right: Short product text + Clickable Room Inspector */}
            <div className="space-y-5 min-w-0">
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--rust)]">
                  {activeScene.kicker}
                </p>
                <h2 className="text-3xl sm:text-4xl font-semibold leading-tight text-[var(--accent)]">
                  {activeScene.title}
                </h2>
                <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                  {activeScene.body}
                </p>
                <p className="rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">
                  {activeScene.exampleNote}
                </p>
              </div>

              {/* Room selector (mirrors clicking rooms on the 3D house!) */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Room preview (example)
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Click a 3D room or tab
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {GREYBOX_ROOMS.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => setSelectedRoom(room.id)}
                      className={`rounded border px-2.5 py-1 text-xs font-medium ${
                        selectedRoom === room.id
                          ? room.id === "confirmed"
                            ? "border-[var(--confirmed-fg)] bg-[var(--confirmed-bg)] text-[var(--confirmed-fg)]"
                            : room.id === "unclear"
                              ? "border-[var(--unclear-fg)] bg-[var(--unclear-bg)] text-[var(--unclear-fg)]"
                              : "border-[var(--missing-fg)] bg-[var(--missing-bg)] text-[var(--missing-fg)]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]"
                      }`}
                    >
                      {room.label}
                    </button>
                  ))}
                </div>

                <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {activeRoom.label}: {activeRoom.title}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {activeRoom.appearance}
                    </span>
                  </div>
                  {activeRoom.quote ? (
                    <p className="font-mono text-[var(--text-primary)]">
                      Quote: &ldquo;{activeRoom.quote}&rdquo;
                    </p>
                  ) : (
                    <p className="italic text-[var(--text-muted)]">
                      No quote in the client message.
                    </p>
                  )}
                  {activeRoom.question && (
                    <p className="text-[var(--rust)] font-medium">
                      Question: {activeRoom.question}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/projects"
                  className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[#f7f2e8] hover:bg-[var(--accent-hover)]"
                >
                  Open ScopeTrace
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <span className="text-xs text-[var(--text-muted)]">
                  Scroll down to advance · Scroll up to reverse
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
