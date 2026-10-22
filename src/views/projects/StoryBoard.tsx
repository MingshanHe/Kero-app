// The research story as a flowchart: why it matters → what's missing → the question → how →
// what was found → what it means. Boxes are dragged around and linked by arrows: drag from one of
// the four dots on a box onto another box (the arrow leaves and enters on those sides). A box can
// point to notebook pages, whole folders and library papers, and carry your own tags.
// Saved in project.json.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Expand,
  LayoutTemplate,
  Link2,
  Maximize2,
  Minus,
  Network,
  Plus,
  Repeat,
  Shrink,
  Sparkles,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import type { NotePage, PaperMeta, Project, StoryEdge, StoryGraph, StoryKind, StoryNode, StorySide } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { AiDraftModal } from "../../components/AiDraftModal";
import { TagInput } from "../../components/TagInput";
import { showToast } from "../../components/Toast";
import { pageIcon } from "../../lib/meetings";
import { autoLayout, layoutEdges, nearestSide, sidePoint, type Box } from "../../lib/storyGeo";
import { storyPages } from "../../lib/nbMove";
import { manuscriptLink, useManuscripts, type Manuscript } from "../../lib/manuscripts";
import { openKeroHref } from "../../lib/notebook";

/** "mid" or "mid@3" → the paper and (optionally) the version a box points to. */
const msRef = (ref: string) => {
  const [mid, v] = ref.split("@");
  return { mid, v: Number(v) > 0 ? Number(v) : undefined };
};

export const STORY_KINDS: StoryKind[] = ["background", "gap", "question", "hypothesis", "method", "experiment", "result", "impact", "note"];
export const KIND_COLOR: Record<StoryKind, string> = {
  background: "#64748b",
  gap: "#e5484d",
  question: "#8b5cf6",
  hypothesis: "#f59e0b",
  method: "#3b82f6",
  experiment: "#14b8a6",
  result: "#22a06b",
  impact: "#ec4899",
  note: "#94a3b8",
};

const NODE_W = 200;
const SIDES: StorySide[] = ["top", "right", "bottom", "left"];
const rid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type Sel = { type: "node" | "edge"; id: string } | null;

/** "Kind: text" lines and "A → B" lines, for the assistant (with the notes / papers a box points to). */
export function storyText(
  g: StoryGraph | undefined,
  t: (k: TKey) => string,
  look?: { page: (id: string) => string | undefined; paper: (id: string) => string | undefined },
): string {
  if (!g?.nodes.length) return "";
  const name = (id: string) => {
    const n = g.nodes.find((x) => x.id === id);
    return n ? `${t(`story.kind.${n.kind}` as TKey)}: ${n.text.replace(/\s+/g, " ").slice(0, 140)}` : id;
  };
  const extra = (n: StoryNode) => {
    const notes = storyPages(n).map((id) => look?.page(id)).filter(Boolean);
    const papers = (n.papers ?? []).map((id) => look?.paper(id)).filter(Boolean);
    const parts = [notes.length ? `notes: ${notes.join("; ")}` : "", papers.length ? `papers: ${papers.join("; ")}` : "", n.tags?.length ? `tags: ${n.tags.join(", ")}` : ""].filter(Boolean);
    return parts.length ? ` (${parts.join(" | ")})` : "";
  };
  return [
    ...g.nodes.map((n) => `- [${t(`story.kind.${n.kind}` as TKey)}] ${n.text.replace(/\s+/g, " ")}${extra(n)}`),
    ...g.edges.map((e) => `  ${name(e.from)} ${e.dir === "both" ? "↔" : e.dir === "none" ? "—" : "→"} ${name(e.to)}${e.label ? ` (${e.label})` : ""}`),
  ].join("\n");
}

type Connect = { from: string; side: StorySide; x: number; y: number };
type Reconnect = { edge: string; end: "from" | "to"; x: number; y: number };

