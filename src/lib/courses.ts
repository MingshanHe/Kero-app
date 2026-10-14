// Courses: courses/<id>.md (the course), courses/<id>/pages (lecture notes and other pages),
// courses/<id>/tasks (assignments and exams), courses/<id>/files (textbooks, slides) and
// courses/<id>/assets (images in notes).
import { addDays, getISODay } from "date-fns";
import { fromYmd, ymd } from "./dates";
import type { Highlight, RecordFile } from "./types";

export const COURSES_DIR = "courses";
export const coursePagesDir = (id: string) => `courses/${id}/pages`;
export const courseTasksDir = (id: string) => `courses/${id}/tasks`;
export const courseFilesDir = (id: string) => `courses/${id}/files`;
export const courseAssetsDir = (id: string) => `courses/${id}/assets`;
export const courseLink = (id: string, rest = "") => `kero://course/${id}${rest ? `/${rest}` : ""}`;
export const bookLink = (id: string, file: string, page?: number) => `kero://course/${id}/book/${file}${page ? `#page=${page}` : ""}`;

export const COURSE_COLORS = ["#3b82f6", "#e5484d", "#22a06b", "#f59e0b", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"];

export interface CourseSlot {
  /** ISO weekday: 1 = Monday … 7 = Sunday. */
  day: number;
  start: string;
  end: string;
  room: string;
}

export interface Textbook {
  /** Stored file name in courses/<id>/files. */
  file: string;
  title: string;
  size: number;
  /** Last page read. */
  page: number;
  addedAt: string;
}

export interface Course {
  id: string;
  name: string;
  code: string;
  teacher: string;
  term: string;
  color: string;
  slots: CourseSlot[];
  startDate: string;
  endDate: string;
  credits: string;
  url: string;
  papers: string[];
  books: Textbook[];
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  /** Description / syllabus notes. */
  body: string;
}

export interface CoursePage {
  id: string;
  title: string;
  /** Lecture date ("" for a free page). */
  date: string;
  order: number;
  createdAt: string;
  updatedAt: string;
  body: string;
}

export type TaskKind = "assignment" | "exam" | "quiz" | "project";
export type TaskStatus = "todo" | "doing" | "submitted" | "graded";
export const TASK_KINDS: TaskKind[] = ["assignment", "exam", "quiz", "project"];
export const TASK_STATUSES: TaskStatus[] = ["todo", "doing", "submitted", "graded"];

export interface CourseTask {
  id: string;
  title: string;
  kind: TaskKind;
  due: string;
  time: string;
  status: TaskStatus;
  score: string;
  weight: string;
  createdAt: string;
  updatedAt: string;
  body: string;
}

export interface BookNotes {
  highlights: Highlight[];
  bookmarks: number[];
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, d = 0) => (typeof v === "number" && isFinite(v) ? v : d);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function toCourse(r: RecordFile): Course {
  const m = r.meta;
  return {
    id: r.id,
    name: str(m.name),
    code: str(m.code),
    teacher: str(m.teacher),
    term: str(m.term),
    color: str(m.color) || COURSE_COLORS[0],
    slots: arr(m.slots)
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x) => ({ day: Math.min(7, Math.max(1, num(x.day, 1))), start: str(x.start), end: str(x.end), room: str(x.room) })),
    startDate: str(m.startDate),
    endDate: str(m.endDate),
    credits: str(m.credits),
    url: str(m.url),
    papers: arr(m.papers).filter((x): x is string => typeof x === "string"),
    books: arr(m.books)
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as Record<string, unknown>).file === "string")
      .map((x) => ({ file: str(x.file), title: str(x.title) || str(x.file), size: num(x.size), page: num(x.page, 1), addedAt: str(x.addedAt) })),
    archived: !!m.archived,
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    body: r.body,
  };
}

export function fromCourse(c: Course): RecordFile {
  const { id, body, ...meta } = c;
  return { id, body, meta: { ...meta, updatedAt: new Date().toISOString() } };
}

export function toCoursePage(r: RecordFile): CoursePage {
  const m = r.meta;
  return { id: r.id, title: str(m.title), date: str(m.date), order: num(m.order), createdAt: str(m.createdAt), updatedAt: str(m.updatedAt), body: r.body };
}

export function fromCoursePage(p: CoursePage): RecordFile {
  const { id, body, ...meta } = p;
  return { id, body, meta: { ...meta, updatedAt: new Date().toISOString() } };
}

export function toTask(r: RecordFile): CourseTask {
  const m = r.meta;
  return {
    id: r.id,
    title: str(m.title),
    kind: TASK_KINDS.includes(m.kind as TaskKind) ? (m.kind as TaskKind) : "assignment",
    due: str(m.due),
    time: str(m.time),
    status: TASK_STATUSES.includes(m.status as TaskStatus) ? (m.status as TaskStatus) : "todo",
    score: str(m.score),
    weight: str(m.weight),
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    body: r.body,
  };
}

export function fromTask(t: CourseTask): RecordFile {
  const { id, body, ...meta } = t;
  return { id, body, meta: { ...meta, updatedAt: new Date().toISOString() } };
}

export function emptyCourse(id: string, color: string): Course {
  const now = new Date().toISOString();
  return { id, name: "", code: "", teacher: "", term: "", color, slots: [], startDate: "", endDate: "", credits: "", url: "", papers: [], books: [], archived: false, createdAt: now, updatedAt: now, body: "" };
}

export interface Session {
  /** 1-based lecture number. */
  n: number;
  date: string;
  slot: CourseSlot;
}

/** Every class meeting between the first and last day, in order. */
export function sessions(c: Course): Session[] {
  if (!c.startDate || !c.endDate || !c.slots.length || c.endDate < c.startDate) return [];
  const out: Omit<Session, "n">[] = [];
  let d = fromYmd(c.startDate);
  const end = fromYmd(c.endDate);
  for (let i = 0; d <= end && i < 800; i++, d = addDays(d, 1)) {
    const wd = getISODay(d);
    for (const slot of c.slots) if (slot.day === wd) out.push({ date: ymd(d), slot });
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.slot.start.localeCompare(b.slot.start));
  return out.map((s, i) => ({ ...s, n: i + 1 }));
}

/** The next class (today's counts until it has ended). */
export function nextSession(c: Course, now = new Date()): Session | null {
  const today = ymd(now);
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return sessions(c).find((s) => s.date > today || (s.date === today && (s.slot.end || s.slot.start || "23:59") > hhmm)) ?? null;
}

/** Weekly repeating events for the class times, ready for Google Calendar. */
export function classEvents(c: Course, account: string, calendarId = "primary") {
  if (!c.startDate || !c.endDate) return [];
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const until = `${c.endDate.replace(/-/g, "")}T235959Z`;
  return c.slots
    .filter((s) => s.start && s.end)
    .map((s) => {
      let d = fromYmd(c.startDate);
      while (getISODay(d) !== s.day) d = addDays(d, 1);
      const day = ymd(d);
      return {
        account,
        calendarId,
        title: c.name || c.code,
        start: `${day}T${s.start}:00`,
        end: `${day}T${s.end}:00`,
        allDay: false,
        location: s.room,
        description: [c.code, c.teacher].filter(Boolean).join(" · "),
        recurrence: [`RRULE:FREQ=WEEKLY;UNTIL=${until}`],
        timeZone: tz,
      };
    });
}

export const fileSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
