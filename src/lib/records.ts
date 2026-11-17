import type { Card, CardSource, RecordFile, Submission, SubmissionStatus } from "./types";

export const SUBMISSIONS_DIR = "submissions";
export const cardsDir = (projectId: string) => `projects/${projectId}/cards`;

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown, d: number) => (typeof v === "number" && isFinite(v) ? v : d);
const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function clean(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

export function toCard(r: RecordFile): Card {
  const m = r.meta;
  return {
    id: r.id,
    title: str(m.title),
    column: str(m.column) || "todo",
    order: num(m.order, 0),
    start: str(m.start) || undefined,
    due: str(m.due),
    doneAt: str(m.doneAt) || undefined,
    labels: strArr(m.labels),
    papers: strArr(m.papers),
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    source: m.source && typeof m.source === "object" ? (m.source as CardSource) : undefined,
    body: r.body,
  };
}

export function fromCard(c: Card): RecordFile {
  const { id, body, ...meta } = c;
  return { id, body, meta: clean({ ...meta, updatedAt: new Date().toISOString() }) };
}

export const STATUSES: SubmissionStatus[] = [
  "drafting",
  "submitted",
  "under_review",
  "major_revision",
  "minor_revision",
  "accepted",
  "rejected",
  "withdrawn",
];

export const newHistoryId = () => `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function toSubmission(r: RecordFile): Submission {
  const m = r.meta;
  const status = STATUSES.includes(m.status as SubmissionStatus) ? (m.status as SubmissionStatus) : "drafting";
  return {
    id: r.id,
    title: str(m.title),
    venue: str(m.venue),
    status,
    manuscriptId: str(m.manuscriptId),
    submittedAt: str(m.submittedAt),
    deadline: str(m.deadline),
    decisionAt: str(m.decisionAt),
    papers: strArr(m.papers),
    projectId: str(m.projectId),
    manuscript: str(m.manuscript) || undefined,
    coauthors: strArr(m.coauthors),
    history: (Array.isArray(m.history) ? (m.history as Submission["history"]) : []).map((h) => (h && h.id ? h : { ...h, id: newHistoryId() })),
    reviews: Array.isArray(m.reviews) ? (m.reviews as Submission["reviews"]) : [],
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    body: r.body,
  };
}

export function fromSubmission(s: Submission): RecordFile {
  const { id, body, ...meta } = s;
  return { id, body, meta: clean({ ...meta, updatedAt: new Date().toISOString() }) };
}

/** Days from today until a YYYY-MM-DD date (negative = past). */
export function daysUntil(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(y, m - 1, d).getTime();
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target - base) / 86400000);
}
