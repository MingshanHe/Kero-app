// The research story as a flowchart: why it matters → what's missing → the question → how →
// what was found → what it means. Boxes are dragged around, linked by arrows (drag from the
// dot on a box onto another box), and can point to a notebook page. Saved in project.json.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Expand, ExternalLink, LayoutTemplate, Maximize2, Minus, Plus, Shrink, Sparkles, Trash2, Workflow } from "lucide-react";
import type { NotePage, Project, StoryEdge, StoryGraph, StoryKind, StoryNode } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { AiDraftModal } from "../../components/AiDraftModal";
import { pageIcon } from "../../lib/meetings";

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
const rid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type Sel = { type: "node" | "edge"; id: string } | null;

/** "Kind: text" lines and "A → B" lines, for the assistant. */
export function storyText(g: StoryGraph | undefined, t: (k: TKey) => string): string {
  if (!g?.nodes.length) return "";
  const name = (id: string) => {
    const n = g.nodes.find((x) => x.id === id);
    return n ? `${t(`story.kind.${n.kind}` as TKey)}: ${n.text.replace(/\s+/g, " ").slice(0, 140)}` : id;
  };
  return [
    ...g.nodes.map((n) => `- [${t(`story.kind.${n.kind}` as TKey)}] ${n.text.replace(/\s+/g, " ")}`),
    ...g.edges.map((e) => `  ${name(e.from)} → ${name(e.to)}${e.label ? ` (${e.label})` : ""}`),
  ].join("\n");
}

/** Where the line between two box centres leaves a box. */
function exitPoint(cx: number, cy: number, w: number, h: number, tx: number, ty: number) {
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const s = 1 / Math.max(Math.abs(dx) / (w / 2 + 4), Math.abs(dy) / (h / 2 + 4));
  return { x: cx + dx * s, y: cy + dy * s };
}

