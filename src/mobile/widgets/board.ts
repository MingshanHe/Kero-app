// Research at a glance for the home-screen widget: how far each project is, what was done
// this week, focus today, the journal streak and the next deadline. The numbers are the
// computer's command center's (lib/dashboard.ts) over the same files; the widget only draws.
import { api } from "../../lib/api";
import type { TFn } from "../../i18n";
import { computeStats } from "../../lib/dashboard";
import { sessionsBetween } from "../../lib/focus";
import { toPage } from "../../lib/notebook";
import { expItem, parseDay, taskItem, weekStart, type PlanItem } from "../../lib/plan";
import { toCard, today as todayStr } from "../../lib/records";
import { KIND_COLOR, type MobileData } from "../data";

/** The board's part of the widget snapshot (decoded by KeroWidget.swift: keep the names). */
export interface BoardPart {
  title: string;
  projects: { name: string; color: string; done: number; total: number; note: string }[];
  stats: { label: string; value: string; today?: boolean }[];
  deadline?: { title: string; day: number; color: string };
  deadlineLabel: string;
  dueToday: string;
  dueTomorrow: string;
  /** With "{n}" left in: the widget counts the days itself, so it is right every morning. */
  dueIn: string;
  dueAgo: string;
  empty: string;
  /** Start of the day the numbers were worked out. */
  day: number;
}

/** "1h20" / "45m" */
const clock = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, "0")}` : `${Math.round(min)}m`);

/** This month and the ones before it ("2026-12", "2026-11"…): where the journal streak is counted. */
function lastMonths(today: string, n: number): string[] {
  const d = parseDay(`${today.slice(0, 7)}-01`);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}

export async function boardPart(data: MobileData, t: TFn): Promise<BoardPart> {
  const today = todayStr();
  const [recs, sessions, journal] = await Promise.all([
    api.overview().catch(() => []),
    sessionsBetween(weekStart(today), today).catch(() => []),
    Promise.all(lastMonths(today, 4).map((m) => api.journalMonth(m).catch(() => [] as string[]))).then((x) => x.flat()),
  ]);
  // Every task and experiment of the active projects, read the way the board reads them.
  const byId = new Map(data.projects.map((p) => [p.id, p]));
  const items: PlanItem[] = [];
  for (const r of recs) {
    const p = byId.get(r.project);
    if (!p) continue;
    const rec = { id: r.id, meta: r.meta, body: "" };
    const it = r.dir === "cards" ? taskItem(p, toCard(rec)) : expItem(p, toPage(rec));
    if (it) items.push(it);
  }
  const s = computeStats({ today, items, projects: data.projects, submissions: data.submissions, sessions, journal, papers: null, radar: null, events: null, focusGoal: 240 });

  // Projects with something in them, the ones that need a look first (the command center's order).
  const withItems = s.projects.filter((p) => p.total > 0);
  const projects = (withItems.length ? withItems : s.projects).slice(0, 5).map((p) => ({
    name: p.name,
    color: p.color || KIND_COLOR.card,
    done: p.done,
    total: p.total,
    note: p.doing > 0 ? t("k.wg.board.doing", { n: p.doing }) : "",
  }));
  const next = s.deadlines[0];
  return {
    title: t("k.wg.board.title"),
    projects,
    stats: [
      { label: t("k.wg.board.week"), value: String(s.week.done) },
      { label: t("k.wg.board.focus"), value: clock(s.focus?.today ?? 0), today: true },
      { label: t("k.wg.board.streak"), value: t("k.wg.board.days", { n: s.journal?.streak ?? 0 }) },
    ],
    deadline: next
      ? {
          title: next.title,
          day: parseDay(next.day).getTime(),
          color: next.kind === "submission" ? KIND_COLOR.submission : (next.projectId && byId.get(next.projectId)?.color) || KIND_COLOR.card,
        }
      : undefined,
    deadlineLabel: t("k.wg.board.next"),
    dueToday: t("m.due.today"),
    dueTomorrow: t("m.due.tomorrow"),
    dueIn: t("m.due.inDays"),
    dueAgo: t("m.due.daysAgo"),
    empty: t("k.wg.board.empty"),
    day: parseDay(today).getTime(),
  };
}
