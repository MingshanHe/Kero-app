// Tasks and experiments of all projects as one plan: planned / in progress / done, with day-level
// dates for the overview board and the timeline.
//
// - Task: start = card.start, end = card.due; its state comes from the kind of its column.
// - Experiment: start = exp.date, end = exp.end; planned → planned, running → in progress,
//   done / failed → done.
// Dates are local "YYYY-MM-DD" strings, compared as strings (no time zones involved).
import type { Card, Column, ColumnKind, Experiment, NotePage, Project } from "./types";
import { today } from "./records";

export type PlanState = ColumnKind;
export const PLAN_STATES: PlanState[] = ["plan", "doing", "done"];

const DONE_WORDS = /(done|finish|complete|closed|完成|已完成|結束|结束|完了|済|완료|끝)/i;
const DOING_WORDS = /(doing|progress|wip|active|review|进行|進行|进行中|做|対応中|作業中|진행)/i;

/** What a column stands for: set by hand, or guessed from its id and name. */
export function columnKind(col: Column): PlanState {
  if (col.kind === "plan" || col.kind === "doing" || col.kind === "done") return col.kind;
  if (col.id === "done") return "done";
  if (col.id === "doing") return "doing";
  if (col.id === "todo") return "plan";
  if (DONE_WORDS.test(col.name)) return "done";
  if (DOING_WORDS.test(col.name)) return "doing";
  return "plan";
}

export function cardState(card: Card, project: Project): PlanState {
  const col = project.columns.find((c) => c.id === card.column) ?? project.columns[0];
  return col ? columnKind(col) : "plan";
}

export function expState(exp: Experiment): PlanState {
  return exp.status === "running" ? "doing" : exp.status === "done" || exp.status === "failed" ? "done" : "plan";
}

/** The first column of a kind (where a card moved to that state goes). */
export function columnFor(project: Project, state: PlanState): Column | undefined {
  return project.columns.find((c) => columnKind(c) === state);
}

/** Dates that follow from a change of column: started today, done today. */
export function stampCard(next: Card, prev: Card | undefined, project: Project, day = today()): Card {
  const was = prev ? cardState(prev, project) : "plan";
  const now = cardState(next, project);
  if (was === now && prev) return next;
  const out = { ...next };
  if (now === "doing" && !out.start) out.start = day;
  if (now === "done") {
    if (!out.doneAt) out.doneAt = day;
    if (!out.start) out.start = day;
  } else if (out.doneAt) {
    out.doneAt = undefined;
  }
  return out;
}

/** The same for experiments: running → started today, done / failed → ended today. */
export function stampExp(next: Experiment, prev: Experiment | undefined, day = today()): Experiment {
  if (prev && prev.status === next.status) return next;
  const out = { ...next };
  if (next.status === "running" && !out.date) out.date = day;
  if ((next.status === "done" || next.status === "failed") && !out.end) {
    out.end = day;
    if (!out.date) out.date = day;
  }
  return out;
}

export interface PlanItem {
  /** "c:<pid>/<id>" or "e:<pid>/<id>". */
  key: string;
  kind: "task" | "experiment";
  projectId: string;
  id: string;
  title: string;
  state: PlanState;
  failed: boolean;
  /** YYYY-MM-DD or "". */
  start: string;
  end: string;
  /** When it was done (tasks: doneAt; experiments: end); for "done in the last two weeks". */
  doneOn: string;
  labels: string[];
  /** Column order within the project, then creation. */
  order: number;
  card?: Card;
  page?: NotePage;
}

export function taskItem(project: Project, card: Card): PlanItem {
  const state = cardState(card, project);
  return {
    key: `c:${project.id}/${card.id}`,
    kind: "task",
    projectId: project.id,
    id: card.id,
    title: card.title,
    state,
    failed: false,
    start: card.start ?? "",
    end: card.due ?? "",
    doneOn: state === "done" ? card.doneAt || card.updatedAt.slice(0, 10) : "",
    labels: card.labels,
    order: card.order,
    card,
  };
}

export function expItem(project: Project, page: NotePage): PlanItem | null {
  if (page.type !== "experiment" || !page.exp) return null;
  const state = expState(page.exp);
  return {
    key: `e:${project.id}/${page.id}`,
    kind: "experiment",
    projectId: project.id,
    id: page.id,
    title: page.title,
    state,
    failed: page.exp.status === "failed",
    start: page.exp.date ?? "",
    end: page.exp.end ?? "",
    doneOn: state === "done" ? page.exp.end || page.updatedAt.slice(0, 10) : "",
    labels: [],
    order: page.order,
    page,
  };
}

/** Not done and its last day has passed. */
export const isOverdue = (it: PlanItem, day = today()) => it.state !== "done" && !!it.end && it.end < day;

/** Bar of an item on the timeline: [first, last] day, or null when it has no dates. */
export function span(it: PlanItem): [string, string] | null {
  const a = it.start || it.end;
  const b = it.end || it.start;
  if (!a) return null;
  return a <= b ? [a, b] : [b, a];
}

// ---------------------------------------------------------------- day arithmetic (local dates)

export function parseDay(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function dayStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDays(s: string, n: number): string {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return dayStr(d);
}

/** Whole days from a to b (b - a), safe across daylight-saving changes. */
export function daysBetween(a: string, b: string): number {
  const x = parseDay(a);
  const y = parseDay(b);
  return Math.round((Date.UTC(y.getFullYear(), y.getMonth(), y.getDate()) - Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())) / 86400_000);
}

/** Monday of the week of `s`. */
export function weekStart(s: string): string {
  const d = parseDay(s);
  const back = (d.getDay() + 6) % 7;
  return addDays(s, -back);
}