export function StoryBoard({
  project,
  pages,
  papers,
  aiReady,
  onSave,
  onOpenPage,
  onOpenPaper,
  onCreatePage,
  focusNode,
}: {
  project: Project;
  pages: NotePage[];
  papers: PaperMeta[];
  aiReady: boolean;
  onSave: (g: StoryGraph) => void;
  onOpenPage: (id: string) => void;
  onOpenPaper: (id: string) => void;
  onCreatePage: (title: string) => Promise<NotePage>;
  /** Select this box (from "appears in the research story" on a note). */
  focusNode?: { id: string; n: number } | null;
}) {
  const { t } = useI18n();
  const msList = useManuscripts(project.id).list;
  const [g, setG] = useState<StoryGraph>(() => project.story ?? { nodes: [], edges: [] });
  const [sel, setSel] = useState<Sel>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [view, setView] = useState({ x: 40, y: 40, k: 1 });
  const [expanded, setExpanded] = useState(false);
  const [addMenu, setAddMenu] = useState(false);
  const [ai, setAi] = useState(false);
  const [connect, setConnect] = useState<Connect | null>(null);
  const [reconnect, setReconnect] = useState<Reconnect | null>(null);
  const [picker, setPicker] = useState(false);
  const [openChips, setOpenChips] = useState<Set<string>>(new Set());
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [, setMeasured] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const sizes = useRef(new Map<string, { w: number; h: number }>());
  const nodeEls = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<{ kind: "node" | "pan"; id?: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const gRef = useRef(g);
  gRef.current = g;
  const hover = useRef(false);

  // A different project: its own story.
  useEffect(() => {
    setG(project.story ?? { nodes: [], edges: [] });
    setSel(null);
    setEditing(null);
    setTagFilter(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const commit = useCallback(
    (next: StoryGraph) => {
      setG(next);
      onSave(next);
    },
    [onSave],
  );

  // Box sizes (for where arrows start and end).
  useLayoutEffect(() => {
    let changed = false;
    for (const [id, el] of nodeEls.current) {
      const s = { w: el.offsetWidth, h: el.offsetHeight };
      const old = sizes.current.get(id);
      if (!old || old.w !== s.w || old.h !== s.h) {
        sizes.current.set(id, s);
        changed = true;
      }
    }
    if (changed) setMeasured((m) => m + 1);
  });

  const toWorld = (clientX: number, clientY: number) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: (clientX - r.left - view.x) / view.k, y: (clientY - r.top - view.y) / view.k };
  };

  const fit = useCallback(() => {
    const el = wrap.current;
    const ns = gRef.current.nodes;
    if (!el || !ns.length) return setView({ x: 40, y: 40, k: 1 });
    const x1 = Math.max(...ns.map((n) => n.x + (sizes.current.get(n.id)?.w ?? NODE_W)));
    const y1 = Math.max(...ns.map((n) => n.y + (sizes.current.get(n.id)?.h ?? 80)));
    const x0 = Math.min(...ns.map((n) => n.x));
    const y0 = Math.min(...ns.map((n) => n.y)) - 30;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const k = Math.max(0.3, Math.min(1.4, Math.min((w - 60) / Math.max(1, x1 - x0), (h - 70) / Math.max(1, y1 - y0))));
    setView({ k, x: (w - (x1 - x0) * k) / 2 - x0 * k, y: 50 + (h - 50 - (y1 - y0) * k) / 2 - y0 * k });
  }, []);

  // Fit once the boxes have their sizes; again when going full size.
  const fitted = useRef<string | null>(null);
  useEffect(() => {
    if (fitted.current === `${project.id}:${expanded}` || !g.nodes.length) return;
    const id = window.setTimeout(() => {
      fitted.current = `${project.id}:${expanded}`;
      fit();
    }, 60);
    return () => window.clearTimeout(id);
  }, [project.id, expanded, g.nodes.length, fit]);

  // Jump to a box (from a note's "appears in the research story").
  useEffect(() => {
    if (!focusNode) return;
    const n = gRef.current.nodes.find((x) => x.id === focusNode.id);
    const el = wrap.current;
    if (!n || !el) return;
    setSel({ type: "node", id: n.id });
    const s = sizes.current.get(n.id) ?? { w: NODE_W, h: 70 };
    setView((v) => ({ ...v, x: el.clientWidth / 2 - (n.x + s.w / 2) * v.k, y: el.clientHeight / 2 - (n.y + s.h / 2) * v.k }));
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusNode]);

  // Wheel: ⌘ / Ctrl (or a pinch) zooms; in the full-size view the wheel also pans.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) && !expanded) return;
      if ((e.target as HTMLElement).closest(".story-inspector")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        setView((v) => {
          const k = Math.max(0.25, Math.min(2.5, v.k * Math.exp(-e.deltaY * 0.004)));
          const px = e.clientX - r.left;
          const py = e.clientY - r.top;
          return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
        });
      } else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [expanded]);

  // Delete / Backspace removes the selection; Esc leaves the full-size view.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if ((e.key === "Delete" || e.key === "Backspace") && sel && (hover.current || expanded)) {
        e.preventDefault();
        removeSel();
      } else if (e.key === "Escape" && expanded) {
        e.stopPropagation();
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const removeSel = () => {
    if (!sel) return;
    const cur = gRef.current;
    if (sel.type === "node") commit({ ...cur, nodes: cur.nodes.filter((n) => n.id !== sel.id), edges: cur.edges.filter((e) => e.from !== sel.id && e.to !== sel.id) });
    else commit({ ...cur, edges: cur.edges.filter((e) => e.id !== sel.id) });
    setSel(null);
  };

  const patchNode = (id: string, p: Partial<StoryNode>, save = true) => {
    const next = { ...gRef.current, nodes: gRef.current.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) };
    if (save) commit(next);
    else setG(next);
  };
  const patchEdge = (id: string, p: Partial<StoryEdge>) => commit({ ...gRef.current, edges: gRef.current.edges.map((e) => (e.id === id ? { ...e, ...p } : e)) });

  const addNode = (kind: StoryKind) => {
    setAddMenu(false);
    const el = wrap.current;
    const c = el ? toWorld(el.getBoundingClientRect().left + el.clientWidth / 2, el.getBoundingClientRect().top + el.clientHeight / 2) : { x: 100, y: 100 };
    const n: StoryNode = { id: rid("n"), kind, text: "", x: Math.round(c.x - NODE_W / 2 + (Math.random() - 0.5) * 40), y: Math.round(c.y - 30 + (Math.random() - 0.5) * 40) };
    commit({ ...gRef.current, nodes: [...gRef.current.nodes, n] });
    setSel({ type: "node", id: n.id });
    setEditing(n.id);
  };

  const template = () => {
    const kinds: StoryKind[] = ["background", "gap", "question", "hypothesis", "method", "experiment", "result", "impact"];
    const nodes: StoryNode[] = kinds.map((kind, i) => ({
      id: rid("n"),
      kind,
      text: kind === "question" && project.question ? project.question : "",
      x: (i % 4) * 250,
      y: Math.floor(i / 4) * 170,
    }));
    const edges: StoryEdge[] = nodes.slice(1).map((n, i) => ({ id: rid("e"), from: nodes[i].id, to: n.id }));
    commit({ ...gRef.current, nodes, edges });
    fitted.current = null;
    window.setTimeout(fit, 80);
  };

  const arrange = () => {
    const before = gRef.current;
    commit(autoLayout(before, (id) => sizes.current.get(id) ?? { w: NODE_W, h: 80 }));
    fitted.current = null;
    window.setTimeout(fit, 80);
    showToast({ text: t("story.arranged"), actions: [{ label: t("common.undo"), onClick: () => (commit(before), window.setTimeout(fit, 80)) }] });
  };

  // ------------------------------------------------------------ pointer handling

  const onBgDown = (e: RPointerEvent) => {
    // Buttons and fields inside the canvas (empty state, toolbar, inspector) keep their clicks.
    if (e.button !== 0 || (e.target as HTMLElement).closest(".story-node, .story-tools, .story-inspector, .story-edge-label, .story-tags, .story-end, .story-empty button, button, input, select, textarea")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, moved: false };
  };

  const onNodeDown = (e: RPointerEvent, n: StoryNode) => {
    if (e.button !== 0 || editing === n.id || (e.target as HTMLElement).closest(".story-handle, button, textarea")) return;
    e.stopPropagation();
    (wrap.current as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind: "node", id: n.id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
  };

  const onMove = (e: RPointerEvent) => {
    if (connect) {
      const p = toWorld(e.clientX, e.clientY);
      setConnect({ ...connect, x: p.x, y: p.y });
      return;
    }
    if (reconnect) {
      const p = toWorld(e.clientX, e.clientY);
      setReconnect({ ...reconnect, x: p.x, y: p.y });
      return;
    }
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (!d.moved) return;
    if (d.kind === "pan") setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }));
    else if (d.id) patchNode(d.id, { x: Math.round(d.ox + dx / view.k), y: Math.round(d.oy + dy / view.k) }, false);
  };

  const nodeAt = (clientX: number, clientY: number) =>
    (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.closest<HTMLElement>(".story-node")?.dataset.id;

  const onUp = (e: RPointerEvent) => {
    if (connect) {
      const to = nodeAt(e.clientX, e.clientY);
      const cur = gRef.current;
      const b = to ? box(to) : null;
      if (to && b && to !== connect.from && !cur.edges.some((x) => x.from === connect.from && x.to === to)) {
        // Dropped near an edge of the box: enter there; in the middle: pick the side automatically.
        const at = toWorld(e.clientX, e.clientY);
        const near = Math.min(Math.abs(at.x - b.x), Math.abs(at.x - (b.x + b.w)), Math.abs(at.y - b.y), Math.abs(at.y - (b.y + b.h))) < 14;
        const ne: StoryEdge = { id: rid("e"), from: connect.from, to, fromSide: connect.side, toSide: near ? nearestSide(b, at) : undefined };
        commit({ ...cur, edges: [...cur.edges, ne] });
      }
      setConnect(null);
      return;
    }
    if (reconnect) {
      const target = nodeAt(e.clientX, e.clientY);
      const ed = gRef.current.edges.find((x) => x.id === reconnect.edge);
      const b = target ? box(target) : null;
      if (ed && target && b) {
        const other = reconnect.end === "from" ? ed.to : ed.from;
        if (target !== other) {
          const side = nearestSide(b, toWorld(e.clientX, e.clientY));
          patchEdge(ed.id, reconnect.end === "from" ? { from: target, fromSide: side } : { to: target, toSide: side });
        }
      }
      setReconnect(null);
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "node" && d.id) {
      if (d.moved) onSave(gRef.current);
      else setSel({ type: "node", id: d.id });
    } else if (d.kind === "pan" && !d.moved) {
      setSel(null);
      setEditing(null);
      setPicker(false);
    }
  };

  const startConnect = (e: RPointerEvent, n: StoryNode, side: StorySide) => {
    e.stopPropagation();
    e.preventDefault();
    (wrap.current as HTMLElement).setPointerCapture(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);
    setConnect({ from: n.id, side, x: p.x, y: p.y });
  };

  const startReconnect = (e: RPointerEvent, edge: string, end: "from" | "to") => {
    e.stopPropagation();
    e.preventDefault();
    (wrap.current as HTMLElement).setPointerCapture(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);
    setReconnect({ edge, end, x: p.x, y: p.y });
  };

  // ------------------------------------------------------------ geometry

  const box = (id: string): Box | null => {
    const n = g.nodes.find((x) => x.id === id);
    if (!n) return null;
    const s = sizes.current.get(id) ?? { w: NODE_W, h: 70 };
    return { x: n.x, y: n.y, w: s.w, h: s.h };
  };

  // While an end of an arrow is being dragged, draw it to the pointer.
  const shownGraph = reconnect ? { ...g, edges: g.edges.filter((e) => e.id !== reconnect.edge) } : g;
  const edgeGeo = layoutEdges(shownGraph, box);
  const reconEdge = reconnect ? g.edges.find((e) => e.id === reconnect.edge) : undefined;

  const selNode = sel?.type === "node" ? g.nodes.find((n) => n.id === sel.id) : undefined;
  const selEdge = sel?.type === "edge" ? g.edges.find((x) => x.id === sel.id) : undefined;
  const selGeo = selEdge ? edgeGeo.find((x) => x.e.id === selEdge.id) : undefined;
  const pageOf = (id?: string) => (id ? pages.find((p) => p.id === id) : undefined);
  const paperOf = (id: string) => papers.find((p) => p.id === id);
  const allTags = useMemo(() => [...new Set(g.nodes.flatMap((n) => n.tags ?? []))].sort(), [g.nodes]);
  const nodeTitle = (id: string) => {
    const n = g.nodes.find((x) => x.id === id);
    return n ? `${t(`story.kind.${n.kind}` as TKey)}${n.text ? `: ${n.text.replace(/\s+/g, " ").slice(0, 24)}` : ""}` : "";
  };
  const notesIn = (folderId: string) => {
    const out: string[] = [];
    const walk = (pid: string) => {
      for (const p of pages) if (p.parent === pid && !out.includes(p.id)) (p.type === "folder" ? walk(p.id) : out.push(p.id));
    };
    walk(folderId);
    return out.length;
  };

  const markerUrl = (on: boolean) => `url(#story-arrow${on ? "-on" : ""}-${project.id})`;

  // The box / arrow panel: below the canvas, or on its right in the full-size view.
  const inspector = (selNode || selEdge) && (
          <div className={`story-inspector ${expanded ? "" : "docked"}`} onPointerDown={(e) => e.stopPropagation()}>
            <div className="story-insp-head">
              <b>{selNode ? t("story.boxTitle") : t("story.arrowTitle")}</b>
              <span className="spacer" />
              <button className="icon-btn tiny danger" title={t("common.delete")} onClick={removeSel}>
                <Trash2 size={13} />
              </button>
              <button className="icon-btn tiny" onClick={() => (setSel(null), setPicker(false))}>
                <X size={13} />
              </button>
            </div>
            {selNode && (
              <>
                <div className="story-insp-row">
                  <select value={selNode.kind} onChange={(e) => patchNode(selNode.id, { kind: e.target.value as StoryKind })}>
                    {STORY_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {t(`story.kind.${k}` as TKey)}
                      </option>
                    ))}
                  </select>
                  <button className="btn tiny ghost" onClick={() => setEditing(selNode.id)}>
                    {t("story.editText")}
                  </button>
                </div>
                <div className="story-insp-label">{t("story.tags")}</div>
                <TagInput values={selNode.tags ?? []} onChange={(tags) => patchNode(selNode.id, { tags: tags.length ? tags : undefined })} placeholder={t("story.tagsPh")} />
                <div className="story-insp-label">
                  {t("story.links")}
                  <button className="btn tiny ghost" onClick={() => setPicker((x) => !x)}>
                    <Link2 size={12} /> {t("story.linkEdit")}
                  </button>
                </div>
                {picker && (
                  <LinkPicker
                    node={selNode}
                    pages={pages}
                    papers={papers}
                    manuscripts={msList}
                    onChange={(p) => patchNode(selNode.id, p)}
                    onCreate={async (title) => {
                      const pg = await onCreatePage(title);
                      const cur = gRef.current.nodes.find((x) => x.id === selNode.id);
                      const list = cur ? storyPages(cur) : [];
                      patchNode(selNode.id, { pages: [...list, pg.id], page: list[0] ?? pg.id });
                    }}
                  />
                )}
                <div className="story-insp-label">{t("story.connections")}</div>
                <div className="story-conns">
                  {g.edges.filter((e) => e.from === selNode.id || e.to === selNode.id).length === 0 && <span className="muted small">{t("story.noConnections")}</span>}
                  {g.edges
                    .filter((e) => e.from === selNode.id || e.to === selNode.id)
                    .map((e) => {
                      const out = e.from === selNode.id;
                      return (
                        <div key={e.id} className="story-conn">
                          <button className="story-conn-main" onClick={() => setSel({ type: "edge", id: e.id })}>
                            <span className="story-conn-dir">{e.dir === "both" ? "↔" : e.dir === "none" ? "—" : out ? "→" : "←"}</span>
                            {nodeTitle(out ? e.to : e.from)}
                            {e.label ? <em> · {e.label}</em> : null}
                          </button>
                          <button className="icon-btn tiny" title={t("common.delete")} onClick={() => commit({ ...gRef.current, edges: gRef.current.edges.filter((x) => x.id !== e.id) })}>
                            <X size={11} />
                          </button>
                        </div>
                      );
                    })}
                </div>
              </>
            )}
            {selEdge && (
              <>
                <div className="story-insp-small muted">
                  {nodeTitle(selEdge.from)} → {nodeTitle(selEdge.to)}
                </div>
                <input
                  key={selEdge.id}
                  defaultValue={selEdge.label ?? ""}
                  placeholder={t("story.edgeLabel")}
                  onBlur={(e) => e.target.value !== (selEdge.label ?? "") && patchEdge(selEdge.id, { label: e.target.value || undefined })}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                />
                <div className="story-insp-row">
                  <div className="seg small">
                    <button className={!selEdge.dir || selEdge.dir === "forward" ? "on" : ""} title={t("story.dir.forward")} onClick={() => patchEdge(selEdge.id, { dir: undefined })}>
                      <ArrowRight size={13} />
                    </button>
                    <button className={selEdge.dir === "both" ? "on" : ""} title={t("story.dir.both")} onClick={() => patchEdge(selEdge.id, { dir: "both" })}>
                      <ArrowLeftRight size={13} />
                    </button>
                    <button className={selEdge.dir === "none" ? "on" : ""} title={t("story.dir.none")} onClick={() => patchEdge(selEdge.id, { dir: "none" })}>
                      <Minus size={13} />
                    </button>
                  </div>
                  <div className="seg small">
                    <button className={selEdge.style !== "dashed" ? "on" : ""} onClick={() => patchEdge(selEdge.id, { style: undefined })}>
                      {t("story.solid")}
                    </button>
                    <button className={selEdge.style === "dashed" ? "on" : ""} title={t("story.dashedHint")} onClick={() => patchEdge(selEdge.id, { style: "dashed" })}>
                      {t("story.dashed")}
                    </button>
                  </div>
                </div>
                <div className="story-insp-row">
                  <button
                    className="btn tiny ghost"
                    onClick={() => patchEdge(selEdge.id, { from: selEdge.to, to: selEdge.from, fromSide: selEdge.toSide, toSide: selEdge.fromSide })}
                  >
                    <Repeat size={12} /> {t("story.swap")}
                  </button>
                  {(selEdge.fromSide || selEdge.toSide) && (
                    <button className="btn tiny ghost" title={t("story.autoSidesHint")} onClick={() => patchEdge(selEdge.id, { fromSide: undefined, toSide: undefined })}>
                      {t("story.autoSides")}
                    </button>
                  )}
                </div>
                <p className="muted small">{t("story.dragEnd")}</p>
              </>
            )}
          </div>
        );

  return (
    <section className={`card story-card ${expanded ? "expanded" : ""}`}>
      <div className="subsection-head">
        <h3>
          <Workflow size={15} /> {t("story.title")}
        </h3>
        <span className="muted small story-hint">{t("story.hint")}</span>
      </div>
      <div
        className="story"
        ref={wrap}
        onPointerDown={onBgDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerEnter={() => (hover.current = true)}
        onPointerLeave={() => (hover.current = false)}
      >
        <div className="story-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          <svg className="story-edges" viewBox="-5000 -5000 10000 10000">
            <defs>
              <marker id={`story-arrow-${project.id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="var(--story-edge)" />
              </marker>
              <marker id={`story-arrow-on-${project.id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="var(--accent)" />
              </marker>
            </defs>
            {edgeGeo.map(({ e, d }) => {
              const on = sel?.type === "edge" && sel.id === e.id;
              const dim = tagFilter && !(nodeHasTag(g, e.from, tagFilter) || nodeHasTag(g, e.to, tagFilter));
              return (
                <g key={e.id} className={dim ? "story-dim" : ""}>
                  <path d={d} className="story-hit" onPointerDown={(ev) => (ev.stopPropagation(), setSel({ type: "edge", id: e.id }))} />
                  <path
                    d={d}
                    className={`story-line ${on ? "on" : ""} ${e.style === "dashed" ? "dashed" : ""}`}
                    markerEnd={e.dir === "none" ? undefined : markerUrl(on)}
                    markerStart={e.dir === "both" ? markerUrl(on) : undefined}
                  />
                </g>
              );
            })}
            {connect &&
              (() => {
                const a = box(connect.from);
                if (!a) return null;
                const p = sidePoint(a, connect.side);
                return <line x1={p.x} y1={p.y} x2={connect.x} y2={connect.y} className="story-line temp" markerEnd={markerUrl(true)} />;
              })()}
            {reconnect &&
              reconEdge &&
              (() => {
                const fixedId = reconnect.end === "from" ? reconEdge.to : reconEdge.from;
                const b = box(fixedId);
                if (!b) return null;
                const side = (reconnect.end === "from" ? reconEdge.toSide : reconEdge.fromSide) ?? nearestSide(b, { x: reconnect.x, y: reconnect.y });
                const p = sidePoint(b, side);
                return reconnect.end === "to" ? (
                  <line x1={p.x} y1={p.y} x2={reconnect.x} y2={reconnect.y} className="story-line temp" markerEnd={markerUrl(true)} />
                ) : (
                  <line x1={reconnect.x} y1={reconnect.y} x2={p.x} y2={p.y} className="story-line temp" markerEnd={markerUrl(true)} />
                );
              })()}
          </svg>
          {edgeGeo
            .filter(({ e }) => e.label)
            .map(({ e, mid }) => (
              <div key={e.id} className="story-edge-label" style={{ left: mid.x, top: mid.y }} onPointerDown={(ev) => (ev.stopPropagation(), setSel({ type: "edge", id: e.id }))}>
                {e.label}
              </div>
            ))}
          {selGeo &&
            !reconnect &&
            (["from", "to"] as const).map((end) => {
              const p = end === "from" ? selGeo.P : selGeo.Q;
              return <span key={end} className="story-end" title={t("story.dragEnd")} style={{ left: p.x, top: p.y }} onPointerDown={(e) => startReconnect(e, selGeo.e.id, end)} />;
            })}
          {g.nodes.map((n) => {
            const links = [
              ...(n.manuscripts ?? []).map((id) => ({ kind: "ms" as const, id })),
              ...storyPages(n).map((id) => ({ kind: "page" as const, id })),
              ...(n.papers ?? []).map((id) => ({ kind: "paper" as const, id })),
            ].filter((l) => (l.kind === "page" ? !!pageOf(l.id) : l.kind === "paper" ? !!paperOf(l.id) : msList.some((m) => m.id === msRef(l.id).mid)));
            const open = openChips.has(n.id);
            const shown = open ? links : links.slice(0, 3);
            const dim = tagFilter && !(n.tags ?? []).includes(tagFilter);
            return (
              <div
                key={n.id}
                data-id={n.id}
                ref={(el) => {
                  if (el) nodeEls.current.set(n.id, el);
                  else nodeEls.current.delete(n.id);
                }}
                className={`story-node ${sel?.type === "node" && sel.id === n.id ? "on" : ""} ${connect && connect.from !== n.id ? "target" : ""} ${reconnect ? "target" : ""} ${dim ? "story-dim" : ""}`}
                style={{ left: n.x, top: n.y, width: NODE_W, ["--kind" as string]: KIND_COLOR[n.kind] }}
                onPointerDown={(e) => onNodeDown(e, n)}
                onDoubleClick={() => setEditing(n.id)}
              >
                <div className="story-kind">
                  <span>{t(`story.kind.${n.kind}` as TKey)}</span>
                  {(n.tags ?? []).map((tag) => (
                    <em key={tag} className={`story-tag ${tagFilter === tag ? "on" : ""}`}>
                      #{tag}
                    </em>
                  ))}
                </div>
                {editing === n.id ? (
                  <textarea
                    autoFocus
                    defaultValue={n.text}
                    placeholder={t(`story.ph.${n.kind}` as TKey)}
                    rows={3}
                    onBlur={(e) => {
                      setEditing(null);
                      if (e.target.value !== n.text) patchNode(n.id, { text: e.target.value });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) (e.target as HTMLTextAreaElement).blur();
                      e.stopPropagation();
                    }}
                  />
                ) : (
                  <div className={`story-text ${n.text ? "" : "empty"}`}>{n.text || t(`story.ph.${n.kind}` as TKey)}</div>
                )}
                {links.length > 0 && (
                  <div className="story-links">
                    {shown.map((l) => {
                      if (l.kind === "ms") {
                        const r = msRef(l.id);
                        const m = msList.find((x) => x.id === r.mid)!;
                        return (
                          <button key={`m-${l.id}`} className="story-page ms" onClick={() => openKeroHref(manuscriptLink(project.id, r.mid, r.v ? { v: r.v } : {}))} title={m.title}>
                            📑 {m.title || t("ms.untitled")}
                            {r.v ? ` v${r.v}` : ""}
                          </button>
                        );
                      }
                      if (l.kind === "paper") {
                        const p = paperOf(l.id)!;
                        return (
                          <button key={`p-${l.id}`} className="story-page paper" onClick={() => onOpenPaper(l.id)} title={p.title}>
                            📄 {p.title || l.id}
                          </button>
                        );
                      }
                      const pg = pageOf(l.id)!;
                      const folder = pg.type === "folder";
                      return (
                        <button key={`n-${l.id}`} className="story-page" onClick={() => onOpenPage(pg.id)} title={pg.title}>
                          {folder ? pg.icon || "📁" : pageIcon(pg)} {pg.title || t(folder ? "nb.folder.new" : "nb.untitled")}
                          {folder && <em> · {notesIn(pg.id)}</em>}
                        </button>
                      );
                    })}
                    {links.length > 3 && (
                      <button className="story-page more" onClick={() => setOpenChips((s) => (s.has(n.id) ? new Set([...s].filter((x) => x !== n.id)) : new Set([...s, n.id])))}>
                        {open ? t("story.fewer") : `+${links.length - 3}`}
                      </button>
                    )}
                  </div>
                )}
                {SIDES.map((side) => (
                  <span key={side} className={`story-handle ${side}`} title={t("story.connectHint")} onPointerDown={(e) => startConnect(e, n, side)} />
                ))}
              </div>
            );
          })}
        </div>

        {g.nodes.length === 0 && (
          <div className="story-empty">
            <p className="muted">{t("story.empty")}</p>
            <div className="inline-row">
              <button className="btn small primary" onClick={template}>
                <LayoutTemplate size={13} /> {t("story.template")}
              </button>
              <button className="btn small" onClick={() => addNode("question")}>
                <Plus size={13} /> {t("story.add")}
              </button>
            </div>
          </div>
        )}

        {allTags.length > 0 && (
          <div className="story-tags">
            {allTags.map((tag) => (
              <button key={tag} className={`chip ${tagFilter === tag ? "on" : ""}`} onClick={() => setTagFilter((f) => (f === tag ? null : tag))} title={t("story.tagFilter")}>
                #{tag}
              </button>
            ))}
          </div>
        )}

        <div className="story-tools">
          <div className="menu-wrap">
            <button className="btn tiny" onClick={() => setAddMenu((m) => !m)}>
              <Plus size={12} /> {t("story.add")}
            </button>
            {addMenu && (
              <div className="menu story-kinds" onMouseLeave={() => setAddMenu(false)}>
                {STORY_KINDS.map((k) => (
                  <button key={k} onClick={() => addNode(k)}>
                    <i style={{ background: KIND_COLOR[k] }} /> {t(`story.kind.${k}` as TKey)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <select className="story-line-mode" value={g.line ?? "orth"} title={t("story.lineMode")} onChange={(e) => commit({ ...gRef.current, line: e.target.value as StoryGraph["line"] })}>
            <option value="orth">{t("story.line.orth")}</option>
            <option value="curve">{t("story.line.curve")}</option>
            <option value="straight">{t("story.line.straight")}</option>
          </select>
          <button className="icon-btn tiny" title={t("story.arrange")} disabled={g.nodes.length < 2} onClick={arrange}>
            <Network size={13} />
          </button>
          <button className="icon-btn tiny" title={t("story.zoomIn")} onClick={() => setView((v) => ({ ...v, k: Math.min(2.5, v.k * 1.2) }))}>
            <Plus size={13} />
          </button>
          <button className="icon-btn tiny" title={t("story.zoomOut")} onClick={() => setView((v) => ({ ...v, k: Math.max(0.25, v.k / 1.2) }))}>
            <Minus size={13} />
          </button>
          <button className="icon-btn tiny" title={t("kg.fit")} onClick={fit}>
            <Maximize2 size={13} />
          </button>
          <button className="btn tiny ghost" disabled={!aiReady || !g.nodes.length} onClick={() => setAi(true)} title={aiReady ? t("story.aiHint") : t("ai.needKey")}>
            <Sparkles size={12} /> {t("story.ai")}
          </button>
          <button className="icon-btn tiny" title={expanded ? t("story.shrink") : t("story.expand")} onClick={() => setExpanded((x) => !x)}>
            {expanded ? <Shrink size={13} /> : <Expand size={13} />}
          </button>
        </div>

        {expanded && inspector}
      </div>
      {!expanded && inspector}

      {ai && (
        <AiDraftModal
          title={t("story.ai")}
          build={async () => ({
            prompt: t("story.aiPrompt"),
            context: [
              `Project: ${project.name}`,
              project.question ? `Research question: ${project.question}` : "",
              "Story (boxes and arrows):",
              storyText(g, t, {
                page: (id) => {
                  const p = pageOf(id);
                  return p ? `${p.title || "untitled"}${p.body ? ` — ${p.body.replace(/\s+/g, " ").slice(0, 120)}` : ""}` : undefined;
                },
                paper: (id) => paperOf(id)?.title,
              }),
            ]
              .filter(Boolean)
              .join("\n"),
          })}
          actions={[{ label: t("common.copy"), primary: true, onClick: (text) => void navigator.clipboard?.writeText(text) }]}
          onClose={() => setAi(false)}
        />
      )}
    </section>
  );
}

const nodeHasTag = (g: StoryGraph, id: string, tag: string) => (g.nodes.find((n) => n.id === id)?.tags ?? []).includes(tag);

/** Pick the notes, folders and papers a box points to. */
function LinkPicker({
  node,
  pages,
  papers,
  manuscripts,
  onChange,
  onCreate,
}: {
  node: StoryNode;
  pages: NotePage[];
  papers: PaperMeta[];
  manuscripts: Manuscript[];
  onChange: (p: Partial<StoryNode>) => void;
  onCreate: (title: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"notes" | "papers" | "ms">("notes");
  const linked = new Set(storyPages(node));
  const linkedPapers = new Set(node.papers ?? []);
  const linkedMs = new Set(node.manuscripts ?? []);
  const toggleMs = (ref: string) => {
    const next = linkedMs.has(ref) ? [...linkedMs].filter((x) => x !== ref) : [...linkedMs, ref];
    onChange({ manuscripts: next.length ? next : undefined });
  };
  const needle = q.trim().toLowerCase();
  const byId = new Map(pages.map((p) => [p.id, p]));
  const path = (p: NotePage) => {
    const out: string[] = [];
    let cur = p.parent ? byId.get(p.parent) : undefined;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      out.unshift(cur.title || "…");
      cur = cur.parent ? byId.get(cur.parent) : undefined;
    }
    return out.join(" / ");
  };
  const notes = pages
    .filter((p) => !needle || (p.title || "").toLowerCase().includes(needle))
    .sort((a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id)) || Number(b.type === "folder") - Number(a.type === "folder") || (a.title || "").localeCompare(b.title || ""))
    .slice(0, 80);
  const paperList = papers
    .filter((p) => !needle || p.title.toLowerCase().includes(needle) || p.authors.join(" ").toLowerCase().includes(needle))
    .sort((a, b) => Number(linkedPapers.has(b.id)) - Number(linkedPapers.has(a.id)))
    .slice(0, 80);
  const togglePage = (id: string) => {
    const next = linked.has(id) ? [...linked].filter((x) => x !== id) : [...linked, id];
    onChange({ pages: next.length ? next : undefined, page: next[0] });
  };
  const togglePaper = (id: string) => {
    const next = linkedPapers.has(id) ? [...linkedPapers].filter((x) => x !== id) : [...linkedPapers, id];
    onChange({ papers: next.length ? next : undefined });
  };
  return (
    <div className="story-picker">
      <div className="seg small">
        <button className={tab === "notes" ? "on" : ""} onClick={() => setTab("notes")}>
          {t("story.linkNotes")} {linked.size ? `(${linked.size})` : ""}
        </button>
        <button className={tab === "papers" ? "on" : ""} onClick={() => setTab("papers")}>
          <BookOpen size={11} /> {t("story.linkPapers")} {linkedPapers.size ? `(${linkedPapers.size})` : ""}
        </button>
        {manuscripts.length > 0 && (
          <button className={tab === "ms" ? "on" : ""} onClick={() => setTab("ms")}>
            {t("story.linkMs")} {linkedMs.size ? `(${linkedMs.size})` : ""}
          </button>
        )}
      </div>
      <input value={q} placeholder={t("story.linkSearch")} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="story-picker-list">
        {tab === "ms" ? (
          <>
            {manuscripts
              .filter((m) => !needle || m.title.toLowerCase().includes(needle))
              .map((m) => (
                <div key={m.id} className="story-ms-group">
                  <label className="story-pick">
                    <input type="checkbox" checked={linkedMs.has(m.id)} onChange={() => toggleMs(m.id)} />
                    <span className="story-pick-main">
                      📑 {m.title || t("ms.untitled")} <small className="muted">· {t("story.msCurrent")}</small>
                    </span>
                  </label>
                  {[...m.versions].reverse().map((v) => (
                    <label key={v.n} className="story-pick sub">
                      <input type="checkbox" checked={linkedMs.has(`${m.id}@${v.n}`)} onChange={() => toggleMs(`${m.id}@${v.n}`)} />
                      <span className="story-pick-main">
                        v{v.n} {v.label}
                        <small className="muted"> · {v.date}</small>
                      </span>
                    </label>
                  ))}
                </div>
              ))}
          </>
        ) : tab === "notes" ? (
          <>
            {notes.map((p) => (
              <label key={p.id} className="story-pick">
                <input type="checkbox" checked={linked.has(p.id)} onChange={() => togglePage(p.id)} />
                <span className="nb-icon">{p.type === "folder" ? p.icon || "📁" : pageIcon(p)}</span>
                <span className="story-pick-main">
                  {p.title || t(p.type === "folder" ? "nb.folder.new" : "nb.untitled")}
                  {path(p) && <small className="muted"> · {path(p)}</small>}
                </span>
              </label>
            ))}
            {notes.length === 0 && <p className="muted small">{t("nb.filterNone")}</p>}
            <button className="btn tiny ghost story-pick-new" onClick={() => void onCreate(q.trim())}>
              <Plus size={12} /> {q.trim() ? t("story.newNoteNamed", { title: q.trim() }) : t("story.newNote")}
            </button>
          </>
        ) : (
          <>
            {paperList.map((p) => (
              <label key={p.id} className="story-pick">
                <input type="checkbox" checked={linkedPapers.has(p.id)} onChange={() => togglePaper(p.id)} />
                <span className="story-pick-main">
                  {p.title}
                  <small className="muted">
                    {" "}
                    · {p.authors[0] ?? ""}
                    {p.year ? ` ${p.year}` : ""}
                  </small>
                </span>
              </label>
            ))}
            {paperList.length === 0 && <p className="muted small">{t("story.noPapers")}</p>}
          </>
        )}
      </div>
    </div>
  );
}
