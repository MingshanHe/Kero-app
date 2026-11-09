import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, CalendarRange, FlaskConical, Lightbulb, NotebookPen, Save, Sparkles, Timer, KanbanSquare } from "lucide-react";
import { api, errorText } from "../lib/api";
import { minutesByDay, sessionsBetween } from "../lib/focus";
import { IDEAS_DIR, pagesDir, REVIEWS_DIR, toIdea, toPage } from "../lib/notebook";
import { cardsDir, toCard } from "../lib/records";
import type { FocusSession, Idea, NotePage, PaperMeta, Project } from "../lib/types";
import { useI18n, type TKey } from "../i18n";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { dataPath } from "../lib/attachments";
import { openKeroHref } from "../lib/notebook";
import { AiDraftModal } from "../components/AiDraftModal";
import { eventsBetween, fmtMinutes, monthsBetween, totals, totalsCsv, totalsText, useTimeData } from "../lib/timeStats";
import { bucketDays, StackColumns, TimeBars } from "../components/TimeStats";
import { getISOWeek, startOfISOWeek } from "date-fns";
import type { CalEvent } from "../lib/types";

type Scope = "month" | "year";

interface Ev {
  date: string;
  kind: "paper" | "read" | "page" | "exp" | "idea" | "card" | "journal";
  title: string;
  sub?: string;
}

interface Data {
  days: string[];
  focus: FocusSession[];
  papersAdded: PaperMeta[];
  papersRead: PaperMeta[];
  pages: (NotePage & { project: string })[];
  exps: (NotePage & { project: string })[];
  ideas: Idea[];
  cardsDone: { title: string; project: string; date: string }[];
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymdOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function reviewKey(scope: Scope, anchor: Date): string {
  return scope === "year" ? String(anchor.getFullYear()) : `${anchor.getFullYear()}-${pad(anchor.getMonth() + 1)}`;
}

function rangeOf(scope: Scope, anchor: Date): { from: string; to: string } {
  if (scope === "year") return { from: `${anchor.getFullYear()}-01-01`, to: `${anchor.getFullYear()}-12-31` };
  const y = anchor.getFullYear();
  const m = anchor.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  return { from: `${y}-${pad(m + 1)}-01`, to: `${y}-${pad(m + 1)}-${pad(last)}` };
}

const inRange = (iso: string, from: string, to: string) => {
  if (!iso) return false;
  const d = iso.length > 10 ? ymdOf(new Date(iso)) : iso;
  return d >= from && d <= to;
};

async function collect(from: string, to: string): Promise<Data> {
  const months: string[] = [];
  const d = new Date(`${from}T00:00:00`);
  while (ymdOf(d) <= to && months.length < 13) {
    months.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
    d.setMonth(d.getMonth() + 1);
  }
  const [dayLists, focus, papers, projects, ideaRecs] = await Promise.all([
    Promise.all(months.map((m) => api.journalMonth(m).catch(() => [] as string[]))),
    sessionsBetween(from, to),
    api.libraryList().catch(() => [] as PaperMeta[]),
    api.projectsList().catch(() => [] as Project[]),
    api.recordsList(IDEAS_DIR).catch(() => []),
  ]);
  const pages: Data["pages"] = [];
  const cardsDone: Data["cardsDone"] = [];
  await Promise.all(
    projects.map(async (p) => {
      const [pg, cards] = await Promise.all([api.recordsList(pagesDir(p.id)).catch(() => []), api.recordsList(cardsDir(p.id)).catch(() => [])]);
      for (const r of pg) pages.push({ ...toPage(r), project: p.name });
      const doneCol = p.columns.find((c) => c.id === "done") ?? p.columns[p.columns.length - 1];
      for (const r of cards) {
        const c = toCard(r);
        if (doneCol && c.column === doneCol.id && inRange(c.updatedAt, from, to)) cardsDone.push({ title: c.title, project: p.name, date: ymdOf(new Date(c.updatedAt)) });
      }
    }),
  );
  return {
    days: dayLists.flat().filter((x) => x >= from && x <= to),
    focus,
    papersAdded: papers.filter((p) => inRange(p.addedAt, from, to)),
    papersRead: papers.filter((p) => p.status === "read" && inRange(p.updatedAt, from, to)),
    pages: pages.filter((p) => p.type !== "experiment" && p.type !== "folder" && (inRange(p.createdAt, from, to) || inRange(p.updatedAt, from, to))),
    exps: pages.filter((p) => p.type === "experiment" && p.exp && (inRange(p.exp.date, from, to) || inRange(p.updatedAt, from, to))),
    ideas: ideaRecs.map(toIdea).filter((i) => inRange(i.createdAt, from, to)),
    cardsDone,
  };
}

export function ReviewPane({ anchor, aiReady, dataDir }: { anchor: Date; aiReady: boolean; dataDir: string }) {
  const { t, fmt } = useI18n();
  const [scope, setScope] = useState<Scope>("month");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<string>("");
  const [savedReview, setSavedReview] = useState<string>("");
  const [drafting, setDrafting] = useState(false);
  const [ver, setVer] = useState(0);
  const key = reviewKey(scope, anchor);
  const { from, to } = rangeOf(scope, anchor);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    collect(from, to)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(errorText(e)));
    api
      .recordsList(REVIEWS_DIR)
      .then((rs) => {
        if (!alive) return;
        const r = rs.find((x) => x.id === key);
        setReview(r?.body ?? "");
        setSavedReview(r?.body ?? "");
        setVer((v) => v + 1);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [from, to, key]);

  const save = useCallback(
    async (body: string) => {
      try {
        await api.recordSave(REVIEWS_DIR, { id: key, meta: { title: key, scope, updatedAt: new Date().toISOString() }, body });
        setSavedReview(body);
      } catch (e) {
        setError(errorText(e));
      }
    },
    [key, scope],
  );

  const events = useMemo<Ev[]>(() => {
    if (!data) return [];
    const ev: Ev[] = [];
    for (const p of data.papersAdded) ev.push({ date: ymdOf(new Date(p.addedAt)), kind: "paper", title: p.title });
    for (const p of data.papersRead) ev.push({ date: ymdOf(new Date(p.updatedAt)), kind: "read", title: p.title });
    for (const p of data.pages) if (inRange(p.createdAt, from, to)) ev.push({ date: ymdOf(new Date(p.createdAt)), kind: "page", title: p.title || t("nb.untitled"), sub: p.project });
    for (const p of data.exps) ev.push({ date: p.exp!.date || ymdOf(new Date(p.updatedAt)), kind: "exp", title: p.title || t("nb.untitled"), sub: `${p.project} · ${t(`exp.status.${p.exp!.status}` as TKey)}` });
    for (const i of data.ideas) ev.push({ date: ymdOf(new Date(i.createdAt)), kind: "idea", title: i.title || i.body.slice(0, 60) });
    for (const c of data.cardsDone) ev.push({ date: c.date, kind: "card", title: c.title, sub: c.project });
    return ev.sort((a, b) => b.date.localeCompare(a.date));
  }, [data, from, to, t]);

  const heat = useMemo(() => {
    const m = new Map<string, number>();
    if (!data) return m;
    const add = (d: string, n: number) => m.set(d, (m.get(d) ?? 0) + n);
    for (const d of data.days) add(d, 1);
    for (const [d, min] of minutesByDay(data.focus)) add(d, min / 25);
    for (const e of events) add(e.date, 1);
    return m;
  }, [data, events]);

  const focusMin = data ? data.focus.reduce((s, x) => s + x.minutes, 0) : 0;
  const focusByProject = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of data?.focus ?? []) {
      const k = s.label || t("review.unlabeled");
      m.set(k, (m.get(k) ?? 0) + s.minutes);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [data, t]);

