import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { BookOpen, CalendarClock, Mail, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { cardsDir, daysUntil, fromCard, newId, toCard, today } from "../../lib/records";
import type { AppInfo, Card, JumpTarget, PaperMeta, Project, SearchHit } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { CardModal } from "./CardModal";
import { ProjectOverview, ProjectPapers, ProjectTabsBar, projectPaperIds, type ProjectTab } from "./ProjectTabs";
import { ProjectNotebook } from "./ProjectNotebook";
import { ProjectExperiments } from "./ProjectExperiments";
import { ProjectMeetings } from "./ProjectMeetings";
import { MeetingKindsModal } from "./MeetingForm";
import { newMeeting, useMeetingKinds } from "../../lib/meetings";
import { ProjectCode } from "./ProjectCode";
import { ProjectShare } from "./ProjectShare";
import { ProjectReport } from "./ProjectReport";
import { ProjectManuscripts } from "./ProjectManuscripts";
import { parseMsKey, useManuscripts, type MsTarget } from "../../lib/manuscripts";
import { usePages } from "./usePages";
import type { KeroLink } from "../../lib/notebook";
import { PaneResizer } from "../../components/PaneResizer";
import { findPageProject, movePages, previewMove } from "../../lib/nbMove";
import { showToast } from "../../components/Toast";
import { setMainLocation } from "../../lib/noteWindows";
import { pageLink } from "../../lib/notebook";
import { columnKind, expItem, PLAN_STATES, stampCard, taskItem, type PlanState } from "../../lib/plan";
import { emitPluginEvent, usePlugins } from "../../lib/plugins/host";
import { parseProjectTemplate, text as ptext } from "../../lib/plugins/manifest";
import { Timeline } from "../board/Timeline";

const PROJECT_COLORS = ["#2a9d6a", "#3b6fe0", "#7c5ce0", "#e07a2e", "#d6458f", "#1597a5", "#5f6b7a"];

interface Drag {
  card: Card;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  active: boolean;
  overCol: string | null;
  overIndex: number;
}

export function ProjectsView({
  info,
  onInfo,
  jump,
  onOpenHit,
  onOpenSettings,
  onOpenLink,
}: {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
  jump: JumpTarget | null;
  onOpenHit: (h: SearchHit) => void;
  onOpenSettings: () => void;
  onOpenLink: (link: KeroLink) => void;
}) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<ProjectTab>("overview");
  const [kinds, saveKinds] = useMeetingKinds();
  const [kindsOpen, setKindsOpen] = useState(false);
  const [pageId, setPageId] = useState<string | null>(null);
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const [openCard, setOpenCard] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newProject, setNewProject] = useState<string | null>(null);
  /** "<plugin>/<template>" chosen for the next new project ("" = empty). */
  const [template, setTemplate] = useState("");
  const plugins = usePlugins();
  const templates = (plugins?.entries ?? []).flatMap((e) => (e.manifest && !e.blocked ? e.manifest.contributes.projectTemplates.map((tp) => ({ key: `${e.info.id}/${tp.id}`, name: ptext(tp.name, lang), pluginId: e.info.id, file: tp.file })) : []));
  const loadProjectTemplate = async (key: string) => {
    const tp = templates.find((x) => x.key === key);
    if (!tp) return null;
    return parseProjectTemplate(await api.pluginFile(tp.pluginId, tp.file), lang);
  };
  const [adding, setAdding] = useState<{ col: string; title: string } | null>(null);
  const [editingCol, setEditingCol] = useState<{ id: string; name: string } | null>(null);
  const [menu, setMenu] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const colRefs = useRef(new Map<string, HTMLDivElement>());
  const project = projects.find((p) => p.id === projectId) ?? null;
  const nb = usePages(projectId, t("nb.firstPage"));
  const mss = useManuscripts(projectId);
  const [msTarget, setMsTarget] = useState<MsTarget | null>(null);
  const openPage = useCallback((id: string) => {
    setPageId(id);
    setTab("notebook");
  }, []);

  // Tell note windows what is open here (they can insert a link to it).
  const shownPage = nb.pages.find((p) => p.id === pageId);
  useEffect(() => {
    if (tab === "notebook" && projectId && shownPage) setMainLocation(pageLink(projectId, shownPage.id), shownPage.title || t("nb.untitled"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, projectId, shownPage?.id, shownPage?.title]);

  // "Appears in the research story" on a note: show that box on the overview.
  const [storyFocus, setStoryFocus] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ pid: string; node: string }>).detail;
      if (!d) return;
      setProjectId(d.pid);
      setTab("overview");
      window.setTimeout(() => setStoryFocus({ id: d.node, n: Date.now() }), 150);
    };
    window.addEventListener("kero-story-focus", on);
    return () => window.removeEventListener("kero-story-focus", on);
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const ps = await api.projectsList();
      setProjects(ps);
      setProjectId((cur) => (cur && ps.some((p) => p.id === cur) ? cur : ps.find((p) => !p.archived)?.id ?? null));
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  const loadCards = useCallback(async (pid: string) => {
    try {
      setCards((await api.recordsList(cardsDir(pid))).map(toCard));
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const loadPapers = useCallback(() => {
    api.libraryList().then(setPapers).catch(() => {});
  }, []);
  useEffect(() => {
    loadPapers();
  }, [loadPapers]);

  useEffect(() => {
    if (projectId) void loadCards(projectId);
    else setCards([]);
  }, [projectId, loadCards]);

  useEffect(() => {
    if (!jump) return;
    if (jump.kind === "card") {
      const [pid, cid] = jump.key.split("/");
      setProjectId(pid);
      setOpenCard(cid);
      setTab("board");
    } else if (jump.kind === "project") {
      setProjectId(jump.key);
    } else if (jump.kind === "manuscript") {
      // "pid/mid#v=3&page=5&q=…"
      const slash = jump.key.indexOf("/");
      if (slash > 0) {
        setProjectId(jump.key.slice(0, slash));
        setTab("manuscripts");
        setMsTarget({ ...parseMsKey(jump.key.slice(slash + 1)), nonce: jump.nonce });
      }
    } else if (jump.kind === "page") {
      const [pid, id] = jump.key.split("/");
      setProjectId(pid);
      setPageId(id);
      setTab("notebook");
      // A page moved to another project: old links still find it.
      void findPageProject(id, pid, projectsRef.current).then((found) => found && found !== pid && setProjectId(found));
    }
  }, [jump]);

  // Synced changes from the other computer.
  useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    let timer: number | undefined;
    api
      .onVaultChanged((paths) => {
        if (paths.some((p) => p.startsWith("library/"))) loadPapers();
        if (!paths.some((p) => p.startsWith("projects/"))) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          void loadProjects();
          if (projectId && !dragRef.current) void loadCards(projectId);
        }, 400);
      })
      .then((u) => (disposed ? u() : (un = u)));
    return () => {
      disposed = true;
      un?.();
    };
  }, [projectId, loadProjects, loadCards, loadPapers]);

  const saveProject = async (p: Project) => {
    projectsRef.current = projectsRef.current.map((x) => (x.id === p.id ? p : x));
    setProjects((ps) => ps.map((x) => (x.id === p.id ? p : x)));
    try {
      await api.projectSave(p);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  /** Merge a change into the latest version of a project (quick successive edits don't overwrite each other). */
  const patchProject = (id: string, patch: Partial<Project>) => {
    const cur = projectsRef.current.find((x) => x.id === id);
    if (cur) void saveProject({ ...cur, ...patch });
  };

  /** Move notebook pages to another project (asks first; Undo in the toast). */
  const moveToProject = async (ids: string[], pid: string, parent: string) => {
    const from = projectsRef.current.find((x) => x.id === projectId);
    const to = projectsRef.current.find((x) => x.id === pid);
    if (!from || !to || from.id === to.id || !ids.length) return;
    const pv = previewMove(nb.pages, from, ids);
    const first = nb.pages.find((x) => x.id === pv.roots[0]);
    const name = pv.roots.length > 1 ? t("nb.picked", { n: pv.roots.length }) : first?.title || t("nb.untitled");
    const extra = pv.ids.length > pv.roots.length ? t("nb.move.withChildren", { n: pv.ids.length - pv.roots.length }) : "";
    const story = pv.storyLinks ? `\n\n${t("nb.move.storyNote", { n: pv.storyLinks })}` : "";
    if (!(await api.confirm(`${t("nb.move.projConfirm", { title: name, extra, name: to.name })}${story}`))) return;
    try {
      const done = await movePages(from, to, ids, parent, (patch) => patchProject(from.id, patch));
      if (pv.ids.includes(pageId ?? "")) setPageId(null);
      await nb.reload();
      showToast({
        text: t("nb.move.done", { name: to.name }),
        actions: [
          {
            label: t("nb.move.open"),
            onClick: () => {
              setProjectId(to.id);
              setPageId(pv.roots[0]);
              setTab("notebook");
            },
          },
          {
            label: t("common.undo"),
            onClick: () =>
              void done
                .undo()
                .then(() => nb.reload())
                .catch((e) => setError(errorText(e))),
          },
        ],
      });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const createProject = async (name: string) => {
    setNewProject(null);
    if (!name.trim()) return;
    const p: Project = {
      id: newId("pr"),
      name: name.trim(),
      color: PROJECT_COLORS[projects.length % PROJECT_COLORS.length],
      description: "",
      columns: [
        { id: "todo", name: t("proj.col.todo") },
        { id: "doing", name: t("proj.col.doing") },
        { id: "done", name: t("proj.col.done") },
      ],
      createdAt: new Date().toISOString(),
    };
    // From a template plugin: its columns, description and first tasks.
    const tpl = template ? await loadProjectTemplate(template).catch((e) => (setError(errorText(e)), null)) : null;
    setTemplate("");
    if (tpl) {
      if (tpl.columns.length) p.columns = tpl.columns;
      if (tpl.description) p.description = tpl.description;
    }
    try {
      await api.projectSave(p);
      if (tpl) {
        const now = new Date().toISOString();
        for (const [i, c] of tpl.cards.entries())
          await api.recordSave(cardsDir(p.id), fromCard({ id: newId("c"), title: c.title, column: p.columns.some((x) => x.id === c.column) ? c.column : p.columns[0].id, order: (i + 1) * 1000, due: "", labels: c.labels, papers: [], createdAt: now, updatedAt: now, body: c.body }));
      }
      setProjects((ps) => [...ps, p]);
      setProjectId(p.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const deleteProject = async () => {
    if (!project) return;
    setMenu(false);
    if (!(await api.confirm(t("proj.deleteConfirm", { name: project.name })))) return;
    try {
      await api.projectDelete(project.id);
      setProjectId(null);
      await loadProjects();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const saveCard = useCallback(
    async (card: Card) => {
      if (!projectId) return;
      // Moved to an "in progress" or "done" column: note the day (for the timeline).
      const proj = projectsRef.current.find((p) => p.id === projectId);
      const before = cardsRef.current.find((x) => x.id === card.id);
      const c = proj ? stampCard(card, before, proj) : card;
      // For plugins: a new task, a task done.
      const ev = { projectId, id: c.id, title: c.title };
      if (!before) emitPluginEvent("task.created", ev);
      else if (c.doneAt && !before.doneAt) emitPluginEvent("task.done", ev);
      setCards((cs) => (cs.some((x) => x.id === c.id) ? cs.map((x) => (x.id === c.id ? c : x)) : [...cs, c]));
      try {
        await api.recordSave(cardsDir(projectId), fromCard(c));
      } catch (e) {
        setError(errorText(e));
      }
    },
    [projectId],
  );

  const deleteCard = async (c: Card) => {
    if (!projectId) return;
    setCards((cs) => cs.filter((x) => x.id !== c.id));
    setOpenCard(null);
    try {
      await api.recordDelete(cardsDir(projectId), c.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const byColumn = useMemo(() => {
    const m = new Map<string, Card[]>();
    project?.columns.forEach((c) => m.set(c.id, []));
    const firstCol = project?.columns[0]?.id ?? "todo";
    for (const c of cards) {
      const col = m.has(c.column) ? c.column : firstCol;
      if (!m.has(col)) m.set(col, []);
      m.get(col)!.push(c);
    }
    m.forEach((list) => list.sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)));
    return m;
  }, [cards, project]);

  const addCard = async (col: string, title: string) => {
    setAdding(null);
    if (!title.trim()) return;
    const list = byColumn.get(col) ?? [];
    const now = new Date().toISOString();
    await saveCard({
      id: newId("c"),
      title: title.trim(),
      column: col,
      order: (list[list.length - 1]?.order ?? 0) + 1000,
      due: "",
      labels: [],
      papers: [],
      createdAt: now,
      updatedAt: now,
      body: "",
    });
  };

  // ---------------------------------------------------------------- columns

  const addColumn = () => {
    if (!project) return;
    setMenu(false);
    const id = newId("col");
    void saveProject({ ...project, columns: [...project.columns, { id, name: t("proj.newColumn") }] });
    setEditingCol({ id, name: t("proj.newColumn") });
  };

  const renameColumn = (id: string, name: string) => {
    setEditingCol(null);
    if (!project || !name.trim()) return;
    void saveProject({ ...project, columns: project.columns.map((c) => (c.id === id ? { ...c, name: name.trim() } : c)) });
  };

  const removeColumn = async (id: string) => {
    if (!project) return;
    if ((byColumn.get(id) ?? []).length) {
      setError(t("proj.columnNotEmpty"));
      return;
    }
    await saveProject({ ...project, columns: project.columns.filter((c) => c.id !== id) });
  };

  // ---------------------------------------------------------------- drag & drop (pointer based)

  const onCardPointerDown = (e: ReactPointerEvent<HTMLDivElement>, card: Card) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const d: Drag = {
      card,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      active: false,
      overCol: card.column,
      overIndex: -1,
    };
    dragRef.current = d;
  };

  useEffect(() => {
    const hitTest = (x: number, y: number, dragged: Card) => {
      for (const [colId, el] of colRefs.current) {
        const r = el.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top - 40 && y <= r.bottom + 40) {
          const cardEls = Array.from(el.querySelectorAll<HTMLElement>("[data-card-id]")).filter((c) => c.dataset.cardId !== dragged.id);
          let index = cardEls.length;
          for (let i = 0; i < cardEls.length; i++) {
            const cr = cardEls[i].getBoundingClientRect();
            if (y < cr.top + cr.height / 2) {
              index = i;
              break;
            }
          }
          return { col: colId, index };
        }
      }
      return { col: null, index: -1 };
    };
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      if (!d.active && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return;
      const hit = hitTest(e.clientX, e.clientY, d.card);
      const next = { ...d, active: true, x: e.clientX, y: e.clientY, overCol: hit.col, overIndex: hit.index };
      dragRef.current = next;
      setDrag(next);
    };
    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      dragRef.current = null;
      setDrag(null);
      if (!d.active) {
        setOpenCard(d.card.id);
        return;
      }
      if (!d.overCol) return;
      const list = (byColumn.get(d.overCol) ?? []).filter((c) => c.id !== d.card.id);
      const idx = Math.max(0, Math.min(d.overIndex < 0 ? list.length : d.overIndex, list.length));
      const prev = list[idx - 1];
      const next = list[idx];
      const order = prev && next ? (prev.order + next.order) / 2 : next ? next.order - 1000 : prev ? prev.order + 1000 : 1000;
      if (d.overCol === d.card.column && order === d.card.order) return;
      void saveCard({ ...d.card, column: d.overCol, order });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [byColumn, saveCard]);

  const openCardObj = cards.find((c) => c.id === openCard) ?? null;

  return (
    <div className={`projects ${drag?.active ? "dragging" : ""}`}>
      <aside className="lib-side">
        <div className="side-top" data-tauri-drag-region />
        <div className="lib-side-head">
          <span>{t("nav.projects")}</span>
          <button className="icon-btn" title={t("proj.new")} onClick={() => setNewProject("")}>
            <Plus size={15} />
          </button>
        </div>
        <div className="lib-side-section">
          {projects
            .filter((p) => !p.archived)
            .map((p) => (
              <button key={p.id} data-proj-drop={p.id} className={`lib-group ${p.id === projectId ? "active" : ""}`} onClick={() => setProjectId(p.id)}>
                <i className="acct-dot" style={{ background: p.color }} />
                <span>{p.name}</span>
              </button>
            ))}
          {newProject !== null && (
            <>
              <input
                className="lib-inline-input"
                autoFocus
                placeholder={t("proj.name")}
                value={newProject}
                onChange={(e) => setNewProject(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void createProject(newProject);
                  if (e.key === "Escape") setNewProject(null);
                }}
                onBlur={(e) => {
                  // Picking a template keeps the name being typed.
                  if ((e.relatedTarget as HTMLElement | null)?.closest(".proj-new-tpl")) return;
                  void createProject(newProject);
                }}
              />
              {templates.length > 0 && (
                <select className="proj-new-tpl" value={template} onChange={(e) => setTemplate(e.target.value)} title={t("plg.template")}>
                  <option value="">{t("plg.templateNone")}</option>
                  {templates.map((tp) => (
                    <option key={tp.key} value={tp.key}>
                      {tp.name}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
          {projects.length === 0 && newProject === null && <div className="muted small pad">{t("proj.none")}</div>}
        </div>
        {projects.some((p) => p.archived) && (
          <>
            <div className="lib-side-head">
              <span>{t("proj.archived")}</span>
            </div>
            <div className="lib-side-section">
              {projects
                .filter((p) => p.archived)
                .map((p) => (
                  <button key={p.id} className={`lib-group muted ${p.id === projectId ? "active" : ""}`} onClick={() => setProjectId(p.id)}>
                    <i className="acct-dot" style={{ background: p.color }} />
                    <span>{p.name}</span>
                  </button>
                ))}
            </div>
          </>
        )}
      </aside>
      <PaneResizer id="projects-side" />

      <section className="board-main">
        {!project ? (
          <div className="empty-state">
            <div className="empty-icon">🗂️</div>
            <h2>{t("proj.emptyTitle")}</h2>
            <p className="muted">{t("proj.emptyDesc")}</p>
            <button className="btn primary" onClick={() => setNewProject("")}>
              <Plus size={15} /> {t("proj.new")}
            </button>
          </div>
        ) : (
          <>
            <header className="board-head" data-tauri-drag-region>
              <i className="proj-color" style={{ background: project.color }} />
              <input
                key={`n-${project.id}`}
                className="board-title"
                defaultValue={project.name}
                onBlur={(e) => e.target.value.trim() && e.target.value !== project.name && saveProject({ ...project, name: e.target.value.trim() })}
              />
              <input
                key={`d-${project.id}`}
                className="board-desc"
                defaultValue={project.description}
                placeholder={t("proj.descPlaceholder")}
                onBlur={(e) => e.target.value !== project.description && saveProject({ ...project, description: e.target.value })}
              />
              <span className="spacer" />
              <button
                className="btn primary"
                onClick={() => {
                  setTab("board");
                  setAdding({ col: project.columns[0]?.id ?? "todo", title: "" });
                }}
              >
                <Plus size={15} /> {t("proj.newCard")}
              </button>
              <div className="menu-wrap">
                <button className="icon-btn" onClick={() => setMenu((m) => !m)}>
                  <MoreHorizontal size={18} />
                </button>
                {menu && (
                  <div className="menu" onMouseLeave={() => setMenu(false)}>
                    <button onClick={addColumn}>{t("proj.addColumn")}</button>
                    <div className="menu-colors">
                      {PROJECT_COLORS.map((c) => (
                        <button key={c} style={{ background: c }} onClick={() => saveProject({ ...project, color: c })} />
                      ))}
                    </div>
                    <button onClick={() => (setMenu(false), saveProject({ ...project, archived: !project.archived }))}>
                      {project.archived ? t("proj.unarchive") : t("proj.archive")}
                    </button>
                    <button className="danger" onClick={deleteProject}>
                      {t("proj.delete")}
                    </button>
                  </div>
                )}
              </div>
            </header>
            {error && (
              <div className="banner error board-banner">
                <span>{error}</span>
                <button className="icon-btn" onClick={() => setError(null)}>
                  <X size={14} />
                </button>
              </div>
            )}
            <ProjectTabsBar
              tab={tab}
              onTab={setTab}
              counts={{
                board: cards.length,
                papers: projectPaperIds(project, cards).length,
                notebook: nb.pages.filter((p) => p.type === "page").length,
                experiments: nb.pages.filter((p) => p.type === "experiment").length,
                meetings: nb.pages.filter((p) => p.type === "meeting").length,
                manuscripts: mss.list.length,
              }}
            />
            {tab === "overview" && (
              <ProjectOverview
                project={project}
                cards={cards}
                papers={papers}
                pages={nb.pages}
                aiReady={info.ai.hasKey}
                onSave={saveProject}
                onPatch={(patch) => patchProject(project.id, patch)}
                onOpenHit={onOpenHit}
                onTab={setTab}
                onOpenPage={openPage}
                onCreatePage={(title) => nb.create({ type: "page", title })}
                storyFocus={storyFocus}
              />
            )}
            {tab === "notebook" && (
              <ProjectNotebook
                project={project}
                cards={cards}
                papers={papers}
                nb={nb}
                dataDir={info.dataDir ?? ""}
                aiReady={info.ai.hasKey}
                selected={pageId}
                onSelect={setPageId}
                onOpenLink={onOpenLink}
                onOpenSettings={onOpenSettings}
                onPatchProject={(patch) => patchProject(project.id, patch)}
                onMoveToProject={(ids, pid, parent) => void moveToProject(ids, pid, parent)}
              />
            )}
            {tab === "timeline" && (
              <div className="project-timeline">
                <Timeline
                  items={[...cards.map((c) => taskItem(project, c)), ...nb.pages.flatMap((p) => expItem(project, p) ?? [])]}
                  projects={[project]}
                  grouped={false}
                  onDates={async (it, start, end) => {
                    if (it.card) await saveCard({ ...it.card, start: start || undefined, due: end });
                    else if (it.page?.exp) await nb.save({ ...it.page, exp: { ...it.page.exp, date: start, end: end || undefined } });
                  }}
                  onOpen={(it) => (it.kind === "task" ? setOpenCard(it.id) : openPage(it.id))}
                />
              </div>
            )}
            {tab === "experiments" && (
              <ProjectExperiments
                pages={nb.pages}
                onOpen={openPage}
                onNew={() => {
                  void nb.create({ type: "experiment", title: t("exp.newTitle") }).then((p) => openPage(p.id));
                }}
              />
            )}
            {tab === "meetings" && (
              <ProjectMeetings
                pages={nb.pages}
                kinds={kinds}
                onOpen={openPage}
                onNew={(kind) => {
                  const d = today();
                  void nb.create(newMeeting(kinds, kind, d, t("meet.newTitle", { date: d }))).then((p) => openPage(p.id));
                }}
                onEditKinds={() => setKindsOpen(true)}
                onSave={(p) => void nb.save(p)}
              />
            )}
            {kindsOpen && <MeetingKindsModal kinds={kinds} onSave={saveKinds} onClose={() => setKindsOpen(false)} />}
            {tab === "code" && <ProjectCode project={project} onSave={saveProject} manuscripts={mss.list} />}
            {tab === "share" && <ProjectShare project={project} info={info} onSave={saveProject} onInfo={onInfo} onOpenSettings={onOpenSettings} />}
            {tab === "report" && <ProjectReport project={project} cards={cards} pages={nb.pages} papers={papers} info={info} onOpenSettings={onOpenSettings} />}
            {tab === "manuscripts" && <ProjectManuscripts project={project} ms={mss} dataDir={info.dataDir ?? ""} target={msTarget} />}
            {tab === "papers" && (
              <ProjectPapers
                project={project}
                cards={cards}
                papers={papers}
                onSave={saveProject}
                onOpenPaper={(id) => onOpenHit({ kind: "paper", key: id, title: "", path: "", snippet: "" })}
              />
            )}
            {tab === "board" && (
            <div className="board">
              {project.columns.map((col) => {
                const list = byColumn.get(col.id) ?? [];
                const showPlaceholder = drag?.active && drag.overCol === col.id;
                const visibleCards = list.filter((c) => !(drag?.active && c.id === drag.card.id));
                const phIndex = showPlaceholder ? Math.min(drag!.overIndex < 0 ? visibleCards.length : drag!.overIndex, visibleCards.length) : -1;
                return (
                  <div key={col.id} className={`column ${showPlaceholder ? "over" : ""}`}>
                    <div className="column-head">
                      {editingCol?.id === col.id ? (
                        <input
                          autoFocus
                          className="lib-inline-input"
                          value={editingCol.name}
                          onChange={(e) => setEditingCol({ id: col.id, name: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") renameColumn(col.id, editingCol.name);
                            if (e.key === "Escape") setEditingCol(null);
                          }}
                          onBlur={() => renameColumn(col.id, editingCol.name)}
                        />
                      ) : (
                        <span className="column-name" onDoubleClick={() => setEditingCol({ id: col.id, name: col.name })} title={t("proj.renameHint")}>
                          {col.name}
                        </span>
                      )}
                      <em>{list.length}</em>
                      <select
                        className={`col-kind ${columnKind(col)}`}
                        value={columnKind(col)}
                        title={t("plan.colKindHint")}
                        onChange={(e) => saveProject({ ...project, columns: project.columns.map((c) => (c.id === col.id ? { ...c, kind: e.target.value as PlanState } : c)) })}
                      >
                        {PLAN_STATES.map((k) => (
                          <option key={k} value={k}>
                            {t(`plan.state.${k}` as TKey)}
                          </option>
                        ))}
                      </select>
                      <span className="spacer" />
                      <button className="mini" title={t("proj.addCard")} onClick={() => setAdding({ col: col.id, title: "" })}>
                        <Plus size={14} />
                      </button>
                      {list.length === 0 && project.columns.length > 1 && (
                        <button className="mini" title={t("proj.deleteColumn")} onClick={() => removeColumn(col.id)}>
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                    <div
                      className="column-cards"
                      ref={(el) => {
                        if (el) colRefs.current.set(col.id, el);
                        else colRefs.current.delete(col.id);
                      }}
                    >
                      {visibleCards.map((c, i) => (
                        <div key={c.id} className="card-slot">
                          {i === phIndex && <div className="card-placeholder" style={{ height: drag!.height }} />}
                          <CardTile card={c} onPointerDown={(e) => onCardPointerDown(e, c)} />
                        </div>
                      ))}
                      {phIndex === visibleCards.length && <div className="card-placeholder" style={{ height: drag!.height }} />}
                      {adding?.col === col.id ? (
                        <textarea
                          autoFocus
                          className="card-new"
                          placeholder={t("proj.cardTitlePlaceholder")}
                          value={adding.title}
                          onChange={(e) => setAdding({ col: col.id, title: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              void addCard(col.id, adding.title);
                            }
                            if (e.key === "Escape") setAdding(null);
                          }}
                          onBlur={() => void addCard(col.id, adding.title)}
                        />
                      ) : (
                        <button className="column-add" onClick={() => setAdding({ col: col.id, title: "" })}>
                          <Plus size={13} /> {t("proj.addCard")}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              <button className="column column-new" onClick={addColumn}>
                <Plus size={16} /> {t("proj.addColumn")}
              </button>
            </div>
            )}
          </>
        )}
      </section>

      {drag?.active && (
        <div className="card-ghost" style={{ left: drag.x - drag.offsetX, top: drag.y - drag.offsetY, width: drag.width }}>
          <CardTile card={drag.card} />
        </div>
      )}

      {openCardObj && project && (
        <CardModal
          card={openCardObj}
          project={project}
          info={info}
          onChange={saveCard}
          onDelete={() => deleteCard(openCardObj)}
          onClose={() => setOpenCard(null)}
        />
      )}
    </div>
  );
}

function CardTile({ card, onPointerDown }: { card: Card; onPointerDown?: (e: ReactPointerEvent<HTMLDivElement>) => void }) {
  const { fmt } = useI18n();
  const days = card.due ? daysUntil(card.due) : null;
  return (
    <div className="card-tile" data-card-id={card.id} onPointerDown={onPointerDown}>
      <div className="card-title">{card.title}</div>
      {(card.due || card.labels.length > 0 || card.papers.length > 0 || card.source || card.body.trim()) && (
        <div className="card-meta">
          {card.due && days !== null && (
            <span className={`due ${days < 0 ? "overdue" : days <= 2 ? "soon" : ""}`}>
              <CalendarClock size={11} /> {fmt.monthDay(new Date(`${card.due}T00:00`))}
            </span>
          )}
          {card.labels.map((l) => (
            <span key={l} className="label">
              {l}
            </span>
          ))}
          {card.papers.length > 0 && (
            <span className="icon-count">
              <BookOpen size={11} /> {card.papers.length}
            </span>
          )}
          {card.source && <Mail size={11} className="muted" />}
        </div>
      )}
    </div>
  );
}
