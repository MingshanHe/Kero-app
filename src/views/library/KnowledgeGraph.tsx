import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Crosshair, ExternalLink, Link2, Maximize2, Pause, Play, RefreshCw, Search, SlidersHorizontal, Waypoints, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { GraphCanvas, type GraphCanvasHandle, type ViewLink, type ViewNode } from "../../components/GraphCanvas";
import {
  createdMs,
  DEFAULT_FORCES,
  filterGraph,
  hashColor,
  KIND_COLOR,
  KIND_ORDER,
  loadGraph,
  nodeHref,
  nodeTitle,
  onGraphChanged,
  type Forces,
  type GraphFilter,
} from "../../lib/kgraph";
import { libraryCitations, loadGraphCache } from "../../lib/graph";
import { openKeroHref } from "../../lib/notebook";
import type { Collection, KGraph, KNode, KNodeKind, Mention, PaperMeta } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { parseCollections, rootOf } from "../../lib/collections";

type ColorBy = "kind" | "project" | "collection" | "status";

interface Settings {
  filter: Omit<GraphFilter, "center" | "query">;
  forces: Forces;
  colorBy: ColorBy;
  nodeScale: number;
  linkWidth: number;
  labelZoom: number;
}

const KEY = "kero.kgraph.v1";
const DEFAULTS: Settings = {
  filter: {
    kinds: ["paper", "page", "idea", "journal", "weekly", "project", "card", "review", "submission"],
    tags: false,
    authors: false,
    citations: true,
    orphans: true,
    neighbors: true,
    depth: 1,
  },
  forces: DEFAULT_FORCES,
  colorBy: "kind",
  nodeScale: 1,
  linkWidth: 1,
  labelZoom: 1.2,
};

function loadSettings(): Settings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as Partial<Settings> | null;
    if (!v) return DEFAULTS;
    return { ...DEFAULTS, ...v, filter: { ...DEFAULTS.filter, ...(v.filter ?? {}) }, forces: { ...DEFAULTS.forces, ...(v.forces ?? {}) } };
  } catch {
    return DEFAULTS;
  }
}

export const KIND_LABEL: Record<KNodeKind, TKey> = {
  paper: "kg.kind.paper",
  page: "kg.kind.page",
  idea: "kg.kind.idea",
  journal: "kg.kind.journal",
  weekly: "kg.kind.weekly",
  project: "kg.kind.project",
  card: "kg.kind.card",
  review: "kg.kind.review",
  submission: "kg.kind.submission",
  tag: "kg.kind.tag",
  author: "kg.kind.author",
};

const STATUS_COLOR: Record<string, string> = {
  unread: "#a0a4ad",
  reading: "#3b82f6",
  read: "#22a06b",
  idea: "#f5a524",
  active: "#3b82f6",
  verified: "#22a06b",
  dropped: "#9aa0a6",
  spark: "#f5a524",
  think: "#8b5cf6",
  testing: "#3b82f6",
  promoted: "#22a06b",
  shelved: "#9aa0a6",
  done: "#22a06b",
  doing: "#3b82f6",
  todo: "#a0a4ad",
};

