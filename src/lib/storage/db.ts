import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  AuditEvent,
  BriefVersion,
  ChangeOrderCard,
  ClientMessage,
  EditableBriefFields,
  EvalReport,
  PriorDecision,
  ProjectRecord,
  ReviewResponse,
} from "../contracts";

interface ScopeTraceDB extends DBSchema {
  projects: {
    key: string;
    value: ProjectRecord;
    indexes: { "by-updated": string };
  };
  evalReports: {
    key: string;
    value: EvalReport;
    indexes: { "by-time": string };
  };
}

const DB_NAME = "scopetrace-db";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ScopeTraceDB>> | null = null;

function getDb(): Promise<IDBPDatabase<ScopeTraceDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ScopeTraceDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("projects")) {
          const store = db.createObjectStore("projects", { keyPath: "id" });
          store.createIndex("by-updated", "updatedAt");
        }
        if (!db.objectStoreNames.contains("evalReports")) {
          const evalStore = db.createObjectStore("evalReports", { keyPath: "id" });
          evalStore.createIndex("by-time", "timestamp");
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Deterministic SHA-256 content hash for immutable version snapshots.
 * Falls back cleanly in non-browser/test environments if crypto.subtle is unavailable.
 */
export async function computeVersionHash(payload: unknown): Promise<string> {
  const raw = JSON.stringify(payload);
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const buf = new TextEncoder().encode(raw);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, 12);
  }
  let h = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Converts a verified ReviewResponse into editable brief fields.
 * Confirmed deliverables populate the checklist; unresolved items are marked TBC.
 */
export function buildEditableBriefFromReview(
  title: string,
  review: ReviewResponse,
): EditableBriefFields {
  const checklistSet = new Set(review.checklistIds);
  for (const f of review.findings) {
    if (f.status === "confirmed" && ["date", "decision", "responsibility"].includes(f.kind)) {
      checklistSet.add(f.id);
    }
  }
  const deliverables = review.findings
    .filter((f) => f.status === "confirmed" && f.kind !== "exclusion" && checklistSet.has(f.id))
    .map((f) => ({
      id: f.id,
      text: f.value ?? f.source?.quote ?? "Confirmed deliverable",
      confirmed: true,
      quote: f.source?.quote,
      messageId: f.source?.messageId,
    }));

  const exclusions = review.findings
    .filter((f) => f.status === "confirmed" && f.kind === "exclusion")
    .map((f) => ({
      id: f.id,
      text: f.value ?? f.source?.quote ?? "Excluded item",
      quote: f.source?.quote,
      messageId: f.source?.messageId,
    }));

  const openFields = review.findings
    .filter((f) => f.status === "unclear" || f.status === "missing")
    .map((f) => ({
      id: f.id,
      label:
        f.kind === "date"
          ? "Launch / delivery date"
          : f.kind === "decision"
            ? "Key decision"
            : f.kind === "responsibility"
              ? "Content / asset owner"
              : f.kind === "acceptance_criteria"
                ? "Acceptance criteria"
                : `Clarify (${f.kind})`,
      value: f.status === "unclear" && f.source?.quote ? `To be confirmed (said: "${f.source.quote}")` : "To be confirmed",
      status: "tbc" as const,
    }));

  const questions = review.questions.map((q, idx) => ({
    id: q.id ?? `q${idx + 1}`,
    decisionId: q.decisionId,
    text: q.text,
    priority: q.priority ?? "medium",
    answered: false,
  }));

  return {
    title,
    summary:
      review.draftBriefSummary ??
      "Draft brief generated strictly from confirmed details. Unresolved items are marked To be confirmed.",
    deliverables,
    exclusions,
    openFields,
    questions,
  };
}

/**
 * Extracts locked prior decisions from a BriefVersion to ground follow-up reviews.
 */
export function extractPriorDecisions(version: BriefVersion): PriorDecision[] {
  return version.review.findings
    .filter((f) => f.status === "confirmed" && f.source?.quote)
    .map((f) => ({
      id: f.id,
      kind: f.kind,
      value: f.value ?? f.source!.quote,
      quote: f.source!.quote,
      messageId: f.source!.messageId,
      status: f.status,
      triple: f.triple,
      weight: f.weight,
      locked: version.approved,
    }));
}

export class StaleVersionError extends Error {
  public readonly expectedBaseVersion: number;
  public readonly currentVersion: number;

  constructor(expectedBaseVersion: number, currentVersion: number) {
    super(
      `Stale update blocked: based on v${expectedBaseVersion}, but current approved draft is v${currentVersion}. Review the diff against v${currentVersion} before saving.`,
    );
    this.name = "StaleVersionError";
    this.expectedBaseVersion = expectedBaseVersion;
    this.currentVersion = currentVersion;
  }
}

