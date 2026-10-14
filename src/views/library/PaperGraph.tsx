import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, Crosshair, Download, Maximize2, Pause, Play, Search, SlidersHorizontal, Square, Waypoints, X } from "lucide-react";
import { errorText } from "../../lib/api";
import { GraphCanvas, type GraphCanvasHandle, type ViewLink, type ViewNode, type ViewRegion } from "../../components/GraphCanvas";
import type { Forces } from "../../lib/kgraph";
import { fetchRefs, libraryCitations, loadGraphCache, needsFetch, type GraphCache } from "../../lib/graph";
import { buildPaperGraph, collectionColors, groupAnchors } from "../../lib/paperGraph";
import type { Collection, PaperMeta } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";

interface Settings {
  cites: boolean;
  coauthors: boolean;
  loose: boolean;
  minShared: number;
  regions: boolean;
  sizeBy: "citedBy" | "degree";
  /** Collection ids hidden ("" = papers in no collection). */
  hidden: string[];
  statuses: string[];
  yearFrom: string;
  yearTo: string;
}

const KEY = "kero.pgraph.v1";
const DEFAULTS: Settings = {
  cites: true,
  coauthors: true,
  loose: false,
  minShared: 1,
  regions: true,
  sizeBy: "citedBy",
  hidden: [],
  statuses: [],
  yearFrom: "",
  yearTo: "",
};
const STATUSES = ["unread", "reading", "read"] as const;
const FORCES: Forces = { center: 0.06, repel: 1.6, link: 0.6, distance: 70 };
const GRAY = "#a0a4ad";

function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<Settings>) };
  } catch {
    return DEFAULTS;
  }
}

