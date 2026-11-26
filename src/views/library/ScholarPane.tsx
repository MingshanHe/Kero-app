// Library › Academic homepage: your publications and citations, followed authors, recommendations.
import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, ExternalLink, GraduationCap, Loader2, Plus, RefreshCw, Search, Trash2, UserPlus } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { addToLibrary } from "../../lib/research";
import type { PaperMeta } from "../../lib/types";
import { useI18n } from "../../i18n";
import {
  inLibrary,
  newCiting,
  loadCache,
  loadGoogleFollows,
  loadGoogleMe,
  loadLinks,
  refresh,
  saveCache,
  saveLinks,
  searchAuthors,
  toRemote,
  type Cache,
  type CitingWork,
  type GoogleProfile,
  type Links,
  type OaAuthor,
  type OaWork,
} from "../../lib/scholar";

type Tab = "me" | "cited" | "follows" | "recs";

export function ScholarPane({ papers, onAdded, onOpenPaper }: { papers: PaperMeta[]; onAdded: (p: PaperMeta) => void; onOpenPaper: (id: string) => void }) {
  const { t, fmt } = useI18n();
  const [tab, setTab] = useState<Tab>("me");
  const [links, setLinks] = useState<Links | null>(null);
  const [cache, setCache] = useState<Cache | null>(null);
  const [google, setGoogle] = useState<GoogleProfile | null>(null);
  const [gFollows, setGFollows] = useState<GoogleProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = async (force = false) => {
    const [l, c, g, gf] = await Promise.all([loadLinks(), loadCache(), loadGoogleMe(), loadGoogleFollows()]);
    setLinks(l);
    setCache(c);
    setGoogle(g);
    setGFollows(gf);
    if (!l.me && !l.follows.some((f) => f.openalex)) return;
    setBusy(true);
    setError(null);
    try {
      setCache(await refresh(l, papers, force));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void reload();
    let un: (() => void) | undefined;
    let alive = true;
    void api.onVaultChanged((paths) => paths.some((p) => p.startsWith("scholar/google-")) && void reload()).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = async (l: Links, force = true) => {
    await saveLinks(l);
    setLinks(l);
    setBusy(true);
    setError(null);
    try {
      setCache(await refresh(l, papers, force));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (!links) return <Loader2 className="spin" />;
  const freshTotal = Object.values(cache?.fresh ?? {}).reduce((a, b) => a + b, 0);
  const newCited = newCiting(cache).length;
  const seenCiting = () => {
    if (!cache?.me) return;
    const c = { ...cache, citingSeen: [...new Set([...(cache.citingSeen ?? []), ...cache.me.citing.map((w) => w.id)])] };
    setCache(c);
    void saveCache(c);
  };
  return (
    <div className="scholar">
      <div className="feeds-head">
        <h2>
          <GraduationCap size={18} /> {t("sch.title")}
        </h2>
        <span className="muted small">{cache?.at ? t("sch.updated", { time: `${fmt.monthDay(new Date(cache.at))} ${fmt.time(new Date(cache.at))}` }) : ""}</span>
        <span className="grow" />
        <button className="btn small ghost" disabled={busy} onClick={() => void reload(true)}>
          {busy ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />} {t("sch.refresh")}
        </button>
      </div>
      <nav className="seg">
        <button className={tab === "me" ? "on" : ""} onClick={() => setTab("me")}>
          {t("sch.tab.me")}
          {freshTotal > 0 && <em className="badge-new">+{freshTotal}</em>}
        </button>
        <button className={tab === "cited" ? "on" : ""} onClick={() => setTab("cited")}>
          {t("sch.tab.cited")}
          {newCited > 0 && <em className="badge-new">+{newCited}</em>}
        </button>
        <button className={tab === "follows" ? "on" : ""} onClick={() => setTab("follows")}>
          {t("sch.tab.follows")}
        </button>
        <button className={tab === "recs" ? "on" : ""} onClick={() => setTab("recs")}>
          {t("sch.tab.recs")}
        </button>
      </nav>
      {error && <div className="banner error pre">{error}</div>}
      {tab === "me" && (
        <Me
          links={links}
          cache={cache}
          google={google}
          papers={papers}
          onLink={(a) => void update({ ...links, me: { openalex: a.id, name: a.name, linkedAt: new Date().toISOString() } })}
          onUnlink={() => void update({ ...links, me: undefined }, false)}
          onSeen={() => {
            if (!cache) return;
            const c = { ...cache, fresh: {} };
            setCache(c);
            void saveCache(c);
          }}
          onAdded={onAdded}
          onOpenPaper={onOpenPaper}
          onCited={() => setTab("cited")}
        />
      )}
      {tab === "cited" && <Cited cache={cache} linked={!!links.me} papers={papers} onSeen={seenCiting} onAdded={onAdded} onOpenPaper={onOpenPaper} onLink={() => setTab("me")} />}
      {tab === "follows" && (
        <Follows
          links={links}
          cache={cache}
          google={gFollows}
          papers={papers}
          onLinks={(l) => void update(l)}
          onAdded={onAdded}
          onOpenPaper={onOpenPaper}
        />
      )}
      {tab === "recs" && <Recs cache={cache} linked={!!links.me} papers={papers} onAdded={onAdded} onOpenPaper={onOpenPaper} />}
    </div>
  );
}

// ---------------------------------------------------------------- pieces

function AuthorSearch({ onPick, pickLabel, initial = "" }: { onPick: (a: OaAuthor) => void; pickLabel: string; initial?: string }) {
  const { t } = useI18n();
  const [q, setQ] = useState(initial);
  const [hits, setHits] = useState<OaAuthor[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setHits(await searchAuthors(q));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sch-search">
      <div className="inline-row">
        <input value={q} placeholder={t("sch.searchPh")} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void go()} />
        <button className="btn small" disabled={busy || !q.trim()} onClick={() => void go()}>
          {busy ? <Loader2 size={13} className="spin" /> : <Search size={13} />} {t("sch.search")}
        </button>
      </div>
      {error && <div className="banner error pre">{error}</div>}
      {hits && hits.length === 0 && <p className="muted small">{t("sch.noHits")}</p>}
      {hits && hits.length > 0 && (
        <ul className="sch-hits">
          {hits.map((a) => (
            <li key={a.id}>
              <div className="grow">
                <b>{a.name}</b>
                <div className="muted small">
                  {[a.institution, t("sch.authorLine", { works: a.works, cites: a.cites, h: a.h }), a.orcid ? `ORCID ${a.orcid}` : ""].filter(Boolean).join(" · ")}
                </div>
              </div>
              <button className="btn small" onClick={() => onPick(a)}>
                {pickLabel}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Bars({ data }: { data: { year: number; n: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  if (!data.length) return null;
  return (
    <div className="sch-bars">
      {data.map((d) => (
        <div key={d.year} title={`${d.year}: ${d.n}`}>
          <i style={{ height: `${Math.max(2, (d.n / max) * 100)}%` }} />
          <span>{String(d.year).slice(2)}</span>
        </div>
      ))}
    </div>
  );
}

function WorkRow({ w, papers, onAdded, onOpenPaper, extra }: { w: OaWork; papers: PaperMeta[]; onAdded: (p: PaperMeta) => void; onOpenPaper: (id: string) => void; extra?: React.ReactNode }) {
  const { t } = useI18n();
  const have = inLibrary(w, papers);
  const [busy, setBusy] = useState(false);
  return (
    <li className="sch-work">
      <div className="grow">
        <b>{w.title}</b>
        <div className="muted small">{[w.authors.slice(0, 4).join(", ") + (w.authors.length > 4 ? " …" : ""), w.venue, w.date || w.year].filter(Boolean).join(" · ")}</div>
        {extra}
      </div>
      <button className="icon-btn" title={t("sch.open")} onClick={() => void api.openUrl(w.url)}>
        <ExternalLink size={14} />
      </button>
      {have ? (
        <button className="btn small ghost" onClick={() => onOpenPaper(have.id)}>
          <BookOpen size={13} /> {t("sch.inLibrary")}
        </button>
      ) : (
        <button
          className="btn small"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              onAdded(await addToLibrary(toRemote(w)));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 size={13} className="spin" /> : <Plus size={13} />} {t("sch.add")}
        </button>
      )}
    </li>
  );
}

/** Which of your works a citing paper cites, its date, and new / self-citation marks. */
function CitesMine({ w, works, isNew }: { w: CitingWork; works: OaWork[]; isNew: boolean }) {
  const { t } = useI18n();
  const mine = (w.mine ?? []).map((id) => works.find((x) => x.id === id)).filter((x): x is OaWork => !!x);
  return (
    <div className="sch-citing-meta">
      {isNew && <em className="badge-new">{t("sch.new")}</em>}
      {w.self && <span className="tag">{t("sch.self")}</span>}
      {mine.length > 0 && <span className="muted small">{t("sch.citesMine")}</span>}
      {mine.slice(0, 3).map((x) => (
        <span key={x.id} className="sch-mine-chip" title={x.title}>
          {x.title.length > 42 ? `${x.title.slice(0, 40)}…` : x.title}
        </span>
      ))}
      {mine.length > 3 && <span className="muted small">+{mine.length - 3}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- papers citing yours

function Cited({
  cache,
  linked,
  papers,
  onSeen,
  onAdded,
  onOpenPaper,
  onLink,
}: {
  cache: Cache | null;
  linked: boolean;
  papers: PaperMeta[];
  onSeen: () => void;
  onAdded: (p: PaperMeta) => void;
  onOpenPaper: (id: string) => void;
  onLink: () => void;
}) {
  const { t, fmt } = useI18n();
  const me = cache?.me;
  const [noSelf, setNoSelf] = useState(false);
  const [which, setWhich] = useState("");
  const [all, setAll] = useState(false);
  const seen = useMemo(() => (cache?.citingSeen ? new Set(cache.citingSeen) : null), [cache]);
  const citing = me?.citing ?? [];
  const cited = useMemo(() => {
    const n = new Map<string, number>();
    for (const w of citing) for (const id of w.mine ?? []) n.set(id, (n.get(id) ?? 0) + 1);
    return [...n.entries()].map(([id, k]) => ({ w: me?.works.find((x) => x.id === id), k })).filter((x): x is { w: OaWork; k: number } => !!x.w).sort((a, b) => b.k - a.k);
  }, [citing, me]);
  const list = citing.filter((w) => (!noSelf || !w.self) && (!which || (w.mine ?? []).includes(which)));
  const nNew = seen ? citing.filter((w) => !seen.has(w.id)).length : 0;

  if (!linked)
    return (
      <section className="card">
        <p className="muted">{t("sch.citedLink")}</p>
        <button className="btn small" onClick={onLink}>
          {t("sch.tab.me")}
        </button>
      </section>
    );
  if (!me) return <Loader2 className="spin" />;

  // Per month, the last 12 months.
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { key, label: String(d.getMonth() + 1), n: citing.filter((w) => w.date.startsWith(key) && (!noSelf || !w.self)).length };
  });
  const maxM = Math.max(1, ...months.map((m) => m.n));
  const within = (days: number) => citing.filter((w) => w.date && (now.getTime() - new Date(w.date + "T12:00").getTime()) / 86400e3 <= days && (!noSelf || !w.self)).length;
  const others = citing.filter((w) => !w.self).length;

  return (
    <>
      <section className="card">
        <div className="subsection-head">
          <h3>{t("sch.citedTitle")}</h3>
          <span className="muted small">{t("sch.citedHint")}</span>
          <span className="grow" />
          {nNew > 0 && (
            <button className="btn small ghost" onClick={onSeen}>
              <Check size={13} /> {t("sch.seenN", { n: nNew })}
            </button>
          )}
        </div>
        <div className="sch-stats">
          <Stat label={t("sch.in30")} value={within(30)} />
          <Stat label={t("sch.in90")} value={within(90)} />
          <Stat label={t("sch.in365")} value={within(366)} />
          <Stat label={t("sch.othersShare")} value={citing.length ? `${Math.round((others / citing.length) * 100)}%` : "—"} />
        </div>
        <div className="sch-bars sch-months">
          {months.map((m) => (
            <div key={m.key} title={`${m.key}: ${m.n}`}>
              <i style={{ height: `${Math.max(2, (m.n / maxM) * 100)}%` }} />
              <span>{m.label}</span>
            </div>
          ))}
        </div>
        <div className="inline-row sch-cited-filters">
          <select value={which} onChange={(e) => setWhich(e.target.value)}>
            <option value="">{t("sch.anyWork")}</option>
            {cited.map(({ w, k }) => (
              <option key={w.id} value={w.id}>
                {(w.title.length > 60 ? `${w.title.slice(0, 58)}…` : w.title) + ` (${k})`}
              </option>
            ))}
          </select>
          <label className="check small">
            <input type="checkbox" checked={noSelf} onChange={(e) => setNoSelf(e.target.checked)} /> {t("sch.noSelf")}
          </label>
          <span className="grow" />
          <span className="muted small">{t("sch.citedN", { n: list.length })}</span>
        </div>
      </section>
      <section className="card">
        {list.length === 0 ? (
          <p className="muted">{t("sch.citedNone")}</p>
        ) : (
          <ul className="sch-list">
            {(all ? list : list.slice(0, 30)).map((w) => (
              <WorkRow
                key={w.id}
                w={{ ...w, date: w.date ? fmt.date(new Date(w.date + "T12:00")) : w.date }}
                papers={papers}
                onAdded={onAdded}
                onOpenPaper={onOpenPaper}
                extra={<CitesMine w={w} works={me.works} isNew={!!seen && !seen.has(w.id)} />}
              />
            ))}
          </ul>
        )}
        {list.length > 30 && !all && (
          <button className="link small" onClick={() => setAll(true)}>
            {t("sch.showAll", { n: list.length })}
          </button>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- my publications

function Me({
  links,
  cache,
  google,
  papers,
  onLink,
  onUnlink,
  onSeen,
  onAdded,
  onOpenPaper,
  onCited,
}: {
  links: Links;
  cache: Cache | null;
  google: GoogleProfile | null;
  papers: PaperMeta[];
  onLink: (a: OaAuthor) => void;
  onUnlink: () => void;
  onSeen: () => void;
  onAdded: (p: PaperMeta) => void;
  onOpenPaper: (id: string) => void;
  onCited: () => void;
}) {
  const { t, fmt } = useI18n();
  const me = cache?.me;
  const fresh = cache?.fresh ?? {};
  const freshTotal = Object.values(fresh).reduce((a, b) => a + b, 0);
  const [showAll, setShowAll] = useState(false);
  const works = useMemo(() => [...(me?.works ?? [])].sort((a, b) => (fresh[b.id] ?? 0) - (fresh[a.id] ?? 0) || b.cites - a.cites), [me, fresh]);
  return (
    <>
      {google && (
        <section className="card">
          <div className="subsection-head">
            <h3>Google Scholar</h3>
            <span className="muted small">{t("sch.googleFrom", { date: fmt.date(new Date(google.importedAt)) })}</span>
            <span className="grow" />
            <button className="btn small ghost" onClick={() => void api.openUrl(google.url)}>
              <ExternalLink size={13} /> {t("sch.openScholar")}
            </button>
          </div>
          <div className="sch-stats">
            <Stat label={t("sch.cites")} value={google.stats?.citations?.all} sub={google.stats?.citations?.recent} subLabel={google.recentLabel} />
            <Stat label={t("sch.h")} value={google.stats?.h?.all} sub={google.stats?.h?.recent} subLabel={google.recentLabel} />
            <Stat label={t("sch.i10")} value={google.stats?.i10?.all} sub={google.stats?.i10?.recent} subLabel={google.recentLabel} />
            <Stat label={t("sch.works")} value={google.papers?.length} />
          </div>
          <Bars data={(google.perYear ?? []).map((d) => ({ year: d.year, n: d.count }))} />
          <p className="muted small">{t("sch.googleHint")}</p>
        </section>
      )}
      {!links.me ? (
        <section className="card">
          <h3>{t("sch.linkTitle")}</h3>
          <p className="muted small">{t("sch.linkHint")}</p>
          <AuthorSearch onPick={onLink} pickLabel={t("sch.thisIsMe")} initial={google?.name ?? ""} />
          {!google && <p className="muted small">{t("sch.extHint")}</p>}
        </section>
      ) : !me ? (
        <section className="card">
          <Loader2 className="spin" />
        </section>
      ) : (
        <>
          <section className="card">
            <div className="subsection-head">
              <h3>{me.author.name}</h3>
              <span className="muted small">{me.author.institution}</span>
              <span className="grow" />
              <span className="muted small">OpenAlex</span>
              <button className="btn small ghost" onClick={onUnlink}>
                {t("sch.unlink")}
              </button>
            </div>
            <div className="sch-stats">
              <Stat label={t("sch.cites")} value={me.author.cites} />
              <Stat label={t("sch.h")} value={me.author.h} />
              <Stat label={t("sch.i10")} value={me.author.i10} />
              <Stat label={t("sch.works")} value={me.author.works} />
            </div>
            <Bars data={me.byYear.slice(-10).map((d) => ({ year: d.year, n: d.cites }))} />
            {freshTotal > 0 && (
              <div className="banner ok sch-fresh">
                {t("sch.fresh", { n: freshTotal })}
                <button className="btn small ghost" onClick={onSeen}>
                  <Check size={13} /> {t("sch.seen")}
                </button>
              </div>
            )}
          </section>
          {me.citing.length > 0 && (
            <section className="card">
              <div className="subsection-head">
                <h3>{t("sch.citing")}</h3>
                <span className="grow" />
                <button className="link small" onClick={onCited}>
                  {t("sch.citingAll", { n: me.citing.length })} →
                </button>
              </div>
              <ul className="sch-list">
                {me.citing.slice(0, 5).map((w) => (
                  <WorkRow key={w.id} w={w} papers={papers} onAdded={onAdded} onOpenPaper={onOpenPaper} extra={<CitesMine w={w} works={me.works} isNew={!!cache?.citingSeen && !cache.citingSeen.includes(w.id)} />} />
                ))}
              </ul>
            </section>
          )}
          <section className="card">
            <h3>
              {t("sch.myWorks")} <span className="muted small">({works.length})</span>
            </h3>
            <ul className="sch-list">
              {(showAll ? works : works.slice(0, 15)).map((w) => (
                <WorkRow
                  key={w.id}
                  w={w}
                  papers={papers}
                  onAdded={onAdded}
                  onOpenPaper={onOpenPaper}
                  extra={
                    <span className="sch-cites">
                      {t("sch.citedBy", { n: w.cites })}
                      {fresh[w.id] ? <em className="badge-new">+{fresh[w.id]}</em> : null}
                    </span>
                  }
                />
              ))}
            </ul>
            {works.length > 15 && !showAll && (
              <button className="link small" onClick={() => setShowAll(true)}>
                {t("sch.showAll", { n: works.length })}
              </button>
            )}
          </section>
        </>
      )}
    </>
  );
}

function Stat({ label, value, sub, subLabel }: { label: string; value?: number | string; sub?: number; subLabel?: string }) {
  return (
    <div className="sch-stat">
      <b>{value ?? "—"}</b>
      <span>{label}</span>
      {sub !== undefined && (
        <em className="muted small">
          {subLabel}: {sub}
        </em>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- followed authors

function Follows({
  links,
  cache,
  google,
  papers,
  onLinks,
  onAdded,
  onOpenPaper,
}: {
  links: Links;
  cache: Cache | null;
  google: GoogleProfile[];
  papers: PaperMeta[];
  onLinks: (l: Links) => void;
  onAdded: (p: PaperMeta) => void;
  onOpenPaper: (id: string) => void;
}) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [matching, setMatching] = useState<string | null>(null);
  const follow = (a: OaAuthor, scholarUser?: string) => {
    if (links.follows.some((f) => f.openalex === a.id)) return;
    const follows = [...links.follows.filter((f) => !(scholarUser && f.scholarUser === scholarUser && !f.openalex)), { openalex: a.id, scholarUser, name: a.name, institution: a.institution, addedAt: new Date().toISOString() }];
    onLinks({ ...links, follows });
    setAdding(false);
    setMatching(null);
  };
  // Authors followed from Scholar in Chrome that aren't matched to OpenAlex yet.
  const pending = google.filter((g) => !links.follows.some((f) => f.scholarUser === g.user && f.openalex));
  return (
    <>
      <section className="card">
        <div className="subsection-head">
          <h3>{t("sch.following")}</h3>
          <span className="grow" />
          <button className="btn small" onClick={() => setAdding((v) => !v)}>
            <UserPlus size={13} /> {t("sch.follow")}
          </button>
        </div>
        {adding && <AuthorSearch onPick={(a) => follow(a)} pickLabel={t("sch.follow")} />}
        {pending.length > 0 && (
          <div className="sch-pending">
            <p className="muted small">{t("sch.pendingHint")}</p>
            {pending.map((g) => (
              <div key={g.user} className="sch-pending-row">
                <span className="grow">
                  <b>{g.name}</b> <span className="muted small">{g.affiliation}</span>
                </span>
                <button className="btn small ghost" onClick={() => setMatching(matching === g.user ? null : g.user)}>
                  {t("sch.match")}
                </button>
                {matching === g.user && <AuthorSearch onPick={(a) => follow(a, g.user)} pickLabel={t("sch.follow")} initial={g.name} />}
              </div>
            ))}
          </div>
        )}
        {links.follows.length === 0 && pending.length === 0 && <p className="muted small">{t("sch.noFollows")}</p>}
        <ul className="sch-follows">
          {links.follows
            .filter((f) => f.openalex)
            .map((f) => (
              <li key={f.openalex}>
                <b>{f.name}</b>
                <span className="muted small">{f.institution}</span>
                <button className="icon-btn tiny" title={t("sch.unfollow")} onClick={() => onLinks({ ...links, follows: links.follows.filter((x) => x.openalex !== f.openalex) })}>
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
        </ul>
      </section>
      {(cache?.follows?.works.length ?? 0) > 0 && (
        <section className="card">
          <h3>{t("sch.followNew")}</h3>
          <ul className="sch-list">
            {cache!.follows!.works.slice(0, 40).map((w) => (
              <WorkRow key={w.id} w={w} papers={papers} onAdded={onAdded} onOpenPaper={onOpenPaper} extra={w.by ? <span className="sch-by">{t("sch.by", { name: w.by })}</span> : null} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------- recommendations

function Recs({ cache, linked, papers, onAdded, onOpenPaper }: { cache: Cache | null; linked: boolean; papers: PaperMeta[]; onAdded: (p: PaperMeta) => void; onOpenPaper: (id: string) => void }) {
  const { t } = useI18n();
  const items = (cache?.recs?.items ?? []).filter((w) => !inLibrary(w, papers));
  return (
    <section className="card">
      <h3>{t("sch.recs")}</h3>
      <p className="muted small">{linked ? t("sch.recsHint") : t("sch.recsNeedMe")}</p>
      <ul className="sch-list">
        {items.slice(0, 30).map((w) => (
          <WorkRow key={w.id} w={w} papers={papers} onAdded={onAdded} onOpenPaper={onOpenPaper} extra={w.because ? <span className="sch-by">{t("sch.because", { title: w.because })}</span> : null} />
        ))}
      </ul>
      {linked && items.length === 0 && <p className="muted small">{t("sch.recsEmpty")}</p>}
    </section>
  );
}
