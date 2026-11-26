// Paper radar › Today: the day's report and papers per direction, sorted by score, in three groups
// (must-read, worth a look, other). Keyboard: j / k move, a add, l later, x 👎, u 👍, o open, space expand.
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Copy, ExternalLink, FileDown, Languages, MessageSquare, NotebookPen, Plus, RefreshCw, ThumbsDown, ThumbsUp, User } from "lucide-react";
import { api, errorText } from "../../../lib/api";
import { toBibtex } from "../../../lib/bibtex";
import { localDate } from "../../../lib/pet/engine";
import { newId } from "../../../lib/records";
import { toPaperMeta } from "../../../lib/research";
import type { DayFile, Direction, Mark, RadarPaper, Report } from "../../../lib/radar/model";
import { best, MUST, needSummary, radarAiReady, WORTH } from "../../../lib/radar/run";
import { digestHtml, digestMarkdown } from "../../../lib/radar/digest";
import { TAGS } from "../../../lib/radar/ai";
import { ChatBox } from "../../../components/ChatBox";
import { LANGS, useI18n, type TKey } from "../../../i18n";
import type { RadarCtx } from "./RadarPane";

const WHY: { id: string; label: TKey }[] = [
  { id: "off", label: "radar.why.off" },
  { id: "basic", label: "radar.why.basic" },
  { id: "known", label: "radar.why.known" },
];

/** Where a paper came from, short. */
export function srcLabel(s: string): string {
  const [k, ...rest] = s.split(":");
  const v = rest.join(":");
  if (k === "arxiv") return `arXiv ${v}`;
  if (k === "cross") return `arXiv ${v} ↗`;
  if (k === "venue" || k === "rss") return v;
  if (k === "topic") return "OpenAlex";
  if (k === "s2rec") return "S2 推荐";
  if (k === "scholar") return "Scholar 快讯";
  if (k === "author") return v ? `👤 ${v}` : "👤";
  if (k === "cites") return `↩ ${v}`;
  return s;
}

