import { useCallback, useEffect, useMemo, useState } from "react";
import { BellRing, BookOpen, Check, ChevronDown, ChevronRight, Clock, ExternalLink, Pause, Play, Plus, Quote, RefreshCw, Rss, Tag, Trash2, User, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { checkIfDue, loadState, loadSubs, runFeeds, saveSubs, setItemState, setManyStates, type FeedItem, type FeedState, type FeedSub, type ItemState, type SubKind } from "../../lib/feeds";
import { addToLibrary, s2Id } from "../../lib/research";
import { newId } from "../../lib/records";
import type { PaperMeta } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";

const KIND_ICON: Record<SubKind, typeof Rss> = { keyword: Tag, author: User, category: Rss, cites: Quote };
const KIND_LABEL: Record<SubKind, TKey> = {
  keyword: "feeds.kind.keyword",
  author: "feeds.kind.author",
  category: "feeds.kind.category",
  cites: "feeds.kind.cites",
};
const CATEGORIES = ["cs.AI", "cs.LG", "cs.CL", "cs.CV", "cs.RO", "cs.IR", "cs.HC", "stat.ML", "eess.SP", "eess.IV", "q-bio.NC", "physics.comp-ph", "math.OC"];

export function FeedsPane({
  papers,
  onAdded,
  onOpenPaper,
  onCount,
}: {
  papers: PaperMeta[];
  onAdded: (p: PaperMeta) => void;
  onOpenPaper: (id: string) => void;
  onCount?: (n: number) => void;
}) {
  const { t, fmt } = useI18n();
  const [subs, setSubs] = useState<FeedSub[]>([]);
  const [state, setState] = useState<FeedState | null>(null);
  const [filter, setFilter] = useState<ItemState>("new");
  const [subFilter, setSubFilter] = useState("");
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  const apply = useCallback(
    (s: FeedState) => {
      setState(s);
      onCount?.(s.items.filter((i) => i.state === "new").length);
    },
    [onCount],
  );

  useEffect(() => {
    let alive = true;
    void Promise.all([loadSubs(), loadState()]).then(([s, st]) => {
      if (!alive) return;
      setSubs(s);
      apply(st);
      if (s.length === 0) setManage(true);
    });
    // Due for the daily check?
    void checkIfDue(async () => papers).then((r) => alive && r && apply(r.state));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runNow = async () => {
    if (busy) return;
    setError(null);
    setBusy({ done: 0, total: subs.length });
    try {
      const r = await runFeeds(subs, papers, (done, total) => setBusy({ done, total }));
      apply(r.state);
      if (r.state.errors?.length) setError(r.state.errors.map((e) => `${subs.find((s) => s.id === e.sub)?.label ?? e.sub}: ${explain(e.message)}`).join("\n"));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const explain = (m: string) =>
    m.includes("rate_limited") ? t("feeds.err.rate") : m.includes("no_id") ? t("feeds.err.noId") : m.includes("not_found") ? t("feeds.err.notFound") : m;

  const updateSubs = async (next: FeedSub[]) => {
    setSubs(next);
    try {
      await saveSubs(next);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const mark = async (it: FeedItem, st: ItemState) => apply(await setItemState(it.key, st));

  const add = async (it: FeedItem) => {
    setAdding(it.key);
    try {
      const subTags = it.subs.map((id) => subs.find((s) => s.id === id)).filter((s): s is FeedSub => !!s && s.kind === "keyword").map((s) => s.query.split(/[,;，；]/)[0].trim().toLowerCase());
      const p = await addToLibrary(it, [...new Set(subTags)].slice(0, 3));
      onAdded(p);
      apply(await setItemState(it.key, "added", p.id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setAdding(null);
    }
  };

  const items = useMemo(
    () => (state?.items ?? []).filter((i) => i.state === filter && (!subFilter || i.subs.includes(subFilter))),
    [state, filter, subFilter],
  );
  const counts = (st: ItemState) => (state?.items ?? []).filter((i) => i.state === st).length;

  return (
    <div className="feeds">
      <header className="feeds-head" data-tauri-drag-region>
        <h2>
          <BellRing size={17} /> {t("feeds.title")}
        </h2>
        <span className="muted small">
          {state?.lastRun ? t("feeds.lastRun", { time: `${fmt.monthDay(new Date(state.lastRun))} ${fmt.time(new Date(state.lastRun))}` }) : t("feeds.never")}
        </span>
        <span className="spacer" />
        <button className="btn" onClick={() => setManage((m) => !m)}>
          <Rss size={14} /> {t("feeds.subs", { n: subs.length })} {manage ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
        <button className="btn primary" onClick={runNow} disabled={!!busy || subs.length === 0}>
          <RefreshCw size={14} className={busy ? "spin" : ""} /> {busy ? t("feeds.checking", { done: busy.done, total: busy.total }) : t("feeds.checkNow")}
        </button>
      </header>

      {manage && <SubsManager subs={subs} papers={papers} onChange={updateSubs} />}
      {error && (
        <div className="banner error pre">
          {error}
          <button className="icon-btn" onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      <div className="feeds-filters">
        <div className="segmented">
          {(["new", "later", "added", "dismissed"] as ItemState[]).map((st) => (
            <button key={st} className={filter === st ? "on" : ""} onClick={() => setFilter(st)}>
              {t(`feeds.state.${st}` as TKey)} <em>{counts(st)}</em>
            </button>
          ))}
        </div>
        {subs.length > 1 && (
          <select value={subFilter} onChange={(e) => setSubFilter(e.target.value)}>
            <option value="">{t("feeds.allSubs")}</option>
            {subs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        )}
        <span className="spacer" />
        {filter === "new" && items.length > 0 && (
          <button className="btn small ghost" onClick={async () => apply(await setManyStates(items.map((i) => i.key), "dismissed"))}>
            <X size={13} /> {t("feeds.dismissAll")}
          </button>
        )}
      </div>

      <div className="feeds-list">
        {subs.length === 0 && <div className="empty-state small"><p className="muted">{t("feeds.noSubs")}</p></div>}
        {subs.length > 0 && items.length === 0 && <p className="muted small pad">{filter === "new" ? t("feeds.noneNew") : t("feeds.none")}</p>}
        {items.map((it) => {
          const expanded = open === it.key;
          return (
            <article key={it.key} className={`feed-item ${expanded ? "open" : ""}`}>
              <div className="feed-main" onClick={() => setOpen(expanded ? null : it.key)}>
                <div className="feed-title">{it.title}</div>
                <div className="feed-meta muted small">
                  {it.authors.slice(0, 4).join(", ")}
                  {it.authors.length > 4 ? " et al." : ""} · {it.date || it.year} {it.venue ? `· ${it.venue}` : ""}
                  {typeof it.citations === "number" ? ` · ${t("graph.cites", { n: it.citations })}` : ""}
                </div>
                <div className="feed-subs">
                  {it.subs.map((id) => {
                    const s = subs.find((x) => x.id === id);
                    if (!s) return null;
                    const Icon = KIND_ICON[s.kind];
                    return (
                      <span key={id} className="chip tiny">
                        <Icon size={10} /> {s.label}
                      </span>
                    );
                  })}
                </div>
                {expanded && it.abstract && <p className="feed-abstract">{it.abstract}</p>}
              </div>
              <div className="feed-actions">
                {it.state === "added" && it.paperId ? (
                  <button className="btn small" onClick={() => onOpenPaper(it.paperId!)}>
                    <BookOpen size={13} /> {t("feeds.open")}
                  </button>
                ) : (
                  <button className="btn small primary" disabled={adding === it.key} onClick={() => void add(it)}>
                    <Plus size={13} /> {adding === it.key ? t("common.loading") : t("feeds.add")}
                  </button>
                )}
                {it.state !== "later" && it.state !== "added" && (
                  <button className="btn small ghost" title={t("feeds.laterHint")} onClick={() => void mark(it, "later")}>
                    <Clock size={13} /> {t("feeds.later")}
                  </button>
                )}
                {it.state !== "dismissed" && it.state !== "added" && (
                  <button className="btn small ghost" onClick={() => void mark(it, "dismissed")}>
                    <X size={13} /> {t("feeds.dismiss")}
                  </button>
                )}
                {(it.state === "dismissed" || it.state === "later") && (
                  <button className="btn small ghost" onClick={() => void mark(it, "new")}>
                    <Check size={13} /> {t("feeds.restore")}
                  </button>
                )}
                {it.url && (
                  <button className="icon-btn" title={it.url} onClick={() => void api.openUrl(it.url)}>
                    <ExternalLink size={14} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function SubsManager({ subs, papers, onChange }: { subs: FeedSub[]; papers: PaperMeta[]; onChange: (s: FeedSub[]) => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<SubKind>("keyword");
  const [q, setQ] = useState("");
  const citable = useMemo(() => papers.filter((p) => s2Id(p)).sort((a, b) => (a.title || "").localeCompare(b.title || "")), [papers]);

  const add = () => {
    const query = q.trim();
    if (!query) return;
    const label = kind === "cites" ? `↩ ${(papers.find((p) => p.id === query)?.title ?? query).slice(0, 48)}` : kind === "category" ? query : query;
    if (subs.some((s) => s.kind === kind && s.query.toLowerCase() === query.toLowerCase())) return;
    onChange([...subs, { id: newId("sub"), kind, query, label, createdAt: new Date().toISOString() }]);
    setQ("");
  };

  return (
    <section className="card subs-card">
      <p className="muted small">{t("feeds.subsHint")}</p>
      <div className="subs-list">
        {subs.map((s) => {
          const Icon = KIND_ICON[s.kind];
          return (
            <div key={s.id} className={`sub-row ${s.paused ? "paused" : ""}`}>
              <Icon size={14} />
              <span className="sub-kind muted small">{t(KIND_LABEL[s.kind])}</span>
              <span className="sub-label">{s.label}</span>
              <span className="spacer" />
              <button className="icon-btn" title={s.paused ? t("feeds.resume") : t("feeds.pause")} onClick={() => onChange(subs.map((x) => (x.id === s.id ? { ...x, paused: !x.paused } : x)))}>
                {s.paused ? <Play size={14} /> : <Pause size={14} />}
              </button>
              <button className="icon-btn" title={t("common.delete")} onClick={() => onChange(subs.filter((x) => x.id !== s.id))}>
                <Trash2 size={14} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="sub-add">
        <select value={kind} onChange={(e) => { setKind(e.target.value as SubKind); setQ(""); }}>
          {(Object.keys(KIND_LABEL) as SubKind[]).map((k) => (
            <option key={k} value={k}>
              {t(KIND_LABEL[k])}
            </option>
          ))}
        </select>
        {kind === "cites" ? (
          <select value={q} onChange={(e) => setQ(e.target.value)} className="grow">
            <option value="">{citable.length ? t("feeds.pickPaper") : t("feeds.noCitable")}</option>
            {citable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title.slice(0, 90)}
              </option>
            ))}
          </select>
        ) : (
          <>
            <input
              className="grow"
              value={q}
              list={kind === "category" ? "arxiv-cats" : undefined}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && add()}
              placeholder={t(`feeds.ph.${kind}` as TKey)}
            />
            <datalist id="arxiv-cats">
              {CATEGORIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </>
        )}
        <button className="btn primary" onClick={add} disabled={!q.trim()}>
          <Plus size={14} /> {t("feeds.addSub")}
        </button>
      </div>
    </section>
  );
}
