import { useCallback, useEffect, useRef, useState } from "react";
import { Simulation, type Forces, type SimNode } from "../lib/kgraph";

export interface ViewNode {
  id: string;
  label: string;
  color: string;
  /** Radius in px at zoom 1. */
  r: number;
  /** Hollow ring instead of a filled dot (tags, authors…). */
  ring?: boolean;
  /** Time (ms) the node appeared, for the timelapse. */
  created?: number;
}

export interface ViewLink {
  s: number;
  t: number;
  /** Drawn dashed (structural links such as "belongs to project"). */
  dashed?: boolean;
}

export interface GraphCanvasHandle {
  fit: () => void;
  reheat: () => void;
}

interface Props {
  nodes: ViewNode[];
  links: ViewLink[];
  forces: Forces;
  /** Show labels from this zoom level on (labels of hovered / selected / matched nodes always show). */
  labelZoom?: number;
  linkWidth?: number;
  selected?: string | null;
  /** Ids drawn with an outline (search matches). */
  marked?: Set<string>;
  /** Timelapse: hide nodes created after this time. */
  revealUntil?: number | null;
  onSelect?: (id: string | null) => void;
  onOpen?: (id: string) => void;
  onReady?: (h: GraphCanvasHandle) => void;
  className?: string;
}

function cssVar(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Force-directed graph on a canvas: pan, zoom, drag, hover highlight, click to select, double-click to open. */
export function GraphCanvas({
  nodes,
  links,
  forces,
  labelZoom = 1.2,
  linkWidth = 1,
  selected = null,
  marked,
  revealUntil = null,
  onSelect,
  onOpen,
  onReady,
  className,
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sim = useRef<Simulation | null>(null);
  const positions = useRef(new Map<string, { x: number; y: number }>());
  const view = useRef({ x: 0, y: 0, k: 1 });
  const size = useRef({ w: 600, h: 400 });
  const hover = useRef<number>(-1);
  const drag = useRef<{ node: number; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);
  const raf = useRef<number | null>(null);
  const adjacency = useRef<Set<number>[]>([]);
  const props = useRef({ nodes, links, selected, marked, revealUntil, labelZoom, linkWidth });
  props.current = { nodes, links, selected, marked, revealUntil, labelZoom, linkWidth };
  const [tip, setTip] = useState<{ x: number; y: number; label: string } | null>(null);
  const fitted = useRef(false);
  const prevIds = useRef<string[]>([]);

  const draw = useCallback(() => {
    const c = canvas.current;
    const s = sim.current;
    if (!c || !s) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const { nodes: vn, links: vl, selected: sel, marked: mk, revealUntil: until, labelZoom: lz, linkWidth: lw } = props.current;
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = size.current;
    const v = view.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2 + v.x, h / 2 + v.y);
    ctx.scale(v.k, v.k);
    const text = cssVar("--text", "#1f2328");
    const border = cssVar("--border-strong", "#d4d4cf");
    const accent = cssVar("--accent", "#2a9d6a");
    const panel = cssVar("--panel", "#ffffff");
    const selIdx = sel ? vn.findIndex((n) => n.id === sel) : -1;
    const focus = hover.current >= 0 ? hover.current : selIdx;
    const near = focus >= 0 ? adjacency.current[focus] : null;
    const visible = (i: number) => until == null || !vn[i].created || vn[i].created! <= until;

    // Links
    ctx.lineWidth = (lw * 0.8) / v.k;
    for (const l of vl) {
      if (!visible(l.s) || !visible(l.t)) continue;
      const a = s.nodes[l.s];
      const b = s.nodes[l.t];
      const lit = focus >= 0 && (l.s === focus || l.t === focus);
      ctx.globalAlpha = focus >= 0 ? (lit ? 0.95 : 0.08) : 0.45;
      ctx.strokeStyle = lit ? accent : border;
      if (l.dashed) ctx.setLineDash([4 / v.k, 3 / v.k]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (l.dashed) ctx.setLineDash([]);
    }
    // Nodes
    for (let i = 0; i < vn.length; i++) {
      if (!visible(i)) continue;
      const n = vn[i];
      const p = s.nodes[i];
      const dim = focus >= 0 && i !== focus && !near?.has(i);
      ctx.globalAlpha = dim ? 0.18 : 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, n.r, 0, Math.PI * 2);
      if (n.ring) {
        ctx.fillStyle = panel;
        ctx.fill();
        ctx.lineWidth = 1.6 / v.k;
        ctx.strokeStyle = n.color;
        ctx.stroke();
      } else {
        ctx.fillStyle = n.color;
        ctx.fill();
      }
      if (i === selIdx || mk?.has(n.id)) {
        ctx.lineWidth = 2 / v.k;
        ctx.strokeStyle = text;
        ctx.beginPath();
        ctx.arc(p.x, p.y, n.r + 3 / v.k, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // Labels
    ctx.globalAlpha = 1;
    ctx.fillStyle = text;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = `${12 / v.k}px ${cssVar("--font", "sans-serif")}`;
    for (let i = 0; i < vn.length; i++) {
      if (!visible(i)) continue;
      const n = vn[i];
      const important = i === focus || i === selIdx || near?.has(i) || mk?.has(n.id);
      const big = v.k >= lz || (v.k >= lz * 0.6 && n.r >= 9);
      if (!important && !big) continue;
      if (focus >= 0 && !important) continue;
      const p = s.nodes[i];
      const label = n.label.length > 36 ? `${n.label.slice(0, 34)}…` : n.label;
      ctx.globalAlpha = important ? 1 : Math.min(1, (v.k - lz * 0.6) / (lz * 0.4) + 0.3);
      ctx.fillText(label, p.x, p.y + n.r + 3 / v.k);
    }
    ctx.globalAlpha = 1;
  }, []);

  const frame = useCallback(() => {
    raf.current = null;
    const s = sim.current;
    if (!s) return;
    const t0 = performance.now();
    // Run as many steps as fit in ~8 ms, then draw.
    if (s.running) {
      do s.tick();
      while (s.running && performance.now() - t0 < 8 && s.nodes.length < 400);
    }
    draw();
    if (s.running || drag.current) raf.current = requestAnimationFrame(frame);
  }, [draw]);

  const kick = useCallback(
    (a = 0.3) => {
      sim.current?.reheat(a);
      if (raf.current === null) raf.current = requestAnimationFrame(frame);
    },
    [frame],
  );

  const fit = useCallback(() => {
    const s = sim.current;
    if (!s || !s.nodes.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of s.nodes) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    const { w, h } = size.current;
    const k = Math.min(2.5, Math.max(0.1, Math.min((w - 60) / Math.max(x1 - x0, 1), (h - 60) / Math.max(y1 - y0, 1))));
    view.current = { k, x: -((x0 + x1) / 2) * k, y: -((y0 + y1) / 2) * k };
    draw();
  }, [draw]);

  // (Re)build the simulation when the graph changes; keep positions of nodes we already had.
  useEffect(() => {
    const old = sim.current;
    if (old) old.nodes.forEach((p, i) => positions.current.set(prevIds.current[i], { x: p.x, y: p.y }));
    const simNodes: SimNode[] = nodes.map((n, i) => {
      const known = positions.current.get(n.id);
      if (known) return { x: known.x, y: known.y, vx: 0, vy: 0, mass: 1 };
      // New nodes start near a linked node that already has a place, otherwise on a spiral.
      const angle = i * 2.399963;
      const rad = 20 + 9 * Math.sqrt(i);
      return { x: Math.cos(angle) * rad, y: Math.sin(angle) * rad, vx: 0, vy: 0, mass: 1 };
    });
    const adj: Set<number>[] = nodes.map(() => new Set<number>());
    for (const l of links) {
      adj[l.s]?.add(l.t);
      adj[l.t]?.add(l.s);
      const a = simNodes[l.s];
      const b = simNodes[l.t];
      if (a && b && !positions.current.has(nodes[l.t].id) && positions.current.has(nodes[l.s].id)) {
        b.x = a.x + (Math.random() - 0.5) * 30;
        b.y = a.y + (Math.random() - 0.5) * 30;
      }
    }
    adjacency.current = adj;
    prevIds.current = nodes.map((n) => n.id);
    const s = new Simulation(simNodes, links.map((l) => ({ s: l.s, t: l.t })), forces);
    const reused = nodes.filter((n) => positions.current.has(n.id)).length;
    s.alpha = reused > nodes.length * 0.8 ? 0.3 : 1;
    // Warm up so the first frame is already readable.
    const warm = nodes.length > 1500 ? 30 : nodes.length > 400 ? 80 : 150;
    for (let i = 0; i < warm && s.running; i++) s.tick();
    sim.current = s;
    hover.current = -1;
    if (!fitted.current && nodes.length) {
      fitted.current = true;
      fit();
    }
    kick(s.alpha);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, links]);

  useEffect(() => {
    if (!sim.current) return;
    sim.current.forces = forces;
    kick(0.5);
  }, [forces, kick]);

  useEffect(() => {
    draw();
  }, [draw, selected, marked, revealUntil, labelZoom, linkWidth]);

  useEffect(() => {
    onReady?.({ fit, reheat: () => kick(0.8) });
  }, [onReady, fit, kick]);

  useEffect(() => {
    const el = wrap.current;
    const c = canvas.current;
    if (!el || !c) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      size.current = { w: r.width, h: r.height };
      c.width = Math.max(1, Math.round(r.width * dpr));
      c.height = Math.max(1, Math.round(r.height * dpr));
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
  const pick = (cx: number, cy: number): number => {
    const s = sim.current;
    if (!s) return -1;
    const p = toWorld(cx, cy);
    let best = -1;
    let bd = Infinity;
    const until = props.current.revealUntil;
    for (let i = 0; i < s.nodes.length; i++) {
      const n = props.current.nodes[i];
      if (until != null && n.created && n.created > until) continue;
      const q = s.nodes[i];
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < n.r + 5 / view.current.k && d < bd) {
        best = i;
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
    <div className={`graph-canvas ${className ?? ""}`} ref={wrap}>
      <canvas
        ref={canvas}
        onPointerDown={(e) => {
          const p = local(e);
          const node = pick(p.x, p.y);
          (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
          drag.current = { node, sx: p.x, sy: p.y, vx: view.current.x, vy: view.current.y, moved: false };
          if (node >= 0 && sim.current) sim.current.nodes[node].fixed = true;
        }}
        onPointerMove={(e) => {
          const p = local(e);
          const d = drag.current;
          if (d) {
            if (Math.abs(p.x - d.sx) + Math.abs(p.y - d.sy) > 3) d.moved = true;
            if (d.node >= 0 && sim.current) {
              const w = toWorld(p.x, p.y);
              const q = sim.current.nodes[d.node];
              q.x = w.x;
              q.y = w.y;
              kick(0.25);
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
          setTip(n >= 0 ? { x: p.x, y: p.y, label: props.current.nodes[n].label } : null);
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (!d) return;
          if (d.node >= 0 && sim.current) sim.current.nodes[d.node].fixed = false;
          if (!d.moved) onSelect?.(d.node >= 0 ? props.current.nodes[d.node].id : null);
        }}
        onDoubleClick={(e) => {
          const p = local(e);
          const n = pick(p.x, p.y);
          if (n >= 0) onOpen?.(props.current.nodes[n].id);
          else fit();
        }}
        onPointerLeave={() => {
          hover.current = -1;
          setTip(null);
          draw();
        }}
        onWheel={(e) => {
          const p = local(e);
          const v = view.current;
          const k = Math.min(6, Math.max(0.05, v.k * Math.exp(-e.deltaY * 0.0015)));
          const { w, h } = size.current;
          const wx = (p.x - w / 2 - v.x) / v.k;
          const wy = (p.y - h / 2 - v.y) / v.k;
          v.k = k;
          v.x = p.x - w / 2 - wx * k;
          v.y = p.y - h / 2 - wy * k;
          draw();
        }}
      />
      {tip && (
        <div className="graph-tip" style={{ left: tip.x + 12, top: tip.y + 12 }}>
          {tip.label}
        </div>
      )}
    </div>
  );
}