/** Obsidian-style graph of papers, notes, ideas, journal days and projects. */
export function KnowledgeGraph({ papers, focus, switcher, notesToggle }: { papers: PaperMeta[]; focus?: string | null; switcher?: ReactNode; notesToggle?: ReactNode }) {
  const { t, fmt } = useI18n();
  const [data, setData] = useState<KGraph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [local, setLocal] = useState(false);
  const [panel, setPanel] = useState(false);
  const [citations, setCitations] = useState<[string, string][]>([]);
  const [collections, setCollections] = useState<Record<string, string>>({});
  const [collList, setCollList] = useState<Collection[]>([]);
  const [until, setUntil] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const handle = useRef<GraphCanvasHandle | null>(null);

  const save = (next: Settings) => {
    setSettings(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };
  const setFilter = (patch: Partial<Settings["filter"]>) => save({ ...settings, filter: { ...settings.filter, ...patch } });

  const reload = useCallback(async (force = false) => {
    try {
      setData(await loadGraph(force));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void reload();
    return onGraphChanged(() => void reload(true));
  }, [reload]);

  useEffect(() => {
    api
      .collectionsRead()
      .then((raw) => {
        // Colours (and the legend) by top-level collection; sub-collections take their top level's colour.
        const list = parseCollections(raw || "[]");
        setCollList(list);
        setCollections(Object.fromEntries(list.filter((c) => !c.parent).map((c) => [c.id, c.name])));
      })
      .catch(() => {});
  }, []);

  // Citations between library papers (from the citation network's cache).
  useEffect(() => {
    if (!settings.filter.citations || !papers.length) return;
    void loadGraphCache().then((c) => setCitations(libraryCitations(papers, c)));
  }, [settings.filter.citations, papers]);

  useEffect(() => {
    if (focus) {
      setSelected(focus);
      setLocal(true);
    }
  }, [focus]);

  const filtered = useMemo(() => {
    if (!data) return null;
    return filterGraph(data, { ...settings.filter, query, center: local ? selected : null }, settings.filter.citations ? citations : []);
  }, [data, settings.filter, query, local, selected, citations]);

  const projectColor = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of data?.nodes ?? []) if (n.kind === "project" && n.info.group) m.set(n.info.group, n.info.color || hashColor(n.info.group));
    return m;
  }, [data]);

  const colorOf = useCallback(
    (n: KNode): string => {
      const gray = "#a0a4ad";
      switch (settings.colorBy) {
        case "project": {
          const g = n.info.group;
          return g ? projectColor.get(g) ?? hashColor(g) : gray;
        }
        case "collection": {
          const c = n.info.collections?.[0];
          return c ? hashColor(rootOf(collList, c)) : n.kind === "paper" ? gray : "#d4d4cf";
        }
        case "status":
          return STATUS_COLOR[n.info.status ?? ""] ?? KIND_COLOR[n.kind];
        default:
          return KIND_COLOR[n.kind];
      }
    },
    [settings.colorBy, projectColor, collList],
  );

  const view = useMemo(() => {
    if (!filtered) return { nodes: [] as ViewNode[], links: [] as ViewLink[], marked: new Set<string>() };
    const index = new Map(filtered.nodes.map((n, i) => [n.id, i]));
    const nodes: ViewNode[] = filtered.nodes.map((n) => {
      const d = filtered.degree.get(n.id) ?? 0;
      const base = n.kind === "tag" || n.kind === "author" ? 3 : n.kind === "journal" ? 3.5 : 4.5;
      return {
        id: n.id,
        label: nodeTitle(n),
        color: colorOf(n),
        r: (base + Math.min(10, Math.sqrt(d) * 1.7)) * settings.nodeScale,
        ring: n.kind === "tag" || n.kind === "author",
        created: createdMs(n) || undefined,
      };
    });
    const links: ViewLink[] = filtered.edges
      .map((e) => ({ s: index.get(e.s)!, t: index.get(e.t)!, dashed: e.kind === "project" || e.kind === "parent" || e.kind === "tag" || e.kind === "author" }))
      .filter((l) => l.s !== undefined && l.t !== undefined);
    const q = query.trim().toLowerCase();
    const marked = new Set<string>(q && !q.includes(":") ? filtered.nodes.filter((n) => nodeTitle(n).toLowerCase().includes(q)).map((n) => n.id) : []);
    return { nodes, links, marked };
  }, [filtered, colorOf, settings.nodeScale, query]);

  // Timelapse: reveal nodes in the order they were created.
  const span = useMemo(() => {
    const times = view.nodes.map((n) => n.created ?? 0).filter((x) => x > 0);
    return times.length ? { from: Math.min(...times), to: Math.max(...times) } : null;
  }, [view.nodes]);
  useEffect(() => {
    if (!playing || !span) return;
    const start = performance.now();
    const total = 12000;
    let id = 0;
    const step = () => {
      const p = Math.min(1, (performance.now() - start) / total);
      setUntil(span.from + (span.to - span.from) * p);
      if (p < 1) id = requestAnimationFrame(step);
      else {
        setPlaying(false);
        setUntil(null);
      }
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [playing, span]);

  const node = useMemo(() => {
    if (!selected || !data) return null;
    const n = data.nodes.find((x) => x.id === selected);
    if (n) return n;
    const i = selected.indexOf(":");
    const kind = selected.slice(0, i) as KNodeKind;
    return kind === "tag" || kind === "author" ? ({ id: selected, kind, info: { title: kind === "tag" ? `#${selected.slice(i + 1)}` : selected.slice(i + 1) } } as KNode) : null;
  }, [selected, data]);

  const neighbors = useMemo(() => {
    if (!node || !filtered) return [];
    const ids = new Set<string>();
    for (const e of filtered.edges) {
      if (e.s === node.id) ids.add(e.t);
      if (e.t === node.id) ids.add(e.s);
    }
    return filtered.nodes.filter((n) => ids.has(n.id)).sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  }, [node, filtered]);

  const counts = useMemo(() => {
    const m = new Map<KNodeKind, number>();
    for (const n of data?.nodes ?? []) m.set(n.kind, (m.get(n.kind) ?? 0) + 1);
    return m;
  }, [data]);

  const open = (id: string) => {
    if (id.startsWith("tag:")) {
      setQuery(`tag:${id.slice(4)}`);
      return;
    }
    const href = nodeHref(id);
    if (href) openKeroHref(href);
  };

  const toggleKind = (k: KNodeKind) => {
    const kinds = settings.filter.kinds.includes(k) ? settings.filter.kinds.filter((x) => x !== k) : [...settings.filter.kinds, k];
    setFilter({ kinds });
  };

  const f = settings.filter;
  const fc = settings.forces;
  const empty = data && data.nodes.length === 0;

  return (
    <div className="kg">
      <header className="feeds-head" data-tauri-drag-region>
        <h2>
          <Waypoints size={17} /> {t("kg.title")}
        </h2>
        {switcher}
        <span className="muted small">{filtered ? t("kg.stats", { nodes: filtered.nodes.length, edges: filtered.edges.length }) : ""}</span>
        <span className="spacer" />
        {notesToggle}
        <div className="kg-search">
          <Search size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("kg.searchPh")} />
          {query && (
            <button className="icon-btn" onClick={() => setQuery("")}>
              <X size={13} />
            </button>
          )}
        </div>
        <button className={`btn ${playing ? "primary" : ""}`} onClick={() => setPlaying((p) => !p)} disabled={!span} title={t("kg.timelapseHint")}>
          {playing ? <Pause size={14} /> : <Play size={14} />} {t("kg.timelapse")}
        </button>
        <button className="icon-btn" title={t("kg.fit")} onClick={() => handle.current?.fit()}>
          <Maximize2 size={15} />
        </button>
        <button className="icon-btn" title={t("common.refresh")} onClick={() => void reload(true)}>
          <RefreshCw size={15} />
        </button>
        <button className={`icon-btn ${panel ? "on" : ""}`} title={t("kg.settings")} onClick={() => setPanel((p) => !p)}>
          <SlidersHorizontal size={15} />
        </button>
      </header>
      {error && <div className="banner error">{error}</div>}
      <div className="kg-body">
        <div className="kg-canvas">
          {empty ? (
            <div className="empty-state">
              <div className="empty-icon">🕸️</div>
              <h2>{t("kg.emptyTitle")}</h2>
              <p className="muted">{t("kg.emptyDesc")}</p>
            </div>
          ) : (
            <GraphCanvas
              nodes={view.nodes}
              links={view.links}
              forces={fc}
              labelZoom={settings.labelZoom}
              linkWidth={settings.linkWidth}
              selected={selected}
              marked={view.marked}
              revealUntil={until}
              onSelect={setSelected}
              onOpen={open}
              onReady={(h) => (handle.current = h)}
            />
          )}
          {until !== null && <div className="kg-time">{fmt.date(new Date(until))}</div>}
          <div className="kg-legend small">
            {settings.colorBy === "kind"
              ? KIND_ORDER.filter((k) => k !== "tag" && k !== "author" && counts.get(k)).map((k) => (
                  <button key={k} className={`kg-chip ${f.kinds.includes(k) ? "" : "off"}`} onClick={() => toggleKind(k)} title={t("kg.toggleKind")}>
                    <i style={{ background: KIND_COLOR[k] }} /> {t(KIND_LABEL[k])} <em>{counts.get(k)}</em>
                  </button>
                ))
              : (settings.colorBy === "project"
                  ? [...projectColor.entries()].map(([g, c]) => [data?.nodes.find((n) => n.id === `project:${g}`)?.info.title ?? g, c] as const)
                  : settings.colorBy === "collection"
                    ? Object.entries(collections).map(([id, name]) => [name, hashColor(id)] as const)
                    : (["unread", "reading", "read", "idea", "active", "verified"] as const).map((s) => [t(`kg.status.${s}` as TKey), STATUS_COLOR[s]] as const)
                ).map(([name, c]) => (
                  <span key={name} className="kg-chip static">
                    <i style={{ background: c }} /> {name}
                  </span>
                ))}
          </div>
        </div>

        {panel && (
          <aside className="kg-panel">
            <h4>{t("kg.filters")}</h4>
            <label className="check small">
              <input type="checkbox" checked={f.tags} onChange={(e) => setFilter({ tags: e.target.checked })} /> {t("kg.showTags")}
            </label>
            <label className="check small">
              <input type="checkbox" checked={f.authors} onChange={(e) => setFilter({ authors: e.target.checked })} /> {t("kg.showAuthors")}
            </label>
            <label className="check small">
              <input type="checkbox" checked={f.citations} onChange={(e) => setFilter({ citations: e.target.checked })} /> {t("kg.showCitations")}
            </label>
            <label className="check small">
              <input type="checkbox" checked={f.orphans} onChange={(e) => setFilter({ orphans: e.target.checked })} /> {t("kg.showOrphans")}
            </label>
            <label className="check small">
              <input type="checkbox" checked={f.neighbors} onChange={(e) => setFilter({ neighbors: e.target.checked })} /> {t("kg.searchNeighbors")}
            </label>
            <p className="muted small">{t("kg.searchHelp")}</p>

            <h4>{t("kg.display")}</h4>
            <label className="kg-field small">
              {t("kg.colorBy")}
              <select value={settings.colorBy} onChange={(e) => save({ ...settings, colorBy: e.target.value as ColorBy })}>
                <option value="kind">{t("kg.color.kind")}</option>
                <option value="project">{t("kg.color.project")}</option>
                <option value="collection">{t("kg.color.collection")}</option>
                <option value="status">{t("kg.color.status")}</option>
              </select>
            </label>
            <Slider label={t("kg.nodeSize")} value={settings.nodeScale} min={0.5} max={2.5} step={0.1} onChange={(v) => save({ ...settings, nodeScale: v })} />
            <Slider label={t("kg.linkWidth")} value={settings.linkWidth} min={0.3} max={3} step={0.1} onChange={(v) => save({ ...settings, linkWidth: v })} />
            <Slider label={t("kg.labelZoom")} value={settings.labelZoom} min={0.3} max={3} step={0.1} onChange={(v) => save({ ...settings, labelZoom: v })} />

            <h4>{t("kg.forces")}</h4>
            <Slider label={t("kg.force.center")} value={fc.center} min={0} max={0.3} step={0.01} onChange={(v) => save({ ...settings, forces: { ...fc, center: v } })} />
            <Slider label={t("kg.force.repel")} value={fc.repel} min={0.1} max={4} step={0.1} onChange={(v) => save({ ...settings, forces: { ...fc, repel: v } })} />
            <Slider label={t("kg.force.link")} value={fc.link} min={0.1} max={2} step={0.05} onChange={(v) => save({ ...settings, forces: { ...fc, link: v } })} />
            <Slider label={t("kg.force.distance")} value={fc.distance} min={15} max={250} step={5} onChange={(v) => save({ ...settings, forces: { ...fc, distance: v } })} />
            <button className="btn small ghost" onClick={() => save(DEFAULTS)}>
              {t("kg.reset")}
            </button>
          </aside>
        )}

        {node && (
          <aside className="kg-side">
            <button className="icon-btn close" onClick={() => setSelected(null)}>
              <X size={15} />
            </button>
            <div className="kg-kind small">
              <i style={{ background: KIND_COLOR[node.kind] }} /> {t(KIND_LABEL[node.kind])}
              {node.info.created ? <span className="muted"> · {node.info.created.slice(0, 10)}</span> : null}
            </div>
            <h3>{nodeTitle(node)}</h3>
            {!!node.info.authors?.length && <div className="muted small">{node.info.authors.slice(0, 4).join(", ")}</div>}
            {!!node.info.tags?.length && (
              <div className="kg-tags">
                {node.info.tags.map((tag) => (
                  <button key={tag} className="chip tiny" onClick={() => setQuery(`tag:${tag}`)}>
                    #{tag}
                  </button>
                ))}
              </div>
            )}
            <div className="row gap">
              {nodeHref(node) && (
                <button className="btn small primary" onClick={() => open(node.id)}>
                  <ExternalLink size={13} /> {t("kg.open")}
                </button>
              )}
              <button className={`btn small ${local ? "on" : ""}`} onClick={() => setLocal((l) => !l)} title={t("kg.localHint")}>
                <Crosshair size={13} /> {local ? t("kg.global") : t("kg.local")}
              </button>
              {local && (
                <select className="kg-depth" value={f.depth} onChange={(e) => setFilter({ depth: Number(e.target.value) })}>
                  {[1, 2, 3].map((d) => (
                    <option key={d} value={d}>
                      {t("kg.depth", { n: d })}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <h4>{t("kg.links", { n: neighbors.length })}</h4>
            <ul className="kg-neighbors">
              {neighbors.slice(0, 80).map((n) => (
                <li key={n.id}>
                  <i style={{ background: KIND_COLOR[n.kind] }} />
                  <button className="link small" onClick={() => setSelected(n.id)} onDoubleClick={() => open(n.id)}>
                    {nodeTitle(n)}
                  </button>
                </li>
              ))}
            </ul>
            {["paper", "page", "idea", "project"].includes(node.kind) && <Mentions id={node.id} />}
          </aside>
        )}
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="kg-field small">
      <span>
        {label} <em>{Math.round(value * 100) / 100}</em>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** Notes that mention this node without linking to it, with a one-click "link it". */
export function Mentions({ id, compact }: { id: string; compact?: boolean }) {
  const { t } = useI18n();
  const [list, setList] = useState<Mention[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setList(null);
    setMsg(null);
    api
      .graphMentions(id)
      .then((l) => alive && setList(l))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [id]);
  const href = nodeHref(id);
  if (!list || !list.length || !href) return null;
  const link = async (m: Mention) => {
    try {
      const ok = await api.graphLinkMention(m.path, m.phrase, href);
      if (ok) setList((l) => (l ?? []).filter((x) => x.path !== m.path));
      setMsg(ok ? t("kg.linked") : t("kg.linkFailed"));
    } catch (e) {
      setMsg(errorText(e));
    }
  };
  return (
    <div className={`kg-mentions ${compact ? "compact" : ""}`}>
      <h4>{t("kg.mentions", { n: list.length })}</h4>
      <p className="muted small">{t("kg.mentionsHint")}</p>
      {list.slice(0, compact ? 5 : 12).map((m) => (
        <div key={m.path} className="kg-mention">
          <div className="small">
            <b>{m.title}</b>
          </div>
          <div className="muted small snippet">{renderSnippet(m.snippet)}</div>
          <button className="btn tiny" onClick={() => void link(m)}>
            <Link2 size={11} /> {t("kg.linkIt")}
          </button>
        </div>
      ))}
      {msg && <div className="muted small">{msg}</div>}
    </div>
  );
}

function renderSnippet(s: string): ReactNode {
  const parts = s.split(/(\u0001[^\u0002]*\u0002)/);
  return parts.map((p, i) => (p.startsWith("\u0001") ? <mark key={i}>{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>));
}
