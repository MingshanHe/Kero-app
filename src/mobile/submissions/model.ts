// Submissions on the phone: loading, saving and the timeline's rules.
// The rules (stages, fromHistory, withStatus) are the desktop's, from
// views/submissions/SubmissionsView.tsx, kept here so the phone does not load
// the desktop screen to use them. Change both together.
import { api } from "../../lib/api";
import { daysUntil, fromSubmission, newHistoryId, newId, SUBMISSIONS_DIR, today, toSubmission } from "../../lib/records";
import type { HistoryEntry, Submission, SubmissionStatus } from "../../lib/types";
import type { TFn, TKey } from "../../i18n";

export const SUBS_KEY = "submissions";

export const STATUS_KEY: Record<SubmissionStatus, TKey> = {
  drafting: "sub.status.drafting",
  submitted: "sub.status.submitted",
  under_review: "sub.status.under_review",
  major_revision: "sub.status.major_revision",
  minor_revision: "sub.status.minor_revision",
  accepted: "sub.status.accepted",
  rejected: "sub.status.rejected",
  withdrawn: "sub.status.withdrawn",
};

export type Tone = "tint" | "warn" | "danger" | "mute";
export const STATUS_TONE: Record<SubmissionStatus, Tone> = {
  drafting: "mute",
  submitted: "tint",
  under_review: "tint",
  major_revision: "warn",
  minor_revision: "warn",
  accepted: "tint",
  rejected: "danger",
  withdrawn: "mute",
};

const DECISIONS: SubmissionStatus[] = ["accepted", "rejected", "major_revision", "minor_revision"];
/** Statuses that end the story. */
const FINAL: SubmissionStatus[] = ["accepted", "rejected", "withdrawn"];
export const isActive = (s: Submission) => !FINAL.includes(s.status);

const dayMs = 86400e3;
const ymdTime = (d: string) => new Date(`${d}T00:00`).getTime();
const daysBetween = (a: string, b: string) => Math.max(0, Math.round((ymdTime(b) - ymdTime(a)) / dayMs));

export interface Stage {
  h: HistoryEntry;
  /** Explicit end, else the next status's start; "" while still going. */
  end: string;
  ongoing: boolean;
  days: number;
}

/** The timeline in date order, the current status (newest entry) and the dates that follow from it. */
export function fromHistory(history: HistoryEntry[]): Partial<Submission> {
  const sorted = history
    .map((h, i) => ({ h, i }))
    .sort((a, b) => (a.h.date || "").localeCompare(b.h.date || "") || a.i - b.i)
    .map((x) => x.h);
  const patch: Partial<Submission> = { history: sorted };
  const latest = sorted[sorted.length - 1];
  if (latest) patch.status = latest.status;
  const submitted = sorted.find((h) => h.status === "submitted" && h.date);
  if (submitted) patch.submittedAt = submitted.date;
  const decision = [...sorted].reverse().find((h) => DECISIONS.includes(h.status) && h.date);
  if (decision) patch.decisionAt = decision.date;
  return patch;
}

/** Each status as a date range, oldest first. */
export function stages(s: Submission, todayYmd = today()): Stage[] {
  const sorted = fromHistory(s.history).history ?? [];
  return sorted.map((h, i) => {
    const next = sorted[i + 1];
    const end = h.end || next?.date || "";
    const last = i === sorted.length - 1;
    const ongoing = !end && last && !FINAL.includes(h.status);
    const days = h.date ? daysBetween(h.date, end || (ongoing ? todayYmd : h.date)) : 0;
    return { h, end, ongoing, days };
  });
}

/** Days in the current stage ("under review · day 32"), or null for a finished story. */
export function currentStageDays(s: Submission): number | null {
  const st = stages(s);
  const cur = st[st.length - 1];
  return cur && cur.ongoing ? cur.days + 1 : null;
}

/** The submission with a new status: a timeline entry dated today, and the dates that follow from it. */
export function withStatus(s: Submission, status: SubmissionStatus, note = ""): Submission {
  if (status === s.status) return s;
  const hist = fromHistory(s.history).history ?? [];
  const last = hist[hist.length - 1];
  let next: HistoryEntry[];
  if (last && last.date === today() && !(last.note || "").trim()) {
    // Changed again the same day without a note: most likely a mis-tap, so fix that entry.
    next = [...hist.slice(0, -1), { ...last, status, note: note.trim() }];
    const prev = next[next.length - 2];
    if (prev && prev.status === status && !note.trim()) next = next.slice(0, -1);
  } else next = [...hist, { id: newHistoryId(), date: today(), status, note: note.trim() }];
  return { ...s, ...fromHistory(next), status };
}

export function newSubmission(title: string, venue: string, deadline: string): Submission {
  const now = new Date().toISOString();
  return {
    id: newId("s"),
    title,
    venue,
    status: "drafting",
    manuscriptId: "",
    submittedAt: "",
    deadline,
    decisionAt: "",
    papers: [],
    projectId: "",
    coauthors: [],
    history: [{ id: newHistoryId(), date: today(), status: "drafting", note: "" }],
    reviews: [],
    createdAt: now,
    updatedAt: now,
    body: "",
  };
}

export const loadSubs = async (): Promise<Submission[]> => (await api.recordsList(SUBMISSIONS_DIR)).map(toSubmission);
export const saveSub = (s: Submission) => api.recordSave(SUBMISSIONS_DIR, fromSubmission(s));

/** Upcoming deadlines first (soonest on top), then the most recently changed. */
export function byDeadline(a: Submission, b: Submission): number {
  const da = daysUntil(a.deadline);
  const db = daysUntil(b.deadline);
  if (da !== null && db !== null && da >= 0 && db >= 0) return da - db;
  if (da !== null && da >= 0) return -1;
  if (db !== null && db >= 0) return 1;
  return b.updatedAt.localeCompare(a.updatedAt);
}

/** "还有 5 天" / "今天截止" / "已过期 2 天". */
export const dueText = (t: TFn, n: number) => (n < 0 ? t("sub.overdue", { n: -n }) : n === 0 ? t("sub.dueToday") : t("sub.dueIn", { n }));