/**
 * Pure optimistic-concurrency version commit function (also directly unit-testable).
 * Refuses to overwrite a newer version if baseVersion !== project.currentVersion.
 */
export async function commitNewVersionPure(
  project: ProjectRecord,
  options: {
    baseVersion: number;
    messages: ClientMessage[];
    review: ReviewResponse;
    brief: EditableBriefFields;
    note: string;
    approved: boolean;
    eventType: AuditEvent["type"];
    eventDetail?: string;
  },
): Promise<ProjectRecord> {
  if (options.baseVersion !== project.currentVersion) {
    throw new StaleVersionError(options.baseVersion, project.currentVersion);
  }

  const nextVersionNumber = project.currentVersion + 1;
  const now = new Date().toISOString();
  const contentHash = await computeVersionHash({
    version: nextVersionNumber,
    messages: options.messages,
    brief: options.brief,
  });

  const nextVersion: BriefVersion = {
    version: nextVersionNumber,
    parentVersion: project.currentVersion,
    createdAt: now,
    contentHash,
    note: options.note,
    messages: options.messages,
    review: { ...options.review, baseVersion: nextVersionNumber },
    brief: options.brief,
    approved: options.approved,
  };

  const event: AuditEvent = {
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now,
    type: options.eventType,
    version: nextVersionNumber,
    summary: options.note,
    detail: options.eventDetail,
  };

  return {
    ...project,
    updatedAt: now,
    currentVersion: nextVersionNumber,
    versions: [...project.versions, nextVersion],
    auditLog: [event, ...project.auditLog],
  };
}

export async function createProjectPure(
  name: string,
  domain: string,
  messages: ClientMessage[],
  review: ReviewResponse,
): Promise<ProjectRecord> {
  const now = new Date().toISOString();
  const id = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const brief = buildEditableBriefFromReview(name, review);
  const contentHash = await computeVersionHash({ version: 1, messages, brief });

  const v1: BriefVersion = {
    version: 1,
    parentVersion: null,
    createdAt: now,
    contentHash,
    note: "Initial brief created from pasted request",
    messages,
    review: { ...review, baseVersion: 1 },
    brief,
    approved: true,
  };

  return {
    id,
    name,
    domain,
    createdAt: now,
    updatedAt: now,
    currentVersion: 1,
    versions: [v1],
    changeOrders: [],
    auditLog: [
      {
        id: `ev-${Date.now()}`,
        timestamp: now,
        type: "project_created",
        version: 1,
        summary: `Created project "${name}" (v1 saved locally)`,
      },
    ],
  };
}

export function recordChangeOrderPure(
  project: ProjectRecord,
  card: Omit<ChangeOrderCard, "id" | "createdAt">,
): ProjectRecord {
  const now = new Date().toISOString();
  const created: ChangeOrderCard = {
    ...card,
    id: `co-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now,
  };
  const event: AuditEvent = {
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now,
    type: "quote_separately",
    version: project.currentVersion,
    summary: `Queued separate quote: ${card.summary}`,
    detail: `v${project.currentVersion} remains unchanged.`,
  };
  return {
    ...project,
    updatedAt: now,
    changeOrders: [created, ...project.changeOrders],
    auditLog: [event, ...project.auditLog],
  };
}

export function formatBriefAsMarkdown(project: ProjectRecord, version?: BriefVersion): string {
  const v = version ?? project.versions[project.versions.length - 1];
  const b = v.brief;
  const lines: string[] = [
    `# ${b.title} (v${v.version})`,
    "",
    `**Domain:** ${project.domain}`,
    `**Version Hash:** \`${v.contentHash}\``,
    `**Readiness:** ${v.review.readiness?.score ?? 0}%${v.review.readiness?.blockedByCriticalConflict ? " (BLOCKED — Unresolved conflict)" : ""}`,
    "",
    "## Summary",
    b.summary,
    "",
    "## Confirmed Deliverables",
    ...(b.deliverables.length
      ? b.deliverables.map((d) => `- [ ] ${d.text}${d.quote ? ` *(Quote: "${d.quote}")*` : ""}`)
      : ["- To be confirmed"]),
    "",
    "## Confirmed Exclusions (Out of Scope)",
    ...(b.exclusions.length
      ? b.exclusions.map((e) => `- ~~${e.text}~~${e.quote ? ` *(Quote: "${e.quote}")*` : ""}`)
      : ["- None explicitly stated"]),
    "",
    "## Open / Unresolved Fields",
    ...(b.openFields.length
      ? b.openFields.map((o) => `- **${o.label}:** ${o.value}`)
      : ["- All fields confirmed"]),
    "",
    "## Questions for Client",
    ...(b.questions.length
      ? b.questions.map((q, i) => `${i + 1}. [${q.priority.toUpperCase()}] ${q.text}`)
      : ["- No open questions"]),
    "",
    "## Original Client Request",
    ...v.messages.map((m) => `> **${m.id}:** ${m.text}`),
  ];
  return lines.join("\n");
}

