import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, ExternalLink, Network, Plus, RefreshCw, Square, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { buildGraph, fetchRefs, loadGraphCache, needsFetch, nodeRadius, tick, type GNode, type Graph, type GraphCache } from "../../lib/graph";
import { addToLibrary, type RemotePaper } from "../../lib/research";
import type { PaperMeta } from "../../lib/types";
import { useI18n } from "../../i18n";
import { bendOf, curve, dotGrid, haloText, LabelPlacer, shine } from "../../lib/graphDraw";

export function GraphPane({
  papers,
  onAdded,
  onOpenPaper,
  switcher,
}: {
  papers: PaperMeta[];
  onAdded: (p: PaperMeta) => void;
  onOpenPaper: (id: string) => void;
  switcher?: ReactNode;
}) {
  const { t } = useI18n();
  const [cache, setCache] = useState<GraphCache | null>(null);
  const [minShared, setMinShared] = useState(2);
  const [innerOnly, setInnerOnly] = useState(false);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<GNode | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set());
  const cancel = useRef(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    void loadGraphCache().then(setCache);
    return () => {
      cancel.current = true;
    };
  }, []);

  const graph = useMemo<Graph | null>(() => (cache ? buildGraph(papers, cache, minShared, innerOnly) : null), [cache, papers, minShared, innerOnly, version]);
  const todo = useMemo(() => (cache ? needsFetch(papers, cache) : []), [cache, papers, version]);
  const noId = papers.filter((p) => !p.doi && !p.arxiv && !/arxiv\.org/.test(p.url || "")).length;

  const build = async (force = false) => {
    if (!cache || busy) return;
    cancel.current = false;
    setError(null);
    const list = force ? needsFetch(papers, cache, true) : todo;
    setBusy({ done: 0, total: list.length });
    try {
      const next = await fetchRefs(list, cache, (done, total) => setBusy({ done, total }), () => cancel.current);
      setCache({ ...next });
      setVersion((v) => v + 1);
      const failed = list.filter((p) => next.refs[p.id]?.error === "rate_limited").length;
      if (failed) setError(t("graph.rateLimited", { n: failed }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const addExternal = async (n: GNode) => {
    if (!n.ref) return;
    setAdding(n.id);
    try {
      const r: RemotePaper = { ...n.ref, authors: n.ref.authors, abstract: "", date: n.ref.year ? `${n.ref.year}-01-01` : "" };
      const p = await addToLibrary(r);
      onAdded(p);
      setAddedKeys((s) => new Set(s).add(n.id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setAdding(null);
    }
  };

  const citedBy = (n: GNode) => (graph?.missing.find((m) => m.node.id === n.id)?.citedBy ?? []);

  return (
    <div className="graph-pane">
      <header className="feeds-head" data-tauri-drag-region>
        <h2>
          <Network size={17} /> {t("graph.title")}
        </h2>
        {switcher}
        <span className="muted small">{graph ? t("graph.stats", { papers: graph.fetched, nodes: graph.nodes.length, edges: graph.edges.length }) : ""}</span>
        <span className="spacer" />
        <input className="graph-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("graph.search")} />
        <label className="check small">
          <input type="checkbox" checked={innerOnly} onChange={(e) => setInnerOnly(e.target.checked)} /> {t("graph.innerOnly")}
        </label>
        {!innerOnly && (
          <label className="small graph-min">
            {t("graph.minShared")}
            <select value={minShared} onChange={(e) => setMinShared(Number(e.target.value))}>
              {[2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  ≥{n}
                </option>
              ))}
            </select>
          </label>
        )}
        {busy ? (
          <button className="btn" onClick={() => (cancel.current = true)}>
            <Square size={13} /> {t("graph.fetching", { done: busy.done, total: busy.total })}
          </button>
        ) : (
          <button className="btn primary" onClick={() => void build(false)} disabled={!cache} title={t("graph.buildHint")}>
            <RefreshCw size={14} /> {todo.length ? t("graph.build", { n: todo.length }) : t("graph.upToDate")}
          </button>
        )}
      </header>
      {error && (
        <div className="banner error">
          {error}
          <button className="icon-btn" onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="graph-body">
        <div className="graph-canvas-wrap">
          {graph && graph.nodes.length > 0 ? (
            <GraphCanvas graph={graph} query={query} selected={selected?.id ?? null} onSelect={setSelected} />
          ) : (
            <div className="empty-state">
              <div className="empty-icon">🕸️</div>
              <h2>{t("graph.emptyTitle")}</h2>
              <p className="muted">{t("graph.emptyDesc")}</p>
              {noId > 0 && <p className="muted small">{t("graph.noIdHint", { n: noId })}</p>}
            </div>
          )}
          <div className="graph-legend small">
            <span>
              <i className="dot lib" /> {t("graph.legendLib")}
            </span>
            <span>
              <i className="dot ext" /> {t("graph.legendExt")}
            </span>
          </div>
        </div>
        <aside className="graph-side">
          {selected ? (
            <div className="graph-detail">
              <button className="icon-btn close" onClick={() => setSelected(null)}>
                <X size={15} />
              </button>
              <div className="muted small">{selected.lib ? t("graph.legendLib") : t("graph.legendExt")}</div>
              <h3>{selected.title}</h3>
              <div className="muted small">
                {selected.authors.slice(0, 3).join(", ")} {selected.year ? `· ${selected.year}` : ""}
                {typeof selected.citations === "number" ? ` · ${t("graph.cites", { n: selected.citations })}` : ""}
              </div>
              {selected.lib ? (
                <button className="btn small" onClick={() => onOpenPaper(selected.id)}>
                  <BookOpen size={13} /> {t("graph.openPaper")}
                </button>
              ) : (
                <>
                  <p className="small">{t("graph.citedByN", { n: selected.weight })}</p>
                  <ul className="graph-citers">
                    {citedBy(selected).map((p) => (
                      <li key={p.id}>
                        <button className="link small" onClick={() => onOpenPaper(p.id)}>
                          {p.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="row gap">
                    <button className="btn small primary" disabled={adding === selected.id || addedKeys.has(selected.id)} onClick={() => void addExternal(selected)}>
                      <Plus size={13} /> {addedKeys.has(selected.id) ? t("graph.added") : t("feeds.add")}
                    </button>
                    {selected.ref?.url && (
                      <button className="btn small ghost" onClick={() => void api.openUrl(selected.ref!.url)}>
                        <ExternalLink size={13} />
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : null}
          <h4>{t("graph.missingTitle")}</h4>
          <p className="muted small">{t("graph.missingHint")}</p>
          {graph?.missing.length ? (
            <ol className="graph-missing">
              {graph.missing.map(({ node, citedBy: by }) => (
                <li key={node.id} className={selected?.id === node.id ? "on" : ""}>
                  <button className="missing-title" onClick={() => setSelected(node)}>
                    {node.title}
                  </button>
                  <div className="muted small">
                    {node.year ?? ""} · {t("graph.citedByN", { n: by.length })}
                    {typeof node.citations === "number" ? ` · ${t("graph.cites", { n: node.citations })}` : ""}
                  </div>
                  <button className="btn tiny" disabled={adding === node.id || addedKeys.has(node.id)} onClick={() => void addExternal(node)}>
                    {addedKeys.has(node.id) ? t("graph.added") : <><Plus size={11} /> {t("feeds.add")}</>}
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted small">{t("graph.missingNone")}</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function cssVar(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function GraphCanvas({ graph, query, selected, onSelect }: { graph: Graph; query: string; selected: string | null; onSelect: (n: GNode | null) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef({ x: 0, y: 0, k: 1 });
  const size = useRef({ w: 600, h: 400 });
  const alpha = useRef(1);
  const hover = useRef<GNode | null>(null);
  const drag = useRef<{ node: GNode | null; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);
  const raf = useRef<number | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; n: GNode } | null>(null);
  const q = query.trim().toLowerCase();

  const draw = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = size.current;
    const v = view.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2 + v.x, h / 2 + v.y);
    ctx.scale(v.k, v.k);
    const accent = cssVar("--accent", "#2a9d6a");
    const muted = cssVar("--muted", "#6b7076");
    const border = cssVar("--border-strong", "#d4d4cf");
    const text = cssVar("--text", "#1f2328");
    const panel = cssVar("--panel", "#ffffff");
    const focus = selected ?? hover.current?.id ?? null;
    const near = new Set<number>();
    if (focus) {
      const fi = graph.nodes.findIndex((n) => n.id === focus);
      for (const e of graph.edges) {
        if (e.s === fi) near.add(e.t);
        if (e.t === fi) near.add(e.s);
      }
      near.add(fi);
    }
    dotGrid(ctx, v, w, h, border);
    ctx.lineCap = "round";
    for (const e of graph.edges) {
      const a = graph.nodes[e.s];
      const b = graph.nodes[e.t];
      const lit = focus && near.has(e.s) && near.has(e.t) && (a.id === focus || b.id === focus);
      ctx.strokeStyle = lit ? accent : e.inner ? muted : border;
      ctx.lineWidth = (lit ? 1.6 : 1) / v.k;
      ctx.globalAlpha = focus ? (lit ? 0.9 : 0.1) : e.inner ? 0.55 : 0.32;
      if (lit) {
        ctx.shadowColor = accent;
        ctx.shadowBlur = 6;
      }
      curve(ctx, a, b, bendOf(a, b, 0.08));
      ctx.shadowBlur = 0;
    }
    for (let i = 0; i < graph.nodes.length; i++) {
      const n = graph.nodes[i];
      const r = nodeRadius(n);
      const match = q && n.title.toLowerCase().includes(q);
      ctx.globalAlpha = focus && !near.has(i) ? 0.22 : q && !match ? 0.3 : 1;
      if (n.id === focus) {
        ctx.shadowColor = accent;
        ctx.shadowBlur = 16;
      }
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      if (n.lib) {
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.shadowBlur = 0;
        if (r * v.k >= 3 && graph.nodes.length <= 900) shine(ctx, n.x, n.y, r);
        ctx.lineWidth = 1.4 / v.k;
        ctx.strokeStyle = panel;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = panel;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = muted;
        ctx.lineWidth = 1.5 / v.k;
        ctx.stroke();
      }
      if (n.id === selected || match) {
        ctx.strokeStyle = n.id === selected ? accent : text;
        ctx.lineWidth = 2 / v.k;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 3.5 / v.k, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // Labels for the focus and its neighbours, matches, and big library nodes when zoomed in —
    // only where there is room, with a halo.
    ctx.globalAlpha = 1;
    ctx.fillStyle = text;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const fs = 11 / v.k;
    const font = cssVar("--font", "sans-serif");
    const placer = new LabelPlacer();
    const order = graph.nodes
      .map((n, i) => ({ n, i, pri: n.id === focus ? 3 : focus && near.has(i) ? 2 : q && n.title.toLowerCase().includes(q) ? 1 : v.k > 1.4 && n.lib ? 0 : -1 }))
      .filter((x) => x.pri >= 0)
      .sort((a, b) => b.pri - a.pri || nodeRadius(b.n) - nodeRadius(a.n));
    for (const { n, pri } of order.slice(0, 300)) {
      const label = n.title.length > 42 ? `${n.title.slice(0, 40)}…` : n.title;
      ctx.font = `${pri >= 2 ? "600 " : ""}${fs}px ${font}`;
      const x = n.x + nodeRadius(n) + 4 / v.k;
      const tw = ctx.measureText(label).width;
      if (!placer.take(x, n.y - fs * 0.6, x + tw, n.y + fs * 0.6, pri === 3)) continue;
      haloText(ctx, label, x, n.y, panel, v.k);
    }
  }, [graph, q, selected]);

  const loop = useCallback(() => {
    raf.current = null;
    if (alpha.current > 0.02) {
      const moved = tick(graph, alpha.current);
      alpha.current *= moved < 0.05 ? 0.9 : 0.985;
    }
    draw();
    if (alpha.current > 0.02) raf.current = requestAnimationFrame(loop);
  }, [graph, draw]);

  const kick = useCallback(
    (a = 0.6) => {
      alpha.current = Math.max(alpha.current, a);
      if (raf.current === null) raf.current = requestAnimationFrame(loop);
    },
    [loop],
  );

  useEffect(() => {
    // Warm up off-screen so the first frame is already readable.
    alpha.current = 1;
    for (let i = 0; i < 120 && alpha.current > 0.05; i++) {
      tick(graph, alpha.current);
      alpha.current *= 0.97;
    }
    kick(alpha.current);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
    };
  }, [graph, kick]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const el = wrap.current;
    const c = canvas.current;
    if (!el || !c) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      size.current = { w: r.width, h: r.height };
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      c.style.width = `${r.width}px`;
      c.style.height = `${r.height}px`;
      draw();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  const toWorld = (cx: number, cy: number) => {
    const v = view.current;
    const { w, h } = size.current;
    return { x: (cx - w / 2 - v.x) / v.k, y: (cy - h / 2 - v.y) / v.k };
  };
  const pick = (cx: number, cy: number): GNode | null => {
    const p = toWorld(cx, cy);
    let best: GNode | null = null;
    let bd = Infinity;
    for (const n of graph.nodes) {
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      const r = nodeRadius(n) + 4 / view.current.k;
      if (d < r && d < bd) {
        best = n;
        bd = d;
      }
    }
    return best;
  };
  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div className="graph-canvas" ref={wrap}>
      <canvas
        ref={canvas}
        onPointerDown={(e) => {
          const p = local(e);
          const node = pick(p.x, p.y);
          (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
          drag.current = { node, sx: p.x, sy: p.y, vx: view.current.x, vy: view.current.y, moved: false };
          if (node) node.fixed = true;
        }}
        onPointerMove={(e) => {
          const p = local(e);
          const d = drag.current;
          if (d) {
            if (Math.abs(p.x - d.sx) + Math.abs(p.y - d.sy) > 3) d.moved = true;
            if (d.node) {
              const w = toWorld(p.x, p.y);
              d.node.x = w.x;
              d.node.y = w.y;
              kick(0.3);
            } else {
              view.current.x = d.vx + (p.x - d.sx);
              view.current.y = d.vy + (p.y - d.sy);
              draw();
            }
            setTip(null);
            return;
          }
          const n = pick(p.x, p.y);
          if (n !== hover.current) {
            hover.current = n;
            draw();
          }
          setTip(n ? { x: p.x, y: p.y, n } : null);
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (!d) return;
          if (d.node) d.node.fixed = false;
          if (!d.moved) onSelect(d.node);
        }}
        onPointerLeave={() => {
          hover.current = null;
          setTip(null);
          draw();
        }}
        onWheel={(e) => {
          const p = local(e);
          const v = view.current;
          const k = Math.min(4, Math.max(0.2, v.k * Math.exp(-e.deltaY * 0.0015)));
          const { w, h } = size.current;
          // Zoom around the cursor.
          const wx = (p.x - w / 2 - v.x) / v.k;
          const wy = (p.y - h / 2 - v.y) / v.k;
          v.k = k;
          v.x = p.x - w / 2 - wx * k;
          v.y = p.y - h / 2 - wy * k;
          draw();
        }}
        onDoubleClick={() => {
          view.current = { x: 0, y: 0, k: 1 };
          draw();
        }}
      />
      {tip && (
        <div className="graph-tip" style={{ left: tip.x + 12, top: tip.y + 12 }}>
          <b>{tip.n.title}</b>
          <div className="muted small">
            {tip.n.authors.slice(0, 2).join(", ")} {tip.n.year ? `· ${tip.n.year}` : ""}
          </div>
        </div>
      )}
    </div>
  );
}
