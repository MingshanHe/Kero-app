// The command center's numbers, as pure functions over what Kero already keeps: the plan (tasks
// and experiments of all projects), focus sessions, journal days, library papers, submissions,
// calendar events and the paper radar's day files. No reading or writing here, so it can be
// tested on its own; the page loads the data and draws what this returns.
import { addDays, dayStr, daysBetween, isOverdue, weekStart, type PlanItem } from "./plan";
import type { CalEvent, FocusSession, PaperMeta, Project, Submission, SubmissionStatus } from "./types";

/** One radar day, already counted (the page reads the day files). */
export interface RadarDay {
  date: string;
  fetched: number;
  kept: number;
  must: number;
  worth: number;
}

export interface Inputs {
  today: string;
  /** Now, for the agenda (defaults to the real time). */
  now?: Date;
  items: PlanItem[];
  projects: Project[];
  submissions: Submission[] | null;
  /** Focus sessions of (at least) the last 12 weeks; null when focus isn't used. */
  sessions: FocusSession[] | null;
  /** Days with a journal entry; null when the journal is off. */
  journal: string[] | null;
  papers: PaperMeta[] | null;
  /** Newest first; null when the radar isn't set up. */
  radar: RadarDay[] | null;
  events: CalEvent[] | null;
  /** Daily focus goal, minutes. */
  focusGoal: number;
}

export type Health = "ok" | "watch" | "late" | "idle";

export interface ProjectStat {
  id: string;
  name: string;
  color: string;
  total: number;
  done: number;
  doing: number;
  open: number;
  overdue: number;
  pct: number;
  health: Health;
  /** Last day something was done ("" = never). */
  last: string;
  /** Done in the last 14 days. */
  recent: number;
}

export interface Deadline {
  day: string;
  left: number;
  title: string;
  kind: "submission" | "task" | "experiment";
  projectId?: string;
  key?: string;
}

export interface HeatCell {
  day: string;
  focus: number;
  done: number;
  journal: boolean;
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

export type FeedKind = "taskDone" | "expDone" | "expFailed" | "expStarted" | "paperAdded" | "focus" | "submission" | "radar";
export interface FeedItem {
  at: string;
  kind: FeedKind;
  title: string;
  n?: number;
  status?: SubmissionStatus;
  projectId?: string;
}

export interface IndexPart {
  key: "onTime" | "focus" | "journal" | "overdue" | "momentum";
  value: number;
  weight: number;
}

/** Submission stages left to right; revisions are one stage. */
export const STAGES = ["drafting", "submitted", "under_review", "revision", "accepted"] as const;
export type Stage = (typeof STAGES)[number];
export const stageOf = (s: SubmissionStatus): Stage | null =>
  s === "major_revision" || s === "minor_revision" ? "revision" : s === "rejected" || s === "withdrawn" ? null : s;

export interface Stats {
  today: string;
  items: { total: number; plan: number; doing: number; done: number; overdue: number };
  tasks: { total: number; done: number; open: number };
  /** done / all, 0–1 (null when there's nothing). */
  completion: number | null;
  /** Of what was done in the last 90 days with a last day: done by that day. */
  onTime: { rate: number | null; n: number };
  overdue: PlanItem[];
  week: { done: number; prev: number; due: number; created: number };
  exps: { plan: number; running: number; ok: number; failed: number; rate: number | null; runningList: { item: PlanItem; days: number }[] };
  focus: { today: number; week: number; prev: number; goal: number; avg7: number; days: number[] } | null;
  journal: { streak: number; last14: number; today: boolean } | null;
  library: { total: number; read: number; reading: number; unread: number; rate: number | null; week: number; month: number; days: number[] } | null;
  subs: { stages: Record<Stage, number>; active: number; accepted: number; closed: number; rate: number | null } | null;
  deadlines: Deadline[];
  projects: ProjectStat[];
  throughput: { week: string; tasks: number; exps: number }[];
  heat: HeatCell[];
  index: { value: number | null; parts: IndexPart[] };
  feed: FeedItem[];
  radar: { today: RadarDay | null; days: RadarDay[]; must7: number; fetched7: number } | null;
  agenda: { now: CalEvent | null; next: CalEvent[]; count: number } | null;
}

const localDay = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : dayStr(d);
};
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Days with something in them, counting back from `today` (today may still be empty). */
export function streak(days: Set<string>, today: string): number {
  let d = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(d) && n < 3660) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