  const stats: { icon: typeof BookOpen; label: TKey; value: string | number }[] = data
    ? [
        { icon: NotebookPen, label: "review.stat.days", value: data.days.length },
        { icon: Timer, label: "review.stat.focus", value: `${Math.floor(focusMin / 60)}h ${focusMin % 60}m` },
        { icon: BookOpen, label: "review.stat.papersAdded", value: data.papersAdded.length },
        { icon: BookOpen, label: "review.stat.papersRead", value: data.papersRead.length },
        { icon: FlaskConical, label: "review.stat.exps", value: data.exps.length },
        { icon: NotebookPen, label: "review.stat.pages", value: data.pages.length },
        { icon: Lightbulb, label: "review.stat.ideas", value: data.ideas.length },
        { icon: KanbanSquare, label: "review.stat.cards", value: data.cardsDone.length },
      ]
    : [];

  const buildPrompt = async () => {
    const docs = await api.journalRange(from, to).catch(() => []);
    const journal = docs
      .map((d) => `## ${d.date}\n${d.content.slice(0, 1200)}`)
      .join("\n\n")
      .slice(0, 24000);
    const list = (title: string, items: string[]) => (items.length ? `### ${title}\n${items.map((x) => `- ${x}`).join("\n")}\n` : "");
    const context = [
      `# ${t("review.title")} ${key} (${from} – ${to})`,
      stats.map((s) => `- ${t(s.label)}: ${s.value}`).join("\n"),
      list(t("review.stat.papersAdded"), data?.papersAdded.map((p) => p.title) ?? []),
      list(t("review.stat.papersRead"), data?.papersRead.map((p) => p.title) ?? []),
      list(t("review.stat.exps"), data?.exps.map((p) => `${p.title} [${p.exp!.status}] ${p.exp!.result || p.exp!.conclusion}`.slice(0, 300)) ?? []),
      list(t("review.stat.pages"), data?.pages.map((p) => `${p.project} / ${p.title}`) ?? []),
      list(t("review.stat.ideas"), data?.ideas.map((i) => i.title || i.body.slice(0, 80)) ?? []),
      list(t("review.stat.cards"), data?.cardsDone.map((c) => `${c.project} / ${c.title}`) ?? []),
      list(t("review.focusBy"), focusByProject.map(([k, v]) => `${k}: ${v} min`)),
      tt && tt.done ? `### ${t("time.distribution")}\n${totalsText(tt, time.settings, t("time.uncategorised"))} (${fmtMinutes(tt.done)})` : "",
      `## Journal\n${journal}`,
    ].join("\n\n");
    return { prompt: t(scope === "year" ? "review.ai.yearPrompt" : "review.ai.monthPrompt"), context };
  };

