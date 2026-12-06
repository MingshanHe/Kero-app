// What the Plan tab reads on top of the app's own data: the board's tasks and
// experiments, the milestones made from them, the journal days of a range, the
// events of a week that was not preloaded, and which kinds of rows to show.
import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, startOfDay } from "date-fns";
import { useI18n, type TFn, type TKey } from "../../i18n";
import { api } from "../../lib/api";
import { withFocusEvents } from "../../lib/focusCalendar";
import { toPage } from "../../lib/notebook";
import { expItem, taskItem, type PlanItem } from "../../lib/plan";
import { toCard } from "../../lib/records";
import type { CalEvent, Project, Submission } from "../../lib/types";
import { withDeadlineEvents } from "../../lib/watch";
import { useM } from "../context";
import type { MobileData } from "../data";
import { preview } from "../journal/prose";

// ---------------------------------------------------------------- the board's plan

export interface PlanSet {
  projects: Project[];
  items: PlanItem[];
}

/** Starts with "board.": a change made on the board page makes it load again. */
export const PLAN_KEY = "board.plan";

/** Every task and experiment of the active projects, read the way the board reads them (no texts). */
export async function loadPlan(): Promise<PlanSet> {
  const [all, recs] = await Promise.all([api.projectsList(), api.overview()]);
  const projects = all.filter((p) => !p.archived);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const items: PlanItem[] = [];
  for (const r of recs) {
    const p = byId.get(r.project);
    if (!p) continue;
    const rec = { id: r.id, meta: r.meta, body: "" };
    const it = r.dir === "cards" ? taskItem(p, toCard(rec)) : expItem(p, toPage(rec));
    if (it) items.push(it);
  }
  return { projects, items };
}

// ---------------------------------------------------------------- milestones

export type MilestoneKind = "deadline" | "experiment" | "task";

/**
 * A day that matters in a project: a submission's deadline (the milestones of the
 * computer's timeline), the last day of an experiment, or a task labelled "milestone".
 */
export interface Milestone {
  key: string;
  kind: MilestoneKind;
  /** yyyy-MM-dd */
  day: string;
  title: string;
  /** The venue of a submission ("" otherwise). */
  note: string;
  projectId: string;
  /** Submissions only: the record to open. */
  submissionId: string;
  done: boolean;
  /** The due row of the same thing (DueItem.key); "" when there is none. */
  dueKey: string;
  /** The all-day event the deadline layer draws for it (DayEntry.key); "" when there is none. */
  entryKey: string;
}

const FINAL = ["accepted", "rejected", "withdrawn"];
const SENT = ["submitted", "under_review"];
const MILESTONE_LABEL = /^(milestone|里程碑|マイルストーン|마일스톤)$/i;