const short = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Library papers only: citations (arrows), shared authors, and collections as coloured areas. */
export function PaperGraph({
  papers,
  collections,
  focus,
  switcher,
  notesToggle,
  onOpenPaper,
}: {
  papers: PaperMeta[];
  collections: Collection[];
  focus?: string | null;
  switcher?: ReactNode;
  notesToggle?: ReactNode;
  onOpenPaper: (id: string) => void;
}) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [cache, setCache] = useState<GraphCache | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [local, setLocal] = useState(false);
  const [panel, setPanel] = useState(true);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [until, setUntil] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const handle = useRef<GraphCanvasHandle | null>(null);
  const cancel = useRef(false);

  const save = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  // Fit the view once the citation links are in and the layout has settled.
  useEffect(() => {
    if (!cache) return;
    const id = window.setTimeout(() => handle.current?.fit(), 900);
    return () => window.clearTimeout(id);
  }, [cache, settings.regions, settings.hidden.length]);

  useEffect(() => {
    void loadGraphCache().then(setCache);
    return () => {
      cancel.current = true;
    };
  }, []);

  useEffect(() => {
    if (focus?.startsWith("paper:")) {
      setSelected(focus.slice(6));
      setLocal(true);
    }
  }, [focus]);

  const colors = useMemo(() => collectionColors(collections.map((c) => c.id)), [collections]);
  const collectionName = useMemo(() => new Map(collections.map((c) => [c.id, c.name])), [collections]);
  const known = useMemo(() => new Set(collections.map((c) => c.id)), [collections]);

  // Papers that pass the collection / status / year filters.
  const shown = useMemo(() => {
    const hidden = new Set(settings.hidden);
    const from = Number(settings.yearFrom) || 0;
    const to = Number(settings.yearTo) || 0;
    return papers.filter((p) => {
      const cs = p.collections.filter((c) => known.has(c));
      if (cs.length ? cs.every((c) => hidden.has(c)) : hidden.has("")) return false;
      if (settings.statuses.length && !settings.statuses.includes(p.status)) return false;
      if ((from || to) && !p.year) return false;
      if (from && p.year! < from) return false;
      if (to && p.year! > to) return false;
      return true;
    });
  }, [papers, settings.hidden, settings.statuses, settings.yearFrom, settings.yearTo, known]);

  const citations = useMemo(() => (cache ? libraryCitations(papers, cache) : []), [cache, papers]);
  const data = useMemo(
    () => buildPaperGraph(shown, settings.cites ? citations : [], { coauthors: settings.coauthors, loose: settings.loose, minShared: settings.minShared }),
    [shown, citations, settings.cites, settings.coauthors, settings.loose, settings.minShared],
  );

  // Local view: the selected paper and its direct neighbours.
  const visible = useMemo(() => {
    const all = data.papers.map((_, i) => i);
    const sel = selected ? data.papers.findIndex((p) => p.id === selected) : -1;
    if (!local || sel < 0) return all;
    const keep = new Set([sel]);
    for (const [a, b] of data.cites) if (a === sel || b === sel) (keep.add(a), keep.add(b));
    for (const e of data.coauthors) if (e.s === sel || e.t === sel) (keep.add(e.s), keep.add(e.t));
    return all.filter((i) => keep.has(i));
  }, [data, local, selected]);

  const view = useMemo(() => {
    const pos = new Map<number, number>(visible.map((i, k) => [i, k] as [number, number]));
    const degree = new Array(data.papers.length).fill(0);
    for (const [a, b] of data.cites) (degree[a]++, degree[b]++);
    for (const e of data.coauthors) (degree[e.s]++, degree[e.t]++);
    const visibleCollections = (p: PaperMeta) => p.collections.filter((c) => known.has(c) && !settings.hidden.includes(c));
    const nodes: ViewNode[] = visible.map((i) => {
      const p = data.papers[i];
      const cs = visibleCollections(p);
      const v = settings.sizeBy === "citedBy" ? data.citedBy[i] : degree[i];
      return {
        id: p.id,
        label: p.title || p.originalName || p.id,
        color: cs.length ? colors.get(cs[0])! : GRAY,
        colors: cs.length > 1 ? cs.map((c) => colors.get(c)!) : undefined,
        r: 4.5 + Math.min(13, Math.sqrt(v) * 2.4),
        created: p.year ? new Date(p.year, 0, 1).getTime() : undefined,
      };
    });
    const links: ViewLink[] = [];
    for (const e of data.coauthors) {
      if (!pos.has(e.s) || !pos.has(e.t)) continue;
      links.push({ s: pos.get(e.s)!, t: pos.get(e.t)!, width: Math.min(4, 0.8 + e.shared.length * 0.7), color: "#b7791f", dashed: true });
    }
    for (const [a, b] of data.cites) {
      if (!pos.has(a) || !pos.has(b)) continue;
      links.push({ s: pos.get(a)!, t: pos.get(b)!, arrow: true, width: 1.1 });
    }
    const regionIds = settings.regions ? collections.map((c) => c.id).filter((id) => !settings.hidden.includes(id)) : [];
    const regions: ViewRegion[] = regionIds
      .map((id) => ({
        id,
        label: collectionName.get(id) ?? id,
        color: colors.get(id)!,
        members: visible.map((i, k) => (data.papers[i].collections.includes(id) ? k : -1)).filter((k) => k >= 0),
      }))
      .filter((r) => r.members.length > 0);
    const anchorOf = groupAnchors(
      regions.map((r) => r.id),
      nodes.length,
    );
    const anchors = settings.regions
      ? visible.map((i) => {
          const cs = data.papers[i].collections.filter((c) => anchorOf.has(c));
          if (!cs.length) return null;
          const pts = cs.map((c) => anchorOf.get(c)!);
          return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
        })
      : null;
    return { nodes, links, regions, anchors };
  }, [data, visible, settings.sizeBy, settings.regions, settings.hidden, colors, collections, collectionName, known]);

  const marked = useMemo(() => {
    const q = query.trim().toLowerCase();
    return new Set<string>(
      q ? visible.map((i) => data.papers[i]).filter((p) => `${p.title} ${p.authors.join(" ")} ${p.venue} ${p.year ?? ""}`.toLowerCase().includes(q)).map((p) => p.id) : [],
    );
  }, [query, visible, data]);

  // Timelapse by publication year.
  const span = useMemo(() => {
    const ys = view.nodes.map((n) => n.created ?? 0).filter((x) => x > 0);
    return ys.length > 1 ? { from: Math.min(...ys), to: Math.max(...ys) } : null;
  }, [view.nodes]);
  useEffect(() => {
    if (!playing || !span) return;
    const start = performance.now();
    let id = 0;
    const step = () => {
      const p = Math.min(1, (performance.now() - start) / 10000);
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

  const todo = useMemo(() => (cache ? needsFetch(papers, cache) : []), [cache, papers]);
  const fetched = cache ? papers.filter((p) => cache.refs[p.id]?.refs).length : 0;
  const fetchCitations = async () => {
    if (!cache || busy || !todo.length) return;
    cancel.current = false;
    setError(null);
    setBusy({ done: 0, total: todo.length });
    try {
      const next = await fetchRefs(todo, cache, (done, total) => setBusy({ done, total }), () => cancel.current);
      setCache({ ...next });
      const failed = todo.filter((p) => next.refs[p.id]?.error === "rate_limited").length;
      if (failed) setError(t("graph.rateLimited", { n: failed }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  // Details of the selected paper.
  const detail = useMemo(() => {
    const i = selected ? data.papers.findIndex((p) => p.id === selected) : -1;
    if (i < 0) return null;
    return {
      paper: data.papers[i],
      cites: data.cites.filter(([a]) => a === i).map(([, b]) => data.papers[b]),
      citedBy: data.cites.filter(([, b]) => b === i).map(([a]) => data.papers[a]),
      coauthors: data.coauthors.filter((e) => e.s === i || e.t === i).map((e) => ({ paper: data.papers[e.s === i ? e.t : e.s], shared: e.shared })),
    };
  }, [selected, data]);

  const toggleHidden = (id: string) => save({ hidden: settings.hidden.includes(id) ? settings.hidden.filter((x) => x !== id) : [...settings.hidden, id] });
  const toggleStatus = (s: string) => save({ statuses: settings.statuses.includes(s) ? settings.statuses.filter((x) => x !== s) : [...settings.statuses, s] });
  const uncategorized = papers.filter((p) => !p.collections.some((c) => known.has(c))).length;

  const paperRow = (p: PaperMeta, extra?: string) => (
    <li key={p.id}>
      <i style={{ background: colors.get(p.collections.find((c) => known.has(c)) ?? "") ?? GRAY }} />
      <button className="link small" onClick={() => setSelected(p.id)} onDoubleClick={() => onOpenPaper(p.id)} title={p.title}>
        {short(p.title, 64)}
        {p.year ? ` (${p.year})` : ""}
      </button>
      {extra && <em className="muted small">{extra}</em>}
    </li>
  );

  return (
    <div className="kg">
      <header className="feeds-head" data-tauri-drag-region>
        <h2>
          <Waypoints size={17} /> {t("pg.title")}
        </h2>
        {switcher}
        <span className="muted small">{t("pg.stats", { papers: view.nodes.length, cites: data.cites.length, co: data.coauthors.length })}</span>
        <span className="spacer" />
        {notesToggle}
        <div className="kg-search pg-search">
          <Search size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("pg.searchPh")} />
          {query && (
            <button className="icon-btn" onClick={() => setQuery("")}>
              <X size={13} />
            </button>
          )}
        </div>
        <button className={`btn ${playing ? "primary" : ""}`} onClick={() => setPlaying((p) => !p)} disabled={!span} title={t("pg.timelapseHint")}>
          {playing ? <Pause size={14} /> : <Play size={14} />} {t("kg.timelapse")}
        </button>
        <button className="icon-btn" title={t("kg.fit")} onClick={() => handle.current?.fit()}>
          <Maximize2 size={15} />
        </button>
        <button className={`icon-btn ${panel ? "on" : ""}`} title={t("kg.settings")} onClick={() => setPanel((p) => !p)}>
          <SlidersHorizontal size={15} />
        </button>
      </header>
      {error && <div className="banner error">{error}</div>}
      <div className="kg-body">
        {panel && (
          <aside className="kg-panel pg-panel">
            <h4>{t("pg.links")}</h4>
            <label className="check small">
              <input type="checkbox" checked={settings.cites} onChange={(e) => save({ cites: e.target.checked })} />
              <span className="pg-key arrow" /> {t("pg.cites")} <em className="muted">{citations.length}</em>
            </label>
            <label className="check small">
              <input type="checkbox" checked={settings.coauthors} onChange={(e) => save({ coauthors: e.target.checked })} />
              <span className="pg-key co" /> {t("pg.coauthors")} <em className="muted">{settings.coauthors ? data.coauthors.length : ""}</em>
            </label>
            {settings.coauthors && (
              <div className="pg-sub">
                <label className="kg-field small">
                  {t("pg.match")}
                  <select value={settings.loose ? "loose" : "full"} onChange={(e) => save({ loose: e.target.value === "loose" })}>
                    <option value="full">{t("pg.matchFull")}</option>
                    <option value="loose">{t("pg.matchLoose")}</option>
                  </select>
                </label>
                <label className="kg-field small">
                  {t("pg.minShared")}
                  <select value={settings.minShared} onChange={(e) => save({ minShared: Number(e.target.value) })}>
                    {[1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {t("pg.minSharedN", { n })}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <div className="pg-fetch small">
              <span className="muted">{t("pg.fetched", { n: fetched, total: papers.length })}</span>
              {busy ? (
                <button className="btn tiny" onClick={() => (cancel.current = true)}>
                  <Square size={11} /> {t("graph.fetching", { done: busy.done, total: busy.total })}
                </button>
              ) : (
                <button className="btn tiny" disabled={!todo.length} onClick={() => void fetchCitations()} title={t("pg.fetchHint")}>
                  <Download size={12} /> {todo.length ? t("pg.fetch", { n: todo.length }) : t("pg.fetchDone")}
                </button>
              )}
            </div>

            <h4>{t("pg.collections")}</h4>
            <label className="check small">
              <input type="checkbox" checked={settings.regions} onChange={(e) => save({ regions: e.target.checked })} /> {t("pg.regions")}
            </label>
            <div className="pg-colls">
              {collections.map((c) => {
                const n = papers.filter((p) => p.collections.includes(c.id)).length;
                return (
                  <label key={c.id} className={`check small ${settings.hidden.includes(c.id) ? "off" : ""}`}>
                    <input type="checkbox" checked={!settings.hidden.includes(c.id)} onChange={() => toggleHidden(c.id)} />
                    <i style={{ background: colors.get(c.id) }} />
                    <span className="grow">{c.name}</span>
                    <em className="muted">{n}</em>
                  </label>
                );
              })}
              <label className={`check small ${settings.hidden.includes("") ? "off" : ""}`}>
                <input type="checkbox" checked={!settings.hidden.includes("")} onChange={() => toggleHidden("")} />
                <i style={{ background: GRAY }} />
                <span className="grow">{t("pg.uncategorized")}</span>
                <em className="muted">{uncategorized}</em>
              </label>
            </div>
            {collections.length === 0 && <p className="muted small">{t("pg.noCollections")}</p>}

            <h4>{t("pg.filter")}</h4>
            <div className="pg-status">
              {STATUSES.map((s) => (
                <button key={s} className={`kg-chip ${settings.statuses.length === 0 || settings.statuses.includes(s) ? "" : "off"}`} onClick={() => toggleStatus(s)}>
                  {t(`kg.status.${s}` as TKey)}
                </button>
              ))}
            </div>
            <div className="pg-years small">
              <input inputMode="numeric" placeholder={t("pg.yearFrom")} value={settings.yearFrom} onChange={(e) => save({ yearFrom: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
              <span>–</span>
              <input inputMode="numeric" placeholder={t("pg.yearTo")} value={settings.yearTo} onChange={(e) => save({ yearTo: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
            </div>
            <label className="kg-field small">
              {t("pg.sizeBy")}
              <select value={settings.sizeBy} onChange={(e) => save({ sizeBy: e.target.value as Settings["sizeBy"] })}>
                <option value="citedBy">{t("pg.sizeCitedBy")}</option>
                <option value="degree">{t("pg.sizeDegree")}</option>
              </select>
            </label>
            <button className="btn small ghost" onClick={() => save(DEFAULTS)}>
              {t("kg.reset")}
            </button>
          </aside>
        )}

        <div className="kg-canvas">
          {papers.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">🕸️</div>
              <h2>{t("pg.emptyTitle")}</h2>
              <p className="muted">{t("pg.emptyDesc")}</p>
            </div>
          ) : (
            <GraphCanvas
              nodes={view.nodes}
              links={view.links}
              regions={view.regions}
              anchors={view.anchors}
              anchorStrength={settings.regions ? 2 : 0}
              forces={FORCES}
              selected={selected}
              marked={marked}
              revealUntil={until}
              labelZoom={1}
              onSelect={setSelected}
              onOpen={onOpenPaper}
              onReady={(h) => (handle.current = h)}
            />
          )}
          {until !== null && <div className="kg-time">{new Date(until).getFullYear()}</div>}
          {!settings.cites && !settings.coauthors && <div className="kg-legend small"><span className="kg-chip static">{t("pg.noLinks")}</span></div>}
        </div>

        {detail && (
          <aside className="kg-side">
            <button className="icon-btn close" onClick={() => (setSelected(null), setLocal(false))}>
              <X size={15} />
            </button>
            <div className="kg-kind small muted">
              {[detail.paper.year, detail.paper.venue].filter(Boolean).join(" · ")}
            </div>
            <h3>{detail.paper.title}</h3>
            {!!detail.paper.authors.length && <div className="muted small">{short(detail.paper.authors.join(", "), 160)}</div>}
            {detail.paper.collections.some((c) => known.has(c)) && (
              <div className="kg-tags">
                {detail.paper.collections
                  .filter((c) => known.has(c))
                  .map((c) => (
                    <span key={c} className="chip tiny" style={{ borderColor: colors.get(c), color: colors.get(c) }}>
                      {collectionName.get(c)}
                    </span>
                  ))}
              </div>
            )}
            <div className="row gap">
              <button className="btn small primary" onClick={() => onOpenPaper(detail.paper.id)}>
                <BookOpen size={13} /> {t("pg.open")}
              </button>
              <button className={`btn small ${local ? "on" : ""}`} onClick={() => setLocal((l) => !l)} title={t("kg.localHint")}>
                <Crosshair size={13} /> {local ? t("kg.global") : t("kg.local")}
              </button>
            </div>
            <h4>{t("pg.citesList", { n: detail.cites.length })}</h4>
            {detail.cites.length ? <ul className="kg-neighbors">{detail.cites.map((p) => paperRow(p))}</ul> : <p className="muted small">—</p>}
            <h4>{t("pg.citedByList", { n: detail.citedBy.length })}</h4>
            {detail.citedBy.length ? <ul className="kg-neighbors">{detail.citedBy.map((p) => paperRow(p))}</ul> : <p className="muted small">—</p>}
            <h4>{t("pg.coauthorList", { n: detail.coauthors.length })}</h4>
            {detail.coauthors.length ? (
              <ul className="kg-neighbors">{detail.coauthors.map(({ paper, shared }) => paperRow(paper, short(shared.join(", "), 40)))}</ul>
            ) : (
              <p className="muted small">—</p>
            )}
            {!cache?.refs[detail.paper.id]?.refs && <p className="muted small">{t("pg.noRefsYet")}</p>}
          </aside>
        )}
      </div>
    </div>
  );
}
