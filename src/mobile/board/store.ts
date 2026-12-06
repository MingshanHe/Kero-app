// The board's plan, shared with the pages pushed over it (a card's page, the
// projects). The board page owns the data (the desktop's usePlan) and publishes
// it here: a pushed page is not a child of the board, so it cannot get it as props
// that stay fresh.
import { useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import { toCard } from "../../lib/records";
import { toPage } from "../../lib/notebook";
import { expItem, taskItem, type PlanItem, type PlanState } from "../../lib/plan";
import type { PlanData } from "../../views/board/usePlan";

let current: PlanData | null = null;
const subs = new Set<() => void>();

export function publishPlan(p: PlanData | null) {
  current = p;
  subs.forEach((f) => f());
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
const snapshot = () => current;

/** The plan of the board page underneath (null when there is none). */
export const usePublishedPlan = (): PlanData | null => useSyncExternalStore(subscribe, snapshot);

// Something was changed on the board: the hub tile's count is stale.
let changed = false;
export function takeChanged(): boolean {
  const c = changed;
  changed = false;
  return c;
}

export function moveTo(plan: PlanData, it: PlanItem, state: PlanState) {
  if (it.state === state) return;
  changed = true;
  void plan.setState(it, state);
}

/** "12-01 → 12-08", one day, or "" when it has no dates. */
export function dateText(it: PlanItem): string {
  const a = it.start ? it.start.slice(5) : "";
  const b = it.end ? it.end.slice(5) : "";
  return a && b && a !== b ? `${a} → ${b}` : a || b;
}

/** How many things are in progress (the hub tile): read the way usePlan reads them. */
export async function countDoing(): Promise<number> {
  const [projects, recs] = await Promise.all([api.projectsList(), api.overview()]);
  const byId = new Map(projects.filter((p) => !p.archived).map((p) => [p.id, p]));
  let n = 0;
  for (const r of recs) {
    const p = byId.get(r.project);
    if (!p) continue;
    const rec = { id: r.id, meta: r.meta, body: "" };
    const it = r.dir === "cards" ? taskItem(p, toCard(rec)) : expItem(p, toPage(rec));
    if (it?.state === "doing") n++;
  }
  return n;
}