export function milestonesOf(subs: Submission[], items: PlanItem[]): Milestone[] {
  const out: Milestone[] = [];
  for (const s of subs) {
    if (!s.deadline || FINAL.includes(s.status)) continue;
    out.push({
      key: `s|${s.id}`,
      kind: "deadline",
      day: s.deadline,
      title: s.title || s.venue,
      note: s.title ? s.venue : "",
      projectId: s.projectId,
      submissionId: s.id,
      done: SENT.includes(s.status),
      dueKey: `sub|${s.id}`,
      entryKey: `e|kero|deadlines|sd-${s.id}`,
    });
  }
  for (const it of items) {
    const done = it.state === "done";
    if (it.kind === "experiment") {
      const day = done ? it.doneOn : it.end;
      if (day) out.push({ key: it.key, kind: "experiment", day, title: it.title, note: "", projectId: it.projectId, submissionId: "", done, dueKey: "", entryKey: "" });
    } else if (it.labels.some((l) => MILESTONE_LABEL.test(l.trim()))) {
      const day = it.end || it.doneOn;
      if (day) out.push({ key: it.key, kind: "task", day, title: it.title, note: "", projectId: it.projectId, submissionId: "", done, dueKey: `card|${it.projectId}|${it.id}`, entryKey: "" });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.title.localeCompare(b.title));
}

export function byDay(list: Milestone[]): Map<string, Milestone[]> {
  const map = new Map<string, Milestone[]>();
  for (const x of list) map.set(x.day, [...(map.get(x.day) ?? []), x]);
  return map;
}

/** Not reached and its day has passed. */
export const isLate = (x: Milestone, today: string) => !x.done && x.day < today;

/** The line under a milestone's title: what it is, the venue, the project. */
export function milestoneSub(x: Milestone, t: TFn, project: string): string {
  const kind = x.kind === "deadline" ? t("k.plan2.ms.deadline") : x.kind === "experiment" ? t("k.plan2.ms.experiment") : "";
  return [kind, x.note, project].filter(Boolean).join(" · ") || t("k.plan2.kind.milestone");
}

// ---------------------------------------------------------------- journal, weekly report

/** Starts with "journal.": saving a day in the journal module makes it load again. */
export const journalKey = (from: string) => `journal.plan.${from}`;

export interface JournalDays {
  /** The first day asked for: tells one range's answer from another's. */
  from: string;
  /** Day → the first line of its note ("" when it has no plain line). */
  days: Record<string, string>;
}

/** The days of a range that have a daily note. */
export async function loadJournalDays(from: string, to: string): Promise<JournalDays> {
  const days: Record<string, string> = {};
  for (const d of await api.journalRange(from, to)) if (d.content.trim()) days[d.date] = preview(d.content);
  return { from, days };
}

export const WEEKLY_PREFIX = "plan.weekly.";
/** The weekly report of an ISO week ("2026-W49"), the file the computer writes. */
export const weeklyKey = (week: string) => `${WEEKLY_PREFIX}${week}`;

// ---------------------------------------------------------------- a week's events

/** The app's data, with the events of a week outside the preloaded window (yesterday … 2 weeks ahead) loaded on demand. */
export function useWeekData(week0: Date): MobileData {
  const { t } = useI18n();
  const m = useM();
  const google = m.info.accounts.length > 0;
  const weekKey = week0.toISOString();
  const [extra, setExtra] = useState<Record<string, CalEvent[]>>({});
  useEffect(() => {
    if (!google || extra[weekKey]) return;
    const today = startOfDay(new Date());
    const loadedTo = addDays(today, 14);
    const from = addDays(today, -1);
    if (week0 >= from && addDays(week0, 7) <= loadedTo) return;
    let alive = true;
    api
      .calendarEvents(week0.toISOString(), addDays(week0, 7).toISOString())
      .then((evs) => withFocusEvents(evs, week0, addDays(week0, 7)))
      .then((evs) => withDeadlineEvents(evs, week0, addDays(week0, 7), (k) => t(`watch.kind.${k}` as TKey), t("sub.deadlineEvent")))
      .then((evs) => alive && setExtra((x) => ({ ...x, [weekKey]: evs })))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [weekKey, google]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => {
    const more = extra[weekKey];
    if (!more?.length) return m.data;
    const seen = new Set(m.data.events.map((e) => `${e.account}|${e.calendarId}|${e.id}`));
    return { ...m.data, events: [...m.data.events, ...more.filter((e) => !seen.has(`${e.account}|${e.calendarId}|${e.id}`))] };
  }, [m.data, extra, weekKey]);
}

// ---------------------------------------------------------------- kinds shown in the agenda

export type Kind = "schedule" | "todo" | "milestone" | "journal";
export const KINDS: Kind[] = ["schedule", "todo", "milestone", "journal"];
const HIDDEN_KEY = "kero.m.plan.hidden";

function readHidden(): Kind[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
    return Array.isArray(v) ? KINDS.filter((k) => v.includes(k)) : [];
  } catch {
    return [];
  }
}

/** Which kinds of rows the agenda shows (all by default); the choice is kept on this phone. */
export function useKinds(): { on: Record<Kind, boolean>; toggle: (k: Kind) => void } {
  const [hidden, setHidden] = useState<Kind[]>(readHidden);
  const toggle = useCallback(
    (k: Kind) => {
      const next = hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k];
      setHidden(next);
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
    },
    [hidden],
  );
  const on = useMemo(
    () => ({ schedule: !hidden.includes("schedule"), todo: !hidden.includes("todo"), milestone: !hidden.includes("milestone"), journal: !hidden.includes("journal") }),
    [hidden],
  );
  return { on, toggle };
}
