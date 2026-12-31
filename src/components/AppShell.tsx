"use client";

import React from "react";
import Link from "next/link";
import { FileText, FolderOpen, GitCompareArrows, HelpCircle, Home } from "lucide-react";

interface AppShellProps {
  projectId?: string;
  projectName?: string;
  version?: number;
  active: "projects" | "brief" | "questions" | "changes";
  children: React.ReactNode;
}

/**
 * Clean 2D navigation shell shared by the 4 app pages.
 * Imports zero Three.js / 3D code so app pages stay fast and lightweight.
 */
export function AppShell({
  projectId,
  projectName,
  version,
  active,
  children,
}: AppShellProps) {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface)] text-[var(--text-primary)]">
      <header className="no-print sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface-elevated)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-md focus-visible:outline-2"
              aria-label="ScopeTrace home"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-[#f7f2e8] font-serif text-sm font-semibold">
                S
              </span>
              <span className="font-serif text-xl font-semibold tracking-tight text-[var(--accent)]">
                ScopeTrace
              </span>
            </Link>
            {projectName && (
              <div className="hidden sm:flex items-center gap-2 text-xs text-[var(--text-muted)] min-w-0">
                <span aria-hidden="true">/</span>
                <span className="truncate font-medium text-[var(--text-primary)] max-w-[200px]">
                  {projectName}
                </span>
                {typeof version === "number" && (
                  <span className="rounded border border-[var(--border-strong)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
                    v{version}
                  </span>
                )}
              </div>
            )}
          </div>

          <nav
            aria-label="ScopeTrace pages"
            className="flex flex-wrap items-center gap-1"
          >
            <NavLink href="/" label="Home" icon={Home} active={false} />
            <NavLink
              href="/projects"
              label="Projects"
              icon={FolderOpen}
              active={active === "projects"}
            />
            {projectId && (
              <>
                <NavLink
                  href={`/projects/${projectId}/brief`}
                  label="Brief"
                  icon={FileText}
                  active={active === "brief"}
                />
                <NavLink
                  href={`/projects/${projectId}/questions`}
                  label="Questions"
                  icon={HelpCircle}
                  active={active === "questions"}
                />
                <NavLink
                  href={`/projects/${projectId}/changes`}
                  label="Changes"
                  icon={GitCompareArrows}
                  active={active === "changes"}
                />
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}

function NavLink({
  href,
  label,
  icon: Icon,
  active,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
        active
          ? "bg-[var(--accent)] text-[#f7f2e8]"
          : "text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]"
      }`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {label}
    </Link>
  );
}
