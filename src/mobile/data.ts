// Everything the iPhone screens show, read from the data folder and Google
// Calendar in one go: today's schedule, classes, and everything with a due date.
import { addDays, differenceInCalendarDays, startOfDay } from "date-fns";
import { api, errorText } from "../lib/api";
import type { AppInfo, CalendarInfo, CalEvent, Idea, Project, Submission } from "../lib/types";
import { cardsDir, SUBMISSIONS_DIR, toCard, toSubmission } from "../lib/records";
import { COURSES_DIR, courseTasksDir, fromTask, sessions, toCourse, toTask, type Course } from "../lib/courses";
import { fromPage, IDEAS_DIR, pagesDir, toIdea, toPage } from "../lib/notebook";
import { openActions } from "../lib/meetings";
import { anniversaries, loadMarks, type Anniversary } from "../lib/marks";
import { dayOfEvent, fromYmd, parseEventTime, ymd } from "../lib/dates";
import { withFocusEvents } from "../lib/focusCalendar";
import { withDeadlineEvents, type DeadlineKind } from "../lib/watch";
import { translate, type TKey } from "../i18n";
import { readPrefs } from "../lib/prefs";

export type DueKind = "submission" | "assignment" | "card" | "action";

export interface DueItem {
  key: string;
  kind: DueKind;
  title: string;
  /** Project, course or venue. */
  sub: string;
  /** yyyy-MM-dd; "" = no due date. */
  due: string;
  /** HH:mm when known (assignments). */
  time: string;
  color: string;
  ref: { projectId?: string; cardId?: string; courseId?: string; taskId?: string; pageId?: string; actionId?: string; submissionId?: string };
}

export interface ClassItem {
  key: string;
  courseId: string;
  name: string;
  room: string;
  date: string;
  start: string;
  end: string;
  color: string;
}

export interface MobileData {
  loadedAt: number;
  events: CalEvent[];
  eventsError: string | null;
  calendars: CalendarInfo[];
  classes: ClassItem[];
  courses: Course[];
  due: DueItem[];
  ideas: Idea[];
  submissions: Submission[];
  projects: Project[];
  anniversaries: Anniversary[];
  /** True when the data folder has something in it (synced or written here). */
  hasContent: boolean;
}

export const EMPTY_DATA: MobileData = {
  loadedAt: 0,
  events: [],
  eventsError: null,
  calendars: [],
  classes: [],
  courses: [],
  due: [],
  ideas: [],
  submissions: [],
  projects: [],
  anniversaries: [],
  hasContent: false,
};

const FINAL = new Set(["accepted", "rejected", "withdrawn"]);
export const KIND_COLOR: Record<DueKind, string> = { submission: "#e34948", assignment: "#eb6834", card: "#2a78d6", action: "#6250d6" };

/** Days of Google events to keep (yesterday … two weeks ahead). */
const BACK = 1;
const AHEAD = 15;

const sameMinute = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) < 60_000;