export function StoryBoard({
  project,
  pages,
  aiReady,
  onSave,
  onOpenPage,
}: {
  project: Project;
  pages: NotePage[];
  aiReady: boolean;
  onSave: (g: StoryGraph) => void;
  onOpenPage: (id: string) => void;
}) {
  const { t } = useI18n();
  const [g, setG] = useState<StoryGraph>(() => project.story ?? { nodes: [], edges: [] });
  const [sel, setSel] = useState<Sel>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [view, setView] = useState({ x: 40, y: 40, k: 1 });
  const [expanded, setExpanded] = useState(false);
  const [addMenu, setAddMenu] = useState(false);
  const [ai, setAi] = useState(false);
  const [connect, setConnect] = useState<{ from: string; x: number; y: number } | null>(null);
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
    const xs = ns.map((n) => n.x);
    const ys = ns.map((n) => n.y);
    const x1 = Math.max(...ns.map((n) => n.x + (sizes.current.get(n.id)?.w ?? NODE_W)));
    const y1 = Math.max(...ns.map((n) => n.y + (sizes.current.get(n.id)?.h ?? 80)));
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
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

  // Wheel: ⌘ / Ctrl (or a pinch) zooms; in the full-size view the wheel also pans.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) && !expanded) return;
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
    if (sel.type === "node") commit({ nodes: cur.nodes.filter((n) => n.id !== sel.id), edges: cur.edges.filter((e) => e.from !== sel.id && e.to !== sel.id) });
    else commit({ ...cur, edges: cur.edges.filter((e) => e.id !== sel.id) });
    setSel(null);
  };

  const patchNode = (id: string, p: Partial<StoryNode>, save = true) => {
    const next = { ...gRef.current, nodes: gRef.current.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) };
    if (save) commit(next);
    else setG(next);
  };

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
    commit({ nodes, edges });
    fitted.current = null;
    window.setTimeout(fit, 80);
  };

  // ------------------------------------------------------------ pointer handling

  const onBgDown = (e: RPointerEvent) => {
    // Buttons and fields inside the canvas (empty state, toolbar, inspector) keep their clicks.
    if (e.button !== 0 || (e.target as HTMLElement).closest(".story-node, .story-tools, .story-inspector, .story-edge-label, .story-empty button, button, input, select, textarea")) return;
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
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (!d.moved) return;
    if (d.kind === "pan") setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }));
    else if (d.id) patchNode(d.id, { x: Math.round(d.ox + dx / view.k), y: Math.round(d.oy + dy / view.k) }, false);
  };

  const onUp = (e: RPointerEvent) => {
    if (connect) {
      const target = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>(".story-node");
      const to = target?.dataset.id;
      const cur = gRef.current;
      if (to && to !== connect.from && !cur.edges.some((x) => x.from === connect.from && x.to === to)) {
        commit({ ...cur, edges: [...cur.edges, { id: rid("e"), from: connect.from, to }] });
      }
      setConnect(null);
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
    }
  };

  const startConnect = (e: RPointerEvent, n: StoryNode) => {
    e.stopPropagation();
    e.preventDefault();
    (wrap.current as HTMLElement).setPointerCapture(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);
    setConnect({ from: n.id, x: p.x, y: p.y });
  };

  // ------------------------------------------------------------ geometry

  const box = (id: string) => {
    const n = g.nodes.find((x) => x.id === id);
    if (!n) return null;
    const s = sizes.current.get(id) ?? { w: NODE_W, h: 70 };
    return { cx: n.x + s.w / 2, cy: n.y + s.h / 2, w: s.w, h: s.h };
  };

  const edgeGeo = g.edges
    .map((e) => {
      const a = box(e.from);
      const b = box(e.to);
      if (!a || !b) return null;
      const p = exitPoint(a.cx, a.cy, a.w, a.h, b.cx, b.cy);
      const q = exitPoint(b.cx, b.cy, b.w, b.h, a.cx, a.cy);
      return { e, p, q };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);

  const selNode = sel?.type === "node" ? g.nodes.find((n) => n.id === sel.id) : undefined;
  const selEdge = sel?.type === "edge" ? g.edges.find((x) => x.id === sel.id) : undefined;
  const linkable = pages.filter((p) => p.type !== "folder" && (p.title || p.type !== "page"));
  const pageOf = (id?: string) => (id ? pages.find((p) => p.id === id) : undefined);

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
            {edgeGeo.map(({ e, p, q }) => {
              const on = sel?.type === "edge" && sel.id === e.id;
              return (
                <g key={e.id}>
                  <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="story-hit" onPointerDown={(ev) => (ev.stopPropagation(), setSel({ type: "edge", id: e.id }))} />
                  <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} className={`story-line ${on ? "on" : ""}`} markerEnd={`url(#story-arrow${on ? "-on" : ""}-${project.id})`} />
                </g>
              );
            })}
            {connect &&
              (() => {
                const a = box(connect.from);
                return a ? <line x1={a.cx} y1={a.cy} x2={connect.x} y2={connect.y} className="story-line temp" markerEnd={`url(#story-arrow-on-${project.id})`} /> : null;
              })()}
          </svg>
          {edgeGeo
            .filter(({ e }) => e.label)
            .map(({ e, p, q }) => (
              <div key={e.id} className="story-edge-label" style={{ left: (p.x + q.x) / 2, top: (p.y + q.y) / 2 }} onPointerDown={(ev) => (ev.stopPropagation(), setSel({ type: "edge", id: e.id }))}>
                {e.label}
              </div>
            ))}
          {g.nodes.map((n) => {
            const pg = pageOf(n.page);
            return (
              <div
                key={n.id}
                data-id={n.id}
                ref={(el) => {
                  if (el) nodeEls.current.set(n.id, el);
                  else nodeEls.current.delete(n.id);
                }}
                className={`story-node ${sel?.type === "node" && sel.id === n.id ? "on" : ""} ${connect && connect.from !== n.id ? "target" : ""}`}
                style={{ left: n.x, top: n.y, width: NODE_W, ["--kind" as string]: KIND_COLOR[n.kind] }}
                onPointerDown={(e) => onNodeDown(e, n)}
                onDoubleClick={() => setEditing(n.id)}
              >
                <div className="story-kind">{t(`story.kind.${n.kind}` as TKey)}</div>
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
                {pg && (
                  <button className="story-page" onClick={() => onOpenPage(pg.id)} title={t("story.openPage")}>
                    {pageIcon(pg)} {pg.title || t("nb.untitled")} <ExternalLink size={10} />
                  </button>
                )}
                <span className="story-handle" title={t("story.connectHint")} onPointerDown={(e) => startConnect(e, n)} />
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

        {(selNode || selEdge) && (
          <div className="story-inspector" onPointerDown={(e) => e.stopPropagation()}>
            {selNode && (
              <>
                <select value={selNode.kind} onChange={(e) => patchNode(selNode.id, { kind: e.target.value as StoryKind })}>
                  {STORY_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`story.kind.${k}` as TKey)}
                    </option>
                  ))}
                </select>
                <select value={selNode.page ?? ""} onChange={(e) => patchNode(selNode.id, { page: e.target.value || undefined })} title={t("story.linkPage")}>
                  <option value="">{t("story.noPage")}</option>
                  {linkable.map((p) => (
                    <option key={p.id} value={p.id}>
                      {pageIcon(p)} {p.title || t("nb.untitled")}
                    </option>
                  ))}
                </select>
                <button className="btn tiny ghost" onClick={() => setEditing(selNode.id)}>
                  {t("story.editText")}
                </button>
              </>
            )}
            {selEdge && (
              <input
                key={selEdge.id}
                defaultValue={selEdge.label ?? ""}
                placeholder={t("story.edgeLabel")}
                onBlur={(e) => e.target.value !== (selEdge.label ?? "") && commit({ ...gRef.current, edges: gRef.current.edges.map((x) => (x.id === selEdge.id ? { ...x, label: e.target.value } : x)) })}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            )}
            <button className="icon-btn tiny danger" title={t("common.delete")} onClick={removeSel}>
              <Trash2 size={13} />
            </button>
          </div>
        )}
      </div>

      {ai && (
        <AiDraftModal
          title={t("story.ai")}
          build={async () => ({
            prompt: t("story.aiPrompt"),
            context: [`Project: ${project.name}`, project.question ? `Research question: ${project.question}` : "", "Story (boxes and arrows):", storyText(g, t)].filter(Boolean).join("\n"),
          })}
          actions={[{ label: t("common.copy"), primary: true, onClick: (text) => void navigator.clipboard?.writeText(text) }]}
          onClose={() => setAi(false)}
        />
      )}
    </section>
  );
}
