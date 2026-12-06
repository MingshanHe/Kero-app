// Courses on the phone: what is loaded, this week's classes and the two writes
// (tick an assignment, add one). Formats and the write path are the desktop's
// (lib/courses.ts, and setDueDone in ../data.ts for the tick).
import { differenceInCalendarDays, getISODay } from "date-fns";
import type { Fmt, TFn } from "../../i18n";
import { api } from "../../lib/api";
import { COURSES_DIR, coursePagesDir, courseTasksDir, fromTask, nextSession, toCourse, toCoursePage, toTask, type Course, type CoursePage, type CourseSlot, type CourseTask, type Session, type TaskKind } from "../../lib/courses";
import { fromYmd, weekDays, ymd } from "../../lib/dates";
import { newId, today } from "../../lib/records";
import { setDueDone, type DueItem } from "../data";

export const COURSES_KEY = "courses";
export const tasksKey = (courseId: string) => `courses.tasks.${courseId}`;
export const pagesKey = (courseId: string) => `courses.pages.${courseId}`;

/** Every course that is not archived, by name. */
export const loadCourses = async (): Promise<Course[]> =>
  (await api.recordsList(COURSES_DIR))
    .map(toCourse)
    .filter((c) => !c.archived)
    .sort((a, b) => a.name.localeCompare(b.name));

/** Still running: no last day, or the last day has not passed. */
export const isCurrent = (c: Course) => !c.endDate || c.endDate >= today();

export const loadTasks = async (courseId: string): Promise<CourseTask[]> => (await api.recordsList(courseTasksDir(courseId))).map(toTask);

/** Notes, the newest lecture first. */
export const loadPages = async (courseId: string): Promise<CoursePage[]> =>
  (await api.recordsList(coursePagesDir(courseId))).map(toCoursePage).sort((a, b) => (b.date || b.createdAt.slice(0, 10)).localeCompare(a.date || a.createdAt.slice(0, 10)) || a.order - b.order);

export const isDone = (x: CourseTask) => x.status === "submitted" || x.status === "graded";

/** Tick an assignment off (or back on), the way the to-do list does. */
export function setTaskDone(course: Course, task: CourseTask, done: boolean): Promise<void> {
  const item: DueItem = { key: `task|${course.id}|${task.id}`, kind: "assignment", title: task.title, sub: course.name, due: task.due, time: task.time, color: course.color, ref: { courseId: course.id, taskId: task.id } };
  return setDueDone(item, done);
}

export async function addTask(courseId: string, title: string, kind: TaskKind, due: string, time: string): Promise<void> {
  const now = new Date().toISOString();
  const x: CourseTask = { id: newId("ct"), title, kind, due, time, status: "todo", score: "", weight: "", createdAt: now, updatedAt: now, body: "" };
  await api.recordSave(courseTasksDir(courseId), fromTask(x));
}

export interface WeekClass {
  course: Course;
  slot: CourseSlot;
}
export interface WeekDay {
  date: Date;
  classes: WeekClass[];
}

/** Monday to Sunday of this week, each with its classes in order. */
export function weekTimetable(courses: Course[], now = new Date()): WeekDay[] {
  return weekDays(now).map((date) => {
    const key = ymd(date);
    const wd = getISODay(date);
    const classes = courses
      .filter((c) => !(c.startDate && key < c.startDate) && !(c.endDate && key > c.endDate))
      .flatMap((course) => course.slots.filter((slot) => slot.day === wd && slot.start).map((slot) => ({ course, slot })))
      .sort((a, b) => a.slot.start.localeCompare(b.slot.start));
    return { date, classes };
  });
}

/** The class that comes first among these courses. */
export function nextClass(courses: Course[], now = new Date()): { course: Course; session: Session } | null {
  let best: { course: Course; session: Session } | null = null;
  for (const course of courses) {
    const session = nextSession(course, now);
    if (!session) continue;
    if (!best || `${session.date} ${session.slot.start}` < `${best.session.date} ${best.session.slot.start}`) best = { course, session };
  }
  return best;
}

/** "今天 10:00" / "周三 10:00" / "12月9日 10:00". */
export function sessionLabel(s: Session, t: TFn, fmt: Fmt, now = new Date()): string {
  const d = fromYmd(s.date);
  const n = differenceInCalendarDays(d, now);
  const day = n === 0 ? t("m.due.today") : n === 1 ? t("m.due.tomorrow") : n > 1 && n < 7 ? fmt.weekdayShort(d) : fmt.monthDay(d);
  return `${day} ${s.slot.start}`.trim();
}