export async function loadAll(info: AppInfo): Promise<MobileData> {
  const lang = readPrefs(info).lang;
  const dlLabel = (k: DeadlineKind) => translate(lang, `watch.kind.${k}` as TKey);
  const today0 = startOfDay(new Date());
  const from = addDays(today0, -BACK);
  const to = addDays(today0, AHEAD);
  const google = info.accounts.length > 0;
  const [projects, courses, subs, ideas, marks, ev, calendars] = await Promise.all([
    api.projectsList().catch(() => [] as Project[]),
    api
      .recordsList(COURSES_DIR)
      .then((r) => r.map(toCourse))
      .catch(() => [] as Course[]),
    api
      .recordsList(SUBMISSIONS_DIR)
      .then((r) => r.map(toSubmission))
      .catch(() => [] as Submission[]),
    api
      .recordsList(IDEAS_DIR)
      .then((r) => r.map(toIdea))
      .catch(() => [] as Idea[]),
    loadMarks(),
    // Google events, plus focus sessions recorded on the computer that aren't in Google yet.
    (google
      ? api
          .calendarEvents(from.toISOString(), to.toISOString())
          .then((events) => ({ events, error: null as string | null }))
          .catch((e) => ({ events: [] as CalEvent[], error: errorText(e) }))
      : Promise.resolve({ events: [] as CalEvent[], error: null as string | null })
    ).then(async (r) => ({ ...r, events: await withDeadlineEvents(await withFocusEvents(r.events, from, to), from, to, dlLabel, translate(lang, "sub.deadlineEvent")) })),
    google ? api.calendarList().catch(() => [] as CalendarInfo[]) : Promise.resolve([] as CalendarInfo[]),
  ]);

  const activeProjects = projects.filter((p) => !p.archived);
  const perProject = await Promise.all(
    activeProjects.map(async (p) => {
      const [cards, pages] = await Promise.all([
        api
          .recordsList(cardsDir(p.id))
          .then((r) => r.map(toCard))
          .catch(() => []),
        api
          .recordsList(pagesDir(p.id))
          .then((r) => r.map(toPage).filter((x) => x.type !== "folder"))
          .catch(() => []),
      ]);
      return { p, cards, pages };
    }),
  );
  const activeCourses = courses.filter((c) => !c.archived);
  const perCourse = await Promise.all(
    activeCourses.map(async (c) => ({
      c,
      tasks: await api
        .recordsList(courseTasksDir(c.id))
        .then((r) => r.map(toTask))
        .catch(() => []),
    })),
  );

  const due: DueItem[] = [];
  for (const { p, cards, pages } of perProject) {
    const last = p.columns.length ? p.columns[p.columns.length - 1].id : "done";
    for (const c of cards) {
      if (c.column === last) continue;
      due.push({ key: `card|${p.id}|${c.id}`, kind: "card", title: c.title, sub: p.name, due: c.due, time: "", color: p.color || KIND_COLOR.card, ref: { projectId: p.id, cardId: c.id } });
    }
    for (const { page, action } of openActions(pages)) {
      due.push({
        key: `action|${p.id}|${page.id}|${action.id}`,
        kind: "action",
        title: action.text,
        sub: `${p.name} · ${page.title}`,
        due: action.due,
        time: "",
        color: KIND_COLOR.action,
        ref: { projectId: p.id, pageId: page.id, actionId: action.id },
      });
    }
  }
  for (const { c, tasks } of perCourse) {
    for (const t of tasks) {
      if (t.status === "submitted" || t.status === "graded") continue;
      due.push({ key: `task|${c.id}|${t.id}`, kind: "assignment", title: t.title, sub: c.name, due: t.due, time: t.time, color: c.color || KIND_COLOR.assignment, ref: { courseId: c.id, taskId: t.id } });
    }
  }
  for (const s of subs) {
    if (FINAL.has(s.status) || !s.deadline) continue;
    due.push({ key: `sub|${s.id}`, kind: "submission", title: s.title || s.venue, sub: s.venue, due: s.deadline, time: "", color: KIND_COLOR.submission, ref: { submissionId: s.id } });
  }
  due.sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || a.time.localeCompare(b.time) || a.title.localeCompare(b.title));

  // Class meetings in the same window, unless the class is already a calendar event.
  const fromS = ymd(from);
  const toS = ymd(to);
  const classes: ClassItem[] = [];
  for (const c of activeCourses) {
    for (const s of sessions(c)) {
      if (s.date < fromS || s.date > toS || !s.slot.start) continue;
      const start = new Date(`${s.date}T${s.slot.start}`);
      const dup = ev.events.some((e) => !e.allDay && sameMinute(parseEventTime(e.start), start) && e.title.includes(c.name));
      if (dup) continue;
      classes.push({ key: `${c.id}|${s.date}|${s.slot.start}`, courseId: c.id, name: c.name, room: s.slot.room, date: s.date, start: s.slot.start, end: s.slot.end, color: c.color });
    }
  }

  return {
    loadedAt: Date.now(),
    events: ev.events,
    eventsError: ev.error,
    calendars,
    classes,
    courses: activeCourses,
    due,
    ideas: ideas.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    submissions: subs,
    projects: activeProjects,
    anniversaries: anniversaries(marks, new Date(), 14),
    hasContent: activeProjects.length + activeCourses.length + subs.length + ideas.length > 0,
  };
}