function health(p: { open: number; overdue: number; doing: number; last: string; recent: number }, today: string): Health {
  if (p.open === 0) return "ok";
  if (p.overdue >= 3 || (p.overdue > 0 && p.overdue / p.open >= 0.25)) return "late";
  if (p.overdue > 0) return "watch";
  if (p.doing === 0 && p.recent === 0 && (!p.last || daysBetween(p.last, today) > 21)) return "idle";
  return "ok";
}

/** 0 = nothing; then by a mix of focus (per 25 minutes), things done and a journal entry. */
export function heatLevel(focus: number, done: number, journal: boolean): HeatCell["level"] {
  const s = focus / 25 + done + (journal ? 1 : 0);
  return s <= 0 ? 0 : s < 2 ? 1 : s < 4 ? 2 : s < 7 ? 3 : 4;
}

export function computeStats(x: Inputs): Stats {
  const today = x.today;
  const items = x.items;
  const done = items.filter((it) => it.state === "done");
  const overdue = items.filter((it) => isOverdue(it, today)).sort((a, b) => a.end.localeCompare(b.end));
  const ws = weekStart(today);
  const we = addDays(ws, 6);
  const pws = addDays(ws, -7);
  const created = (it: PlanItem) => (it.card?.createdAt ?? it.page?.createdAt ?? "").slice(0, 10);

  // ---- tasks and experiments
  const tasks = items.filter((it) => it.kind === "task");
  const exps = items.filter((it) => it.kind === "experiment");
  const expsDone = exps.filter((it) => it.state === "done");
  const failed = expsDone.filter((it) => it.failed).length;
  const running = exps.filter((it) => it.state === "doing");
  const since90 = addDays(today, -90);
  const timed = done.filter((it) => it.end && it.doneOn && it.doneOn >= since90);
  const onTimeN = timed.filter((it) => it.doneOn <= it.end).length;

  // ---- projects
  const projects: ProjectStat[] = x.projects.map((p) => {
    const mine = items.filter((it) => it.projectId === p.id);
    const d = mine.filter((it) => it.state === "done");
    const last = d.reduce((m, it) => (it.doneOn > m ? it.doneOn : m), "");
    const base = {
      id: p.id,
      name: p.name,
      color: p.color,
      total: mine.length,
      done: d.length,
      doing: mine.filter((it) => it.state === "doing").length,
      open: mine.length - d.length,
      overdue: mine.filter((it) => isOverdue(it, today)).length,
      pct: mine.length ? d.length / mine.length : 0,
      last,
      recent: d.filter((it) => it.doneOn >= addDays(today, -13)).length,
    };
    return { ...base, health: health(base, today) };
  });
  const order: Record<Health, number> = { late: 0, watch: 1, idle: 2, ok: 3 };
  projects.sort((a, b) => order[a.health] - order[b.health] || b.open - a.open || a.name.localeCompare(b.name));

  // ---- 8 weeks of things done
  const throughput = Array.from({ length: 8 }, (_, i) => {
    const a = addDays(ws, -7 * (7 - i));
    const b = addDays(a, 6);
    const inWeek = done.filter((it) => it.doneOn >= a && it.doneOn <= b);
    return { week: a, tasks: inWeek.filter((it) => it.kind === "task").length, exps: inWeek.filter((it) => it.kind === "experiment").length };
  });

  // ---- focus
  const focusByDay = new Map<string, number>();
  for (const s of x.sessions ?? []) {
    const d = localDay(s.start);
    focusByDay.set(d, (focusByDay.get(d) ?? 0) + (Number(s.minutes) || 0));
  }
  const focusSum = (a: string, b: string) => {
    let m = 0;
    for (const [d, v] of focusByDay) if (d >= a && d <= b) m += v;
    return m;
  };
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const focus = x.sessions
    ? {
        today: focusByDay.get(today) ?? 0,
        week: focusSum(ws, we),
        prev: focusSum(pws, addDays(pws, Math.min(6, daysBetween(ws, today)))),
        goal: x.focusGoal,
        avg7: last7.reduce((m, d) => m + (focusByDay.get(d) ?? 0), 0) / 7,
        days: last7.map((d) => focusByDay.get(d) ?? 0),
      }
    : null;

  // ---- journal
  const jdays = new Set(x.journal ?? []);
  const journal = x.journal
    ? { streak: streak(jdays, today), last14: Array.from({ length: 14 }, (_, i) => addDays(today, -i)).filter((d) => jdays.has(d)).length, today: jdays.has(today) }
    : null;

  // ---- library
  const library = x.papers
    ? (() => {
        const ps = x.papers;
        const read = ps.filter((p) => p.status === "read").length;
        const reading = ps.filter((p) => p.status === "reading").length;
        const added = ps.map((p) => localDay(p.addedAt));
        const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).map((d) => added.filter((a) => a === d).length);
        return {
          total: ps.length,
          read,
          reading,
          unread: ps.length - read - reading,
          rate: ratio(read, ps.length),
          week: added.filter((d) => d >= addDays(today, -6)).length,
          month: added.filter((d) => d >= addDays(today, -29)).length,
          days,
        };
      })()
    : null;

  // ---- submissions
  const subs = x.submissions
    ? (() => {
        const stages = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
        let closed = 0;
        let rejected = 0;
        for (const s of x.submissions) {
          const st = stageOf(s.status);
          if (st) stages[st]++;
          else closed++;
          if (s.status === "rejected") rejected++;
        }
        const decided = stages.accepted + rejected;
        return { stages, active: stages.submitted + stages.under_review + stages.revision, accepted: stages.accepted, closed, rate: ratio(stages.accepted, decided) };
      })()
    : null;

  // ---- deadlines in the next 30 days (and overdue submissions)
  const horizon = addDays(today, 30);
  const deadlines: Deadline[] = [];
  for (const s of x.submissions ?? []) {
    if (!s.deadline || ["accepted", "rejected", "withdrawn"].includes(s.status)) continue;
    if (s.deadline > horizon || s.deadline < addDays(today, -7)) continue;
    deadlines.push({ day: s.deadline, left: daysBetween(today, s.deadline), title: `${s.venue ? `${s.venue} · ` : ""}${s.title}`, kind: "submission", projectId: s.projectId || undefined });
  }
  for (const it of items) {
    if (it.state === "done" || !it.end || it.end < today || it.end > horizon) continue;
    deadlines.push({ day: it.end, left: daysBetween(today, it.end), title: it.title, kind: it.kind, projectId: it.projectId, key: it.key });
  }
  deadlines.sort((a, b) => a.day.localeCompare(b.day) || (a.kind === "submission" ? -1 : 1));

  // ---- 12 weeks of activity, Monday first
  const start = addDays(ws, -7 * 11);
  const doneByDay = new Map<string, number>();
  for (const it of done) doneByDay.set(it.doneOn, (doneByDay.get(it.doneOn) ?? 0) + 1);
  const heat: HeatCell[] = Array.from({ length: 84 }, (_, i) => {
    const day = addDays(start, i);
    const f = focusByDay.get(day) ?? 0;
    const n = doneByDay.get(day) ?? 0;
    const j = jdays.has(day);
    return { day, focus: f, done: n, journal: j, level: day > today ? 0 : heatLevel(f, n, j), future: day > today };
  });

  // ---- the rhythm index: the parts there is data for, weighted
  const parts: IndexPart[] = [];
  const onTimeRate = timed.length >= 3 ? onTimeN / timed.length : null;
  if (onTimeRate !== null) parts.push({ key: "onTime", value: onTimeRate, weight: 0.25 });
  if (focus && focus.goal > 0 && (x.sessions?.length ?? 0) > 0) parts.push({ key: "focus", value: clamp01(focus.avg7 / focus.goal), weight: 0.25 });
  if (journal && jdays.size > 0) parts.push({ key: "journal", value: journal.last14 / 14, weight: 0.15 });
  const openDated = items.filter((it) => it.state !== "done" && it.end).length;
  if (openDated > 0) parts.push({ key: "overdue", value: 1 - overdue.length / openDated, weight: 0.2 });
  const prev4 = throughput.slice(3, 7).reduce((m, w) => m + w.tasks + w.exps, 0) / 4;
  const last7Done = done.filter((it) => it.doneOn >= addDays(today, -6)).length;
  if (prev4 > 0 || last7Done > 0) parts.push({ key: "momentum", value: prev4 > 0 ? clamp01(last7Done / prev4) : 1, weight: 0.15 });
  const wsum = parts.reduce((m, p) => m + p.weight, 0);
  const index = { value: wsum > 0 ? Math.round((100 * parts.reduce((m, p) => m + p.value * p.weight, 0)) / wsum) : null, parts };

  // ---- what happened lately
  const since = addDays(today, -13);
  const feed: FeedItem[] = [];
  for (const it of done) {
    if (it.doneOn < since) continue;
    feed.push({ at: it.doneOn, kind: it.kind === "task" ? "taskDone" : it.failed ? "expFailed" : "expDone", title: it.title, projectId: it.projectId });
  }
  for (const it of running) if (it.start >= since && it.start <= today) feed.push({ at: it.start, kind: "expStarted", title: it.title, projectId: it.projectId });
  for (const p of x.papers ?? []) if (localDay(p.addedAt) >= since) feed.push({ at: p.addedAt, kind: "paperAdded", title: p.title });
  for (const s of x.sessions ?? []) if (localDay(s.start) >= since && s.minutes >= 10) feed.push({ at: s.start, kind: "focus", title: s.label, n: Math.round(s.minutes), projectId: s.projectId || undefined });
  for (const s of x.submissions ?? [])
    for (const h of s.history ?? []) if (h.date >= since && h.date <= today) feed.push({ at: h.date, kind: "submission", title: s.venue || s.title, status: h.status });
  for (const r of x.radar ?? []) if (r.date >= since && r.must > 0) feed.push({ at: r.date, kind: "radar", title: "", n: r.must });
  feed.sort((a, b) => b.at.localeCompare(a.at));

  // ---- radar
  const radar = x.radar
    ? (() => {
        const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((d) => x.radar!.find((r) => r.date === d) ?? { date: d, fetched: 0, kept: 0, must: 0, worth: 0 });
        return { today: x.radar.find((r) => r.date === today) ?? null, days, must7: days.reduce((m, d) => m + d.must, 0), fetched7: days.reduce((m, d) => m + d.fetched, 0) };
      })()
    : null;

  // ---- today's calendar
  const now = x.now ?? new Date();
  const agenda = x.events
    ? (() => {
        const timed = x.events.filter((e) => !e.allDay).sort((a, b) => a.start.localeCompare(b.start));
        const cur = timed.find((e) => new Date(e.start) <= now && new Date(e.end) > now) ?? null;
        return { now: cur, next: timed.filter((e) => new Date(e.start) > now).slice(0, 3), count: x.events.length };
      })()
    : null;

  return {
    today,
    items: {
      total: items.length,
      plan: items.filter((it) => it.state === "plan").length,
      doing: items.filter((it) => it.state === "doing").length,
      done: done.length,
      overdue: overdue.length,
    },
    tasks: { total: tasks.length, done: tasks.filter((it) => it.state === "done").length, open: tasks.filter((it) => it.state !== "done").length },
    completion: ratio(done.length, items.length),
    onTime: { rate: timed.length ? onTimeN / timed.length : null, n: timed.length },
    overdue,
    week: {
      done: done.filter((it) => it.doneOn >= ws && it.doneOn <= we).length,
      prev: done.filter((it) => it.doneOn >= pws && it.doneOn < ws).length,
      due: items.filter((it) => it.state !== "done" && it.end >= today && it.end <= we).length,
      created: items.filter((it) => created(it) >= ws).length,
    },
    exps: {
      plan: exps.filter((it) => it.state === "plan").length,
      running: running.length,
      ok: expsDone.length - failed,
      failed,
      rate: ratio(expsDone.length - failed, expsDone.length),
      runningList: running
        .map((item) => ({ item, days: item.start ? Math.max(0, daysBetween(item.start, today)) : 0 }))
        .sort((a, b) => b.days - a.days)
        .slice(0, 5),
    },
    focus,
    journal,
    library,
    subs,
    deadlines: deadlines.slice(0, 7),
    projects,
    throughput,
    heat,
    index,
    feed: feed.slice(0, 30),
    radar,
    agenda,
  };
}

/** A change against the previous period, for the tiles ("+3", "−20%"); null when there's no base. */
export function delta(now: number, before: number): { abs: number; pct: number | null } {
  return { abs: now - before, pct: before > 0 ? (now - before) / before : null };
}
