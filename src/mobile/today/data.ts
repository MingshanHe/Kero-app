// What Today's dashboard is computed from: every project's tasks and experiments,
// focus sessions, journal days, the library and the radar's day files. The same
// inputs the computer's command center reads; the numbers come from lib/dashboard.
import { api } from "../../lib/api";
import type { RadarDay } from "../../lib/dashboard";
import { sessionsBetween } from "../../lib/focus";
import { toPage } from "../../lib/notebook";
import { addDays, expItem, parseDay, taskItem, weekStart, type PlanItem } from "../../lib/plan";
import { loadProfile, recentDayFiles } from "../../lib/radar/model";
import { best, MUST, WORTH } from "../../lib/radar/run";
import { toCard, today as todayStr } from "../../lib/records";
import { monthsBetween } from "../../lib/timeStats";
import type { FocusSession, PaperMeta, Project } from "../../lib/types";

/** Which modules are in use on this phone: one that is off is not read. */
export interface DashOn {
  board: boolean;
  focus: boolean;
  journal: boolean;
  library: boolean;
  radar: boolean;
}

export interface DashData {
  /** Active projects. */
  projects: Project[];
  /** Their tasks and experiments. */
  items: PlanItem[];
  /** Focus sessions of the last 12 weeks; null when focus is off. */
  sessions: FocusSession[] | null;
  /** Days with a journal entry in the same weeks; null when the journal is off. */
  journal: string[] | null;
  papers: PaperMeta[] | null;
  /** The radar's last 14 days, newest first; null when it has no directions. */
  radar: RadarDay[] | null;
}

interface Plan {
  projects: Project[];
  items: PlanItem[];
}
const NO_PLAN: Plan = { projects: [], items: [] };

/** Read the way the board reads them (views/board/usePlan): one call, no texts. */
async function loadPlan(): Promise<Plan> {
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

/** The radar's days, counted the way the command center counts them. */
async function radarDays(): Promise<RadarDay[] | null> {
  const profile = await loadProfile().catch(() => null);
  if (!profile || !profile.directions.length) return null;
  const files = await recentDayFiles(14);
  return files.map((d) => {
    const scores = d.papers.map(best);
    return { date: d.date, fetched: d.fetched, kept: d.papers.length, must: scores.filter((s) => s >= MUST).length, worth: scores.filter((s) => s >= WORTH && s < MUST).length };
  });
}

/** Everything at once; an input that fails comes back empty and the rest still shows. */
export async function loadDash(on: DashOn): Promise<DashData> {
  const today = todayStr();
  const from = addDays(weekStart(today), -7 * 11);
  const months = monthsBetween(parseDay(from), parseDay(addDays(today, 1)));
  const [plan, sessions, journal, papers, radar] = await Promise.all([
    on.board ? loadPlan().catch(() => NO_PLAN) : NO_PLAN,
    on.focus ? sessionsBetween(from, today).catch(() => [] as FocusSession[]) : null,
    on.journal ? Promise.all(months.map((mo) => api.journalMonth(mo).catch(() => [] as string[]))).then((x) => x.flat()) : null,
    on.library ? api.libraryList().catch(() => null) : null,
    on.radar ? radarDays().catch(() => null) : null,
  ]);
  return { projects: plan.projects, items: plan.items, sessions, journal, papers, radar };
}