// ---------------------------------------------------------------- one day

export interface DayEntry {
  key: string;
  kind: "event" | "class";
  title: string;
  sub: string;
  start: Date;
  end: Date;
  allDay: boolean;
  color: string;
  event?: CalEvent;
  cls?: ClassItem;
  /** An event over several days: which day of how many this is. */
  span?: { n: number; total: number };
}

/** Events and classes of one day, all-day ones first, then by start time. */
export function dayEntries(data: MobileData, day: Date): DayEntry[] {
  const d0 = startOfDay(day);
  const d1 = addDays(d0, 1);
  const key = ymd(d0);
  const out: DayEntry[] = [];
  for (const e of data.events) {
    const s = parseEventTime(e.start);
    const en = parseEventTime(e.end);
    if (e.allDay ? !(e.start <= key && key < e.end) : !(s < d1 && en > d0)) continue;
    const span = dayOfEvent(e, d0) ?? undefined;
    // The middle days of a timed event over several days read as all day.
    const allDay = e.allDay || (!!span && span.n > 1 && span.n < span.total);
    out.push({ key: `e|${e.account}|${e.calendarId}|${e.id}`, kind: "event", title: e.title, sub: e.location ?? "", start: s, end: en, allDay, color: e.color, event: e, span });
  }
  for (const c of data.classes) {
    if (c.date !== key) continue;
    out.push({
      key: `c|${c.key}`,
      kind: "class",
      title: c.name,
      sub: c.room,
      start: new Date(`${c.date}T${c.start}`),
      end: new Date(`${c.date}T${c.end || c.start}`),
      allDay: false,
      color: c.color,
      cls: c,
    });
  }
  return out.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime());
}

// ---------------------------------------------------------------- due dates

export type DueGroup = "overdue" | "today" | "tomorrow" | "week" | "later" | "none";

export function dueGroup(item: DueItem, now = new Date()): DueGroup {
  if (!item.due) return "none";
  const n = differenceInCalendarDays(fromYmd(item.due), now);
  if (n < 0) return "overdue";
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n <= 7) return "week";
  return "later";
}

export const dueInDays = (item: DueItem, now = new Date()) => (item.due ? differenceInCalendarDays(fromYmd(item.due), now) : null);

/** Tick an item off (or back on) in its own file. Submissions have no done state. */
export async function setDueDone(item: DueItem, done: boolean): Promise<void> {
  const r = item.ref;
  if (item.kind === "card" && r.projectId && r.cardId) {
    await api.taskSetDone(r.projectId, r.cardId, done);
  } else if (item.kind === "assignment" && r.courseId && r.taskId) {
    const dir = courseTasksDir(r.courseId);
    const rec = (await api.recordsList(dir)).find((x) => x.id === r.taskId);
    if (rec) await api.recordSave(dir, fromTask({ ...toTask(rec), status: done ? "submitted" : "todo" }));
  } else if (item.kind === "action" && r.projectId && r.pageId && r.actionId) {
    const dir = pagesDir(r.projectId);
    const rec = (await api.recordsList(dir)).find((x) => x.id === r.pageId);
    if (!rec) return;
    const page = toPage(rec);
    if (!page.meet) return;
    page.meet = { ...page.meet, actions: page.meet.actions.map((a) => (a.id === r.actionId ? { ...a, done } : a)) };
    await api.recordSave(dir, fromPage(page));
  }
}
