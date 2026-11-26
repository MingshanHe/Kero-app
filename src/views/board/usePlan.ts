// The overview board's data: every task and experiment of the active projects (one Rust call,
// no texts), kept fresh when projects change, and the changes the board makes (status, dates),
// written as small patches so a page's text is never touched.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { toCard, toSubmission, SUBMISSIONS_DIR } from "../../lib/records";
import { toPage } from "../../lib/notebook";
import { columnFor, expItem, stampCard, stampExp, taskItem, type PlanItem, type PlanState } from "../../lib/plan";
import type { Experiment, Project, Submission } from "../../lib/types";
import { emitPluginEvent } from "../../lib/plugins/host";

export interface Milestone {
  day: string;
  title: string;
  projectId?: string;
}

export interface PlanData {
  projects: Project[];
  items: PlanItem[];
  milestones: Milestone[];
  /** Every submission (for the command center's pipeline). */
  submissions: Submission[];
  loaded: boolean;
  error: string | null;
  reload: () => Promise<void>;
  setState: (it: PlanItem, state: PlanState) => Promise<void>;
  setDates: (it: PlanItem, start: string, end: string) => Promise<void>;
}

const EXP_STATUS: Record<PlanState, Experiment["status"]> = { plan: "planned", doing: "running", done: "done" };

export function usePlan(enabled = true): PlanData {
  const [projects, setProjects] = useState<Project[]>([]);
  const [items, setItems] = useState<PlanItem[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  const reload = useCallback(async () => {
    try {
      const [ps, recs, subs] = await Promise.all([api.projectsList(), api.overview(), api.recordsList(SUBMISSIONS_DIR).catch(() => [])]);
      const active = ps.filter((p) => !p.archived);
      const byId = new Map(active.map((p) => [p.id, p]));
      const out: PlanItem[] = [];
      for (const r of recs) {
        const p = byId.get(r.project);
        if (!p) continue;
        const rec = { id: r.id, meta: r.meta, body: "" };
        const it = r.dir === "cards" ? taskItem(p, toCard(rec)) : expItem(p, toPage(rec));
        if (it) out.push(it);
      }
      const all = subs.map(toSubmission);
      setProjects(active);
      setItems(out);
      setSubmissions(all);
      setMilestones(
        all
          .filter((s) => s.deadline && !["accepted", "rejected", "withdrawn"].includes(s.status))
          .map((s) => ({ day: s.deadline, title: `${s.venue ? `${s.venue} · ` : ""}${s.title}`, projectId: s.projectId || undefined })),
      );
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void reload();
    let un: (() => void) | undefined;
    let alive = true;
    let timer: number | undefined;
    void api
      .onVaultChanged((paths) => {
        if (!paths.some((p) => p.startsWith("projects/") || p.startsWith("submissions/"))) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void reload(), 700);
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      window.clearTimeout(timer);
      un?.();
    };
  }, [enabled, reload]);

  /** Show the change right away, write it, and put things back if it fails. */
  const apply = useCallback(
    async (next: PlanItem, dir: string, patch: Record<string, unknown>) => {
      const before = itemsRef.current;
      setItems((xs) => xs.map((x) => (x.key === next.key ? next : x)));
      try {
        await api.recordPatch(dir, next.id, patch);
      } catch (e) {
        setItems(before);
        setError(errorText(e));
      }
    },
    [],
  );

  const setState = useCallback(
    async (it: PlanItem, state: PlanState) => {
      if (it.state === state) return;
      const project = projectsRef.current.find((p) => p.id === it.projectId);
      if (!project) return;
      if (it.kind === "task" && it.card) {
        const col = columnFor(project, state);
        if (!col) {
          setError(`${project.name}: no column for this state`);
          return;
        }
        const last = itemsRef.current.filter((x) => x.projectId === it.projectId && x.kind === "task" && x.card?.column === col.id).reduce((m, x) => Math.max(m, x.card!.order), 0);
        const card = stampCard({ ...it.card, column: col.id, order: last + 1000 }, it.card, project);
        if (card.doneAt && !it.card.doneAt) emitPluginEvent("task.done", { projectId: project.id, id: card.id, title: card.title });
        await apply(taskItem(project, card), `projects/${project.id}/cards`, { column: col.id, order: card.order, start: card.start ?? null, doneAt: card.doneAt ?? null });
      } else if (it.page?.exp) {
        const exp = stampExp({ ...it.page.exp, status: EXP_STATUS[state] }, it.page.exp);
        const page = { ...it.page, exp };
        const next = expItem(project, page);
        if (next) await apply(next, `projects/${project.id}/pages`, { "exp.status": exp.status, "exp.date": exp.date, "exp.end": exp.end ?? null });
      }
    },
    [apply],
  );

  const setDates = useCallback(
    async (it: PlanItem, start: string, end: string) => {
      const project = projectsRef.current.find((p) => p.id === it.projectId);
      if (!project) return;
      if (it.kind === "task" && it.card) {
        const card = { ...it.card, start: start || undefined, due: end };
        await apply(taskItem(project, card), `projects/${project.id}/cards`, { start: start || null, due: end });
      } else if (it.page?.exp) {
        const page = { ...it.page, exp: { ...it.page.exp, date: start, end: end || undefined } };
        const next = expItem(project, page);
        if (next) await apply(next, `projects/${project.id}/pages`, { "exp.date": start, "exp.end": end || null });
      }
    },
    [apply],
  );

  return { projects, items, milestones, submissions, loaded, error, reload, setState, setDates };
}