export function TodayTab({ ctx, day, date, days, onDate, busy }: { ctx: RadarCtx; day: DayFile | null; date: string; days: string[]; onDate: (d: string) => void; busy: boolean }) {
  const { t, fmt } = useI18n();
  const dirs = ctx.profile.directions.filter((d) => !d.off && d.name.trim());
  const [dir, setDir] = useState<string>("");
  const [tags, setTags] = useState<string[]>([]);
  const [unread, setUnread] = useState(false);
  const [showOther, setShowOther] = useState(false);
  const [weekly, setWeekly] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const today = localDate(new Date());

  useEffect(() => {
    if (dir && !dirs.some((d) => d.id === dir)) setDir("");
  }, [dir, dirs]);

  const papers = day?.papers ?? [];
  const hasAi = papers.some((p) => Object.values(p.d).some((s) => s.ai !== undefined));
  const scoreOf = (p: RadarPaper) => (dir ? (p.d[dir]?.f ?? 0) : best(p));
  const bestDir = (p: RadarPaper) => dirs.slice().sort((a, b) => (p.d[b.id]?.f ?? 0) - (p.d[a.id]?.f ?? 0))[0];

  const visible = useMemo(() => {
    let list = papers.filter((p) => (dir ? !!p.d[dir] && (p.d[dir].l > 0 || (p.d[dir].ai ?? 0) > 0) : true));
    if (tags.length) list = list.filter((p) => tags.every((x) => p.tags?.includes(x)));
    if (unread) list = list.filter((p) => !ctx.marks[p.key]);
    return [...list].sort((a, b) => scoreOf(b) - scoreOf(a));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [papers, dir, tags, unread, ctx.marks]);

  // Groups: by score with AI; without AI by rank (the first-pass scores aren't on the same scale).
  const groups = useMemo(() => {
    if (hasAi) {
      return {
        must: visible.filter((p) => scoreOf(p) >= MUST),
        worth: visible.filter((p) => scoreOf(p) >= WORTH && scoreOf(p) < MUST),
        other: visible.filter((p) => scoreOf(p) < WORTH),
      };
    }
    return { must: visible.slice(0, 5), worth: visible.slice(5, 20), other: visible.slice(20) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, hasAi]);
  const flat = useMemo(() => [...groups.must, ...groups.worth, ...(showOther ? groups.other : [])], [groups, showOther]);

  // Keyboard, when nothing editable has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest("input, textarea, select, [contenteditable=true], .chatbox")) return;
      const p = flat[focus];
      const move = (k: number) => {
        const n = Math.max(0, Math.min(flat.length - 1, focus + k));
        setFocus(n);
        document.getElementById(`rp-${flat[n]?.key}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      };
      if (e.key === "j") move(1);
      else if (e.key === "k") move(-1);
      else if (!p) return;
      else if (e.key === "a" && !ctx.marks[p.key]?.paperId) void ctx.add(p, dir || bestDir(p)?.id);
      else if (e.key === "l") void ctx.mark(p, { state: "later", dir: dir || bestDir(p)?.id });
      else if (e.key === "x") (void ctx.mark(p, { vote: "down", dir: dir || bestDir(p)?.id }), move(1));
      else if (e.key === "u") void ctx.mark(p, { vote: "up", dir: dir || bestDir(p)?.id });
      else if (e.key === "o" && p.url) void api.openUrl(p.url);
      else if (e.key === " ") {
        e.preventDefault();
        toggle(p.key);
      } else return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const jumpTo = (key: string) => {
    if (groups.other.some((p) => p.key === key)) setShowOther(true);
    setOpen((s) => new Set(s).add(key));
    window.setTimeout(() => document.getElementById(`rp-${key}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 60);
  };

  const markRest = async () => {
    for (const p of flat.filter((x) => !ctx.marks[x.key])) await ctx.mark(p, { state: "read" });
  };

  const exportDigest = async (kind: "md" | "html") => {
    if (!day) return;
    const text = kind === "md" ? digestMarkdown(day, dirs, t) : digestHtml(day, dirs, t);
    const path = await api.saveFileDialog(t("radar.exportTitle"), `Kero-papers-${day.date}.${kind}`).catch(() => null);
    if (!path) return;
    await api.saveTextFile(path, text).then(() => ctx.toast(t("radar.exported"))).catch((e) => ctx.toast(errorText(e), true));
  };

  const toJournal = async () => {
    if (!day) return;
    try {
      await api.journalAppend(day.date, digestMarkdown(day, dirs, t, true));
      ctx.toast(t("radar.toJournalDone"));
    } catch (e) {
      ctx.toast(errorText(e), true);
    }
  };

  if (!dirs.length) {
    return (
      <div className="radar-body">
        <section className="card radar-empty">
          <h3>{t("radar.empty.title")}</h3>
          <p className="muted">{t("radar.empty.body")}</p>
          <button className="btn primary" onClick={() => ctx.goTab("profile")}>
            {t("radar.empty.go")}
          </button>
        </section>
      </div>
    );
  }

  const report: Report | undefined = dir ? (weekly ? day?.weekly?.[dir] : day?.reports[dir]) : undefined;
  const reportPapers = report ? report.papers.map((k) => papers.find((p) => p.key === k)).filter((p): p is RadarPaper => !!p) : [];
  const di = days.indexOf(date);
  const lastRun = day?.runs[day.runs.length - 1];
  const aiReq = (day?.runs ?? []).reduce((n, r) => n + (r.ai?.requests ?? 0), 0);
  const countBy = (id: string) => papers.filter((p) => (p.d[id]?.f ?? 0) >= (hasAi ? MUST : 99) && !ctx.marks[p.key]).length;

  return (
    <div className="radar-body" ref={listRef}>
      <div className="radar-bar">
        <button className="icon-btn" disabled={di < 0 ? !days.length : di >= days.length - 1} onClick={() => onDate(di < 0 ? days[0] : days[di + 1])} title={t("radar.prevDay")}>
          <ChevronLeft size={15} />
        </button>
        <strong>{date === today ? t("radar.today") : `${fmt.monthDay(new Date(date + "T12:00"))} ${fmt.weekdayShort(new Date(date + "T12:00"))}`}</strong>
        <button className="icon-btn" disabled={date >= today} onClick={() => onDate(di > 0 ? days[di - 1] : today)} title={t("radar.nextDay")}>
          <ChevronRight size={15} />
        </button>
        {day && (
          <span className="muted small">
            {t("radar.summary", { fetched: day.fetched, kept: papers.length, must: papers.filter((p) => best(p) >= MUST).length })}
            {aiReq > 0 ? ` · ${t("radar.aiUsed", { n: aiReq })}` : ""}
          </span>
        )}
        <span className="spacer" />
        {day && (
          <>
            <button className="btn small ghost" onClick={() => void toJournal()} title={t("radar.toJournalHint")}>
              <NotebookPen size={13} /> {t("radar.toJournal")}
            </button>
            <button className="btn small ghost" onClick={() => void exportDigest("html")} title={t("radar.exportHint")}>
              <FileDown size={13} /> HTML
            </button>
            <button className="btn small ghost" onClick={() => void exportDigest("md")}>
              <FileDown size={13} /> MD
            </button>
          </>
        )}
      </div>

      <div className="radar-dirs">
        <button className={`chip ${dir === "" ? "on" : ""}`} onClick={() => setDir("")}>
          {t("radar.allDirs")}
        </button>
        {dirs.map((d) => (
          <button key={d.id} className={`chip ${dir === d.id ? "on" : ""}`} onClick={() => setDir(d.id)}>
            {d.name}
            {countBy(d.id) > 0 && <em>{countBy(d.id)}</em>}
          </button>
        ))}
        <span className="spacer" />
        {TAGS.map((x) => (
          <button key={x} className={`chip tiny ${tags.includes(x) ? "on" : ""}`} onClick={() => setTags((s) => (s.includes(x) ? s.filter((y) => y !== x) : [...s, x]))}>
            {t(`radar.tag.${x}` as TKey)}
          </button>
        ))}
        <label className="check small">
          <input type="checkbox" checked={unread} onChange={(e) => setUnread(e.target.checked)} /> {t("radar.unreadOnly")}
        </label>
      </div>

      {!day ? (
        <section className="card radar-empty">
          <p className="muted">{date === today ? (busy ? t("radar.fetching") : t("radar.noneToday")) : t("radar.noneDay")}</p>
          {date === today && !busy && (
            <button className="btn primary" onClick={() => ctx.run(true)}>
              <RefreshCw size={14} /> {t("radar.update")}
            </button>
          )}
        </section>
      ) : (
        <>
          {lastRun && lastRun.errors.length > 0 && <div className="banner warn small pre">{lastRun.errors.slice(0, 4).join("\n")}</div>}
          {!hasAi && papers.length > 0 && <p className="muted small">{ctx.sources.ai ? t("radar.noAiYet") : t("radar.aiOff")}</p>}
          {(() => {
            const n = needSummary(day, ctx.sources.sumLang);
            if (!n || busy || !ctx.sources.ai || !ctx.sources.sumAll || !ctx.info || !radarAiReady(ctx.info)) return null;
            return (
              <div className="banner small radar-sumbar">
                <Languages size={14} />
                <span>{t("radar.needSum", { n, lang: LANGS.find((l) => l.id === ctx.sources.sumLang)?.label ?? ctx.sources.sumLang })}</span>
                <button className="btn small" onClick={() => ctx.summarize(date)}>
                  {t("radar.sumNow")}
                </button>
              </div>
            );
          })()}

          {dir ? (
            report ? (
              <section className="card radar-report">
                {day.weekly?.[dir] && (
                  <div className="segmented small">
                    <button className={!weekly ? "on" : ""} onClick={() => setWeekly(false)}>
                      {t("radar.daily")}
                    </button>
                    <button className={weekly ? "on" : ""} onClick={() => setWeekly(true)}>
                      {t("radar.weekly")}
                    </button>
                  </div>
                )}
                <ReportView md={report.md} papers={reportPapers} onRef={jumpTo} />
                <p className="muted tiny">{t("radar.reportBy", { model: report.model, time: fmt.time(new Date(report.at)) })}</p>
              </section>
            ) : null
          ) : (
            dirs.some((d) => day.reports[d.id]) && (
              <section className="card radar-heads">
                {dirs
                  .filter((d) => day.reports[d.id])
                  .map((d) => (
                    <button key={d.id} className="radar-head-row" onClick={() => setDir(d.id)}>
                      <span className="chip tiny">{d.name}</span>
                      <span className="grow ellipsis">{headline(day.reports[d.id].md)}</span>
                      <ChevronRight size={14} />
                    </button>
                  ))}
              </section>
            )
          )}

          <Group title={hasAi ? t("radar.g.must") : t("radar.g.top")} list={groups.must} />
          <Group title={t("radar.g.worth")} list={groups.worth} />
          {groups.other.length > 0 && (
            <>
              <button className="link radar-more" onClick={() => setShowOther((s) => !s)}>
                {showOther ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {t("radar.g.other", { n: groups.other.length })}
              </button>
              {showOther && <Group title="" list={groups.other} />}
            </>
          )}
          {flat.some((p) => !ctx.marks[p.key]) && (
            <div className="radar-rest">
              <button className="btn small ghost" onClick={() => void markRest()}>
                <Check size={13} /> {t("radar.markRest")}
              </button>
              <span className="muted tiny">{t("radar.keys")}</span>
            </div>
          )}
        </>
      )}
    </div>
  );

  function Group({ title, list }: { title: string; list: RadarPaper[] }) {
    if (!list.length) return null;
    return (
      <section className="radar-group">
        {title && (
          <h4>
            {title} <em className="muted">{list.length}</em>
          </h4>
        )}
        {list.map((p) => (
          <PaperCard
            key={p.key}
            p={p}
            ctx={ctx}
            dirs={dirs}
            dir={dir || bestDir(p)?.id || ""}
            score={scoreOf(p)}
            showDir={!dir}
            open={open.has(p.key)}
            focused={flat[focus]?.key === p.key}
            onToggle={() => (toggle(p.key), setFocus(Math.max(0, flat.findIndex((x) => x.key === p.key))))}
          />
        ))}
      </section>
    );
  }
}

/** The first line of a report, without the "### ". */
export const headline = (md: string) => (md.split("\n").find((l) => l.trim()) ?? "").replace(/^#+\s*/, "").trim();

/** A report in the small Markdown the prompt asks for (headings, bullets, **bold**), with [Pn] as links. */
export function ReportView({ md, papers, onRef }: { md: string; papers: RadarPaper[]; onRef: (key: string) => void }) {
  const inline = (s: string, k: string) =>
    s.split(/(\*\*[^*]+\*\*|\[P\d+\])/g).map((part, i) => {
      const ref = /^\[P(\d+)\]$/.exec(part);
      if (ref) {
        const p = papers[Number(ref[1]) - 1];
        return p ? (
          <button key={`${k}-${i}`} className="radar-ref" title={p.title} onClick={() => onRef(p.key)}>
            {part}
          </button>
        ) : (
          <span key={`${k}-${i}`}>{part}</span>
        );
      }
      if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={`${k}-${i}`}>{part.slice(2, -2)}</strong>;
      return <span key={`${k}-${i}`}>{part}</span>;
    });
  const out: JSX.Element[] = [];
  let items: JSX.Element[] = [];
  const flush = (k: number) => {
    if (items.length) out.push(<ul key={`ul${k}`}>{items}</ul>);
    items = [];
  };
  md.split("\n").forEach((raw, i) => {
    const line = raw.trimEnd();
    if (/^\s*[-*]\s+/.test(line)) {
      items.push(<li key={i}>{inline(line.replace(/^\s*[-*]\s+/, ""), `l${i}`)}</li>);
      return;
    }
    flush(i);
    if (!line.trim()) return;
    if (/^###\s/.test(line) && !/^####/.test(line)) out.push(<h4 key={i}>{inline(line.replace(/^###\s*/, ""), `h${i}`)}</h4>);
    else if (/^#{2,6}\s/.test(line)) out.push(<h5 key={i}>{inline(line.replace(/^#+\s*/, ""), `h${i}`)}</h5>);
    else out.push(<p key={i}>{inline(line, `p${i}`)}</p>);
  });
  flush(-1);
  return <div className="radar-md">{out}</div>;
}

function PaperCard({ p, ctx, dirs, dir, score, showDir, open, focused, onToggle }: { p: RadarPaper; ctx: RadarCtx; dirs: Direction[]; dir: string; score: number; showDir: boolean; open: boolean; focused: boolean; onToggle: () => void }) {
  const { t, lang } = useI18n();
  const m: Mark | undefined = ctx.marks[p.key];
  const [why, setWhy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [zh, setZh] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const d = dirs.find((x) => x.id === dir);
  const s = p.d[dir];
  const followed = new Set((p.followed ?? []).map((x) => x.toLowerCase()));
  const isFollowed = (a: string) => [...followed].some((f) => a.toLowerCase().includes(f.split(" ").pop() ?? f));

  const translate = async () => {
    setTranslating(true);
    try {
      const out = await api.radarAi({ requestId: newId("rai"), task: "score", system: "Translate the abstract into the reader's language given. Keep technical terms (method names, datasets) in English. Output only the translation.", prompt: JSON.stringify({ language: { en: "English", ja: "Japanese", ko: "Korean" }[lang as string] ?? "Simplified Chinese", abstract: p.abstract }), maxTokens: 1500 });
      setZh(out.text.trim());
    } catch (e) {
      ctx.toast(errorText(e), true);
    } finally {
      setTranslating(false);
    }
  };

  const copyBib = async () => {
    await navigator.clipboard.writeText(toBibtex({ ...toPaperMeta(p), id: p.key.replace(/[^a-z0-9]/gi, "") }));
    ctx.toast(t("radar.bibCopied"));
  };

  return (
    <article id={`rp-${p.key}`} className={`radar-paper ${open ? "open" : ""} ${focused ? "focused" : ""} ${m?.vote === "down" ? "down" : ""} ${m && !m.vote && m.state === "read" ? "read" : ""}`}>
      <div className="rp-score" title={s ? t("radar.scoreHint", { ai: s.ai ?? "—", local: Math.round(s.l * 100) }) : ""}>
        <b>{score.toFixed(1)}</b>
        <i style={{ width: `${Math.min(100, score * 10)}%` }} />
      </div>
      <div className="rp-main" onClick={onToggle}>
        <div className="rp-title">{p.title}</div>
        <div className="rp-meta muted small">
          {p.authors.slice(0, 6).map((a, i) => (
            <span key={i} className={isFollowed(a) ? "rp-followed" : ""}>
              {i > 0 ? ", " : ""}
              {isFollowed(a) && <User size={10} />}
              {a}
            </span>
          ))}
          {p.authors.length > 6 ? " et al." : ""}
          {p.date ? ` · ${p.date}` : ""}
        </div>
        <div className="rp-chips">
          {showDir && d && <span className="chip tiny on">{d.name}</span>}
          {p.src.slice(0, 3).map((x) => (
            <span key={x} className="chip tiny">
              {srcLabel(x)}
            </span>
          ))}
          {(p.tags ?? []).map((x) => (
            <span key={x} className={`chip tiny tag-${x}`}>
              {t(`radar.tag.${x}` as TKey)}
            </span>
          ))}
          {p.noAbstract && <span className="chip tiny warn">{t("radar.noAbstract")}</span>}
        </div>
        {p.sum && <p className="rp-sum">{p.sum}</p>}
        {p.why && <p className="rp-why muted small">→ {p.why}</p>}
        {open && (
          <div className="rp-more" onClick={(e) => e.stopPropagation()}>
            {p.abstract && <p className="rp-abstract">{zh ?? p.abstract}</p>}
            {p.comment && <p className="muted small">{p.comment}</p>}
            {ask && (
              <div className="rp-ask">
                <ChatBox tools={false} context={async () => `Paper: ${p.title}\nAuthors: ${p.authors.join(", ")}\nVenue: ${p.venue}\nAbstract: ${p.abstract}`} suggestions={[t("radar.ask.s1"), t("radar.ask.s2")]} />
              </div>
            )}
          </div>
        )}
      </div>
      <div className="rp-actions" onClick={(e) => e.stopPropagation()}>
        {m?.paperId ? (
          <button className="btn small" onClick={() => ctx.openPaper(m.paperId!)}>
            <BookOpen size={13} /> {t("feeds.open")}
          </button>
        ) : (
          <button className="btn small primary" disabled={ctx.adding === p.key} onClick={() => void ctx.add(p, dir)}>
            <Plus size={13} /> {ctx.adding === p.key ? t("common.loading") : t("radar.add")}
          </button>
        )}
        <div className="rp-row">
          <button className={`icon-btn ${m?.vote === "up" ? "on" : ""}`} title={t("radar.up")} onClick={() => void ctx.mark(p, { vote: m?.vote === "up" ? undefined : "up", dir })}>
            <ThumbsUp size={14} />
          </button>
          <button className={`icon-btn ${m?.vote === "down" ? "on" : ""}`} title={t("radar.down")} onClick={() => (m?.vote === "down" ? void ctx.mark(p, { vote: undefined, why: undefined }) : setWhy((w) => !w))}>
            <ThumbsDown size={14} />
          </button>
          <button className={`icon-btn ${m?.state === "later" ? "on" : ""}`} title={t("feeds.later")} onClick={() => void ctx.mark(p, { state: m?.state === "later" ? undefined : "later", dir })}>
            <Clock size={14} />
          </button>
          {p.url && (
            <button className="icon-btn" title={t("radar.openSource")} onClick={() => void api.openUrl(p.url)}>
              <ExternalLink size={14} />
            </button>
          )}
        </div>
        {why && (
          <div className="rp-why-pick">
            {WHY.map((w) => (
              <button
                key={w.id}
                className="chip tiny"
                onClick={() => {
                  setWhy(false);
                  void ctx.mark(p, { vote: "down", why: w.id, dir });
                }}
              >
                {t(w.label)}
              </button>
            ))}
          </div>
        )}
        {open && (
          <div className="rp-row">
            {p.abstract && (
              <button className="icon-btn" title={t("radar.translate")} disabled={translating} onClick={() => (zh ? setZh(null) : void translate())}>
                <Languages size={14} />
              </button>
            )}
            <button className="icon-btn" title={t("radar.copyBib")} onClick={() => void copyBib()}>
              <Copy size={14} />
            </button>
            <button className={`icon-btn ${ask ? "on" : ""}`} title={t("radar.ask")} onClick={() => setAsk((a) => !a)}>
              <MessageSquare size={14} />
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