export function formatQuestionsForChat(questions: EditableBriefFields["questions"]): string {
  const open = questions.filter((q) => !q.answered);
  if (open.length === 0) return "Everything looks clear — no open questions right now!";
  return [
    "Thanks for sharing the request! Before I confirm the final scope and quote, could you clarify:",
    "",
    ...open.map((q, i) => `${i + 1}. ${q.text}`),
    "",
    "Once confirmed, I'll update the brief and checklist.",
  ].join("\n");
}

export function formatChecklistAsCsv(brief: EditableBriefFields): string {
  const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const rows = [
    ["Type", "Status", "Item", "Source Quote"].join(","),
    ...brief.deliverables.map((d) =>
      [escape("Deliverable"), escape(d.confirmed ? "Confirmed" : "Draft"), escape(d.text), escape(d.quote ?? "")].join(","),
    ),
    ...brief.exclusions.map((e) =>
      [escape("Exclusion"), escape("Excluded"), escape(e.text), escape(e.quote ?? "")].join(","),
    ),
    ...brief.openFields.map((o) =>
      [escape("Open Field"), escape("To be confirmed"), escape(`${o.label}: ${o.value}`), escape("")].join(","),
    ),
  ];
  return rows.join("\n");
}

// IndexedDB CRUD wrappers
export async function listProjects(): Promise<ProjectRecord[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex("projects", "by-updated");
  return all.reverse();
}

export async function getProject(id: string): Promise<ProjectRecord | undefined> {
  const db = await getDb();
  return db.get("projects", id);
}

export async function saveProject(project: ProjectRecord): Promise<void> {
  const db = await getDb();
  await db.add("projects", project);
}

// Append only the new event and optional quote. Other tabs may have recorded
// events without advancing the brief version.
export async function appendProjectEvent(candidate: ProjectRecord, baseVersion: number) {
  const db = await getDb();
  const tx = db.transaction("projects", "readwrite");
  const latest = await tx.store.get(candidate.id);
  if (!latest) throw new Error("Project was deleted in another tab.");
  if (latest.currentVersion !== baseVersion) {
    throw new StaleVersionError(baseVersion, latest.currentVersion);
  }
  const event = candidate.auditLog[0];
  const updated = {
    ...latest,
    updatedAt: event.timestamp,
    auditLog: [event, ...latest.auditLog],
    changeOrders: event.type === "quote_separately"
      ? [candidate.changeOrders[0], ...latest.changeOrders]
      : latest.changeOrders,
  };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

// Always apply the change to the latest stored record, even when two tabs
// share a version number. Quotes and audit entries do not increment it.
export async function updateProjectAtVersion(
  projectId: string,
  baseVersion: number,
  update: (latest: ProjectRecord) => ProjectRecord,
): Promise<ProjectRecord> {
  const db = await getDb();
  const tx = db.transaction("projects", "readwrite");
  const latest = await tx.store.get(projectId);
  if (!latest) throw new Error("Project no longer exists in local storage.");
  if (latest.currentVersion !== baseVersion) {
    throw new StaleVersionError(baseVersion, latest.currentVersion);
  }
  const updated = update(latest);
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function commitVersionToDb(
  projectId: string,
  options: Parameters<typeof commitNewVersionPure>[1],
): Promise<ProjectRecord> {
  const current = await getProject(projectId);
  if (!current) {
    throw new Error("Project no longer exists in local storage.");
  }
  // Compute the asynchronous content hash outside the IndexedDB transaction.
  const updated = await commitNewVersionPure(current, options);
  return updateProjectAtVersion(projectId, options.baseVersion, (latest) => ({
    ...latest,
    updatedAt: updated.updatedAt,
    currentVersion: updated.currentVersion,
    versions: updated.versions,
    auditLog: [updated.auditLog[0], ...latest.auditLog],
  }));
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("projects", id);
}

export async function clearAllLocalData(): Promise<void> {
  const db = await getDb();
  await db.clear("projects");
  await db.clear("evalReports");
}

export async function saveEvalReport(report: EvalReport): Promise<void> {
  const db = await getDb();
  await db.put("evalReports", report);
}

export async function listEvalReports(): Promise<EvalReport[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex("evalReports", "by-time");
  return all.reverse();
}
