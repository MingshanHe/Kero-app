// Positions on the phone: loading, saving and the stage rules. The format is the
// desktop's (lib/jobs.ts: jobs/<id>.md); a stage change adds a dated line to the
// history, as views/jobs/JobsView.tsx does.
import type { TFn } from "../../i18n";
import { api } from "../../lib/api";
import { fromJob, JOBS_DIR, newJobEntryId, toJob, type Job, type JobKind, type JobStatus } from "../../lib/jobs";
import { daysUntil, newId, today } from "../../lib/records";

export const JOBS_KEY = "jobs";

/** Still in play. */
const ACTIVE: JobStatus[] = ["new", "interested", "preparing", "applied", "interview"];
/** The way forward, step by step. */
export const PIPELINE: JobStatus[] = [...ACTIVE, "offer"];
export const isActive = (j: Job) => ACTIVE.includes(j.status);

export type Tone = "tint" | "warn" | "danger" | "mute";
export const STATUS_TONE: Record<JobStatus, Tone> = {
  new: "mute",
  interested: "mute",
  preparing: "warn",
  applied: "tint",
  interview: "tint",
  offer: "tint",
  rejected: "danger",
  dropped: "mute",
};

export const loadJobs = async (): Promise<Job[]> => (await api.recordsList(JOBS_DIR)).map(toJob);
export const saveJob = (j: Job) => api.recordSave(JOBS_DIR, fromJob(j));
export const deleteJob = (id: string) => api.recordDelete(JOBS_DIR, id);

/** The step after this one, or null at the end of the road. */
export function nextStage(j: Job): JobStatus | null {
  const i = PIPELINE.indexOf(j.status);
  return i >= 0 && i < PIPELINE.length - 1 ? PIPELINE[i + 1] : null;
}

/** The position at a new stage, with today's line in its history. */
export function withStatus(j: Job, status: JobStatus): Job {
  if (status === j.status) return j;
  return { ...j, status, history: [...j.history, { id: newJobEntryId(), date: today(), status, note: "" }] };
}

export function newJob(init: { title: string; institution: string; kind: JobKind; url: string; status: JobStatus }): Job {
  const now = new Date().toISOString();
  return {
    id: newId("jb"),
    group: "",
    city: "",
    country: "",
    fields: [],
    deadline: "",
    start: "",
    duration: "",
    funding: "",
    requirements: "",
    source: "",
    foundAt: today(),
    history: [{ id: newJobEntryId(), date: today(), status: init.status, note: "" }],
    sample: false,
    createdAt: now,
    updatedAt: now,
    body: "",
    ...init,
  };
}

/** Open deadlines first (soonest on top), then no deadline, then the ones already closed. */
export function byDeadline(a: Job, b: Job): number {
  const rank = (j: Job) => {
    const n = daysUntil(j.deadline);
    return n === null ? 1 : n < 0 ? 2 : 0;
  };
  return rank(a) - rank(b) || (rank(a) === 2 ? b.deadline.localeCompare(a.deadline) : a.deadline.localeCompare(b.deadline)) || b.createdAt.localeCompare(a.createdAt);
}

/** "还有 5 天" / "今天截止" / "已截止". */
export const dueText = (t: TFn, n: number) => (n < 0 ? t("jobs.closed") : n === 0 ? t("jobs.dueToday") : t("jobs.dueIn", { n }));

/** History, newest first; on the same day the later entry first. */
export const historyOf = (j: Job) =>
  j.history
    .map((h, i) => ({ h, i }))
    .sort((a, b) => b.h.date.localeCompare(a.h.date) || b.i - a.i)
    .map((x) => x.h);