  // Calendar time by category (completed events), for the month or the year.
  const fromD = new Date(`${from}T00:00:00`);
  const toD = new Date(`${to}T00:00:00`);
  toD.setDate(toD.getDate() + 1);
  const time = useTimeData(t, monthsBetween(fromD, toD));
  const [calEvents, setCalEvents] = useState<CalEvent[] | null>(null);
  useEffect(() => {
    let alive = true;
    setCalEvents(null);
    void eventsBetween(new Date(`${from}T00:00:00`), new Date(new Date(`${to}T00:00:00`).getTime() + 86400e3)).then((ev) => alive && setCalEvents(ev));
    return () => {
      alive = false;
    };
  }, [from, to]);
  const tt = useMemo(() => (calEvents ? totals(calEvents, time.settings, time.marks, fromD, toD) : null), [calEvents, time.settings, time.marks, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const timeCols = useMemo(() => {
    if (!tt) return [];
    if (scope === "year") {
      const b = bucketDays(tt, (d) => d.slice(0, 7));
      return Array.from({ length: 12 }, (_, i) => {
        const m = new Date(anchor.getFullYear(), i, 1);
        const key = `${anchor.getFullYear()}-${pad(i + 1)}`;
        return { key, label: String(i + 1), title: fmt.month(m), byCat: b.get(key) };
      });
    }
    const b = bucketDays(tt, (d) => ymdOf(startOfISOWeek(new Date(`${d}T00:00:00`))));
    const cols: { key: string; label: string; title: string; byCat: Map<string, number> | undefined }[] = [];
    for (let w = startOfISOWeek(fromD); w < toD; w = new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7)) {
      const key = ymdOf(w);
      cols.push({ key, label: `W${getISOWeek(w)}`, title: `${t("time.weekOf")} ${fmt.monthDay(w)}`, byCat: b.get(key) });
    }
    return cols;
  }, [tt, scope, anchor, from, to, fmt, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const topEvents = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of tt?.items ?? []) if (it.minutes > 0) m.set(it.ev.title, (m.get(it.ev.title) ?? 0) + it.minutes);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [tt]);
  const exportCsv = async () => {
    if (!tt) return;
    const path = await api.saveFileDialog(t("time.exportCsv"), `kero-time-${key}.csv`);
    if (path) await api.saveTextFile(path, totalsCsv(tt, time.settings, t("time.uncategorised")));
  };

  const months = scope === "year" ? Array.from({ length: 12 }, (_, i) => i) : [anchor.getMonth()];
  const maxHeat = Math.max(1, ...heat.values());
  const label = scope === "year" ? String(anchor.getFullYear()) : fmt.month(anchor);

  return (
    <div className="review">
      <header className="review-head">
        <h2>
          <CalendarRange size={18} /> {t("review.title")} · {label}
        </h2>
        <span className="spacer" />
        <div className="segmented">
          <button className={scope === "month" ? "on" : ""} onClick={() => setScope("month")}>
            {t("review.month")}
          </button>
          <button className={scope === "year" ? "on" : ""} onClick={() => setScope("year")}>
            {t("review.year")}
          </button>
        </div>
      </header>
      {error && <div className="banner error">{error}</div>}
      {!data ? (
        <p className="muted pad">{t("common.loading")}</p>
      ) : (
        <>
          <div className="review-stats">
            {stats.map((s) => (
              <div key={s.label} className="stat">
                <s.icon size={15} />
                <b>{s.value}</b>
                <span className="muted small">{t(s.label)}</span>
              </div>
            ))}
          </div>

          <section className="card">
            <h3>{t("review.heatmap")}</h3>
            <div className={`heat ${scope}`}>
              {months.map((m) => {
                const y = anchor.getFullYear();
                const first = new Date(y, m, 1);
                const n = new Date(y, m + 1, 0).getDate();
                const offset = (first.getDay() + 6) % 7;
                return (
                  <div key={m} className="heat-month">
                    {scope === "year" && <div className="heat-label small muted">{fmt.month(first).replace(String(y), "").trim()}</div>}
                    <div className="heat-grid">
                      {Array.from({ length: offset }, (_, i) => (
                        <i key={`o${i}`} className="empty" />
                      ))}
                      {Array.from({ length: n }, (_, i) => {
                        const day = `${y}-${pad(m + 1)}-${pad(i + 1)}`;
                        const v = heat.get(day) ?? 0;
                        const lvl = v === 0 ? 0 : Math.min(4, Math.ceil((v / maxHeat) * 4));
                        return <i key={day} className={`l${lvl}`} title={`${day} · ${Math.round(v * 10) / 10}`} />;
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="review-cols">
            <section className="card review-timeline">
              <h3>{t("review.timeline")}</h3>
              {events.length === 0 && <p className="muted small">{t("review.noEvents")}</p>}
              <ul>
                {events.slice(0, 200).map((e, i) => (
                  <li key={i} className={`ev ${e.kind}`}>
                    <span className="ev-date mono small">{e.date.slice(5)}</span>
                    <span className="ev-kind small">{t(`review.ev.${e.kind}` as TKey)}</span>
                    <span className="ev-title">
                      {e.title}
                      {e.sub && <span className="muted small"> · {e.sub}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="card">
              <h3>{t("review.focusBy")}</h3>
              {focusByProject.length === 0 && <p className="muted small">{t("review.noFocus")}</p>}
              {focusByProject.map(([k, v]) => (
                <div key={k} className="bar-row small">
                  <span className="ellipsis">{k}</span>
                  <div className="bar">
                    <div style={{ width: `${Math.round((v / focusByProject[0][1]) * 100)}%` }} />
                  </div>
                  <span className="mono">{v}m</span>
                </div>
              ))}
            </section>
          </div>

          {tt && (tt.done > 0 || tt.plannedCount > 0) && (
            <section className="card review-time">
              <div className="subsection-head">
                <h3>{t("time.distribution")}</h3>
                <span className="muted small">
                  {t("time.totalDone", { total: fmtMinutes(tt.done), n: tt.doneCount })}
                  {tt.pendingCount > 0 && ` · ${t("time.pendingN", { n: tt.pendingCount })}`}
                </span>
                <span className="spacer" />
                <button className="btn tiny ghost" onClick={() => void exportCsv()} disabled={!tt.done}>
                  CSV
                </button>
              </div>
              <div className="review-time-grid">
                <div>
                  <TimeBars tt={tt} settings={time.settings} />
                </div>
                <div>
                  <StackColumns cols={timeCols} settings={time.settings} />
                </div>
              </div>
              {topEvents.length > 0 && (
                <div className="review-time-top">
                  <span className="muted small">{t("time.topEvents")}</span>
                  {topEvents.map(([title, min]) => (
                    <span key={title} className="chip">
                      {title} <em>{fmtMinutes(min)}</em>
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="card review-summary">
            <div className="subsection-head">
              <h3>{t("review.summary")}</h3>
              <span className="spacer" />
              <button className="btn small" onClick={() => setDrafting(true)} disabled={!aiReady} title={aiReady ? "" : t("ai.needKey")}>
                <Sparkles size={13} /> {review.trim() ? t("review.regen") : t("review.generate")}
              </button>
              <button className="btn small primary" onClick={() => void save(review)} disabled={review === savedReview}>
                <Save size={13} /> {review === savedReview && review ? t("review.saved") : t("common.save")}
              </button>
            </div>
            <p className="muted small">{t("review.summaryHint", { file: `reviews/${key}.md` })}</p>
            <MarkdownEditor
              docKey={`${key}:${ver}`}
              value={review}
              onChange={setReview}
              placeholder={t("review.placeholder")}
              zoomKey="review"
              assetBase={dataDir ? dataPath(dataDir, "reviews") : undefined}
              attachDir="reviews/assets"
              onLink={openKeroHref}
            />
          </section>
        </>
      )}
      {drafting && (
        <AiDraftModal
          title={t("review.generate")}
          build={buildPrompt}
          onClose={() => setDrafting(false)}
          actions={[
            {
              label: t("review.useDraft"),
              primary: true,
              onClick: (text) => {
                setReview(text);
                setVer((v) => v + 1);
                void save(text);
                setDrafting(false);
              },
            },
          ]}
        />
      )}
    </div>
  );
}
