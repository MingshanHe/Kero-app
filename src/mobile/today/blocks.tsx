// The blocks of Today's dashboard. Each one is small, draws itself from the
// numbers of lib/dashboard (Stats), and renders nothing when it has no data.
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { addDays as addDate, format, startOfDay } from "date-fns";
import { BookOpen, CheckCircle2, FlaskConical, Radar, Send, Timer, XCircle, type LucideIcon } from "lucide-react";
import { useI18n, type TFn, type TKey } from "../../i18n";
import { delta, STAGES, type FeedItem, type FeedKind, type HeatCell, type IndexPart, type Stats } from "../../lib/dashboard";
import { fromYmd } from "../../lib/dates";
import type { Anniversary } from "../../lib/marks";
import { dayStr, daysBetween, parseDay } from "../../lib/plan";
import { catColor, fmtShort, totals, UNCATEGORISED_COLOR, type Marks, type TimeSettings } from "../../lib/timeStats";
import type { CalEvent, Project, Submission } from "../../lib/types";
import { CoursePage } from "../courses/Course";
import { dueInDays, type DueItem } from "../data";
import { useNav } from "../nav";
import { SubmissionDetail } from "../submissions/Detail";
import { Card, List, Sec } from "../ui";

/** Open a module's first page by its id (nothing happens when it is off). */
export type Open = (moduleId: string) => void;

const pct = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);

// ---------------------------------------------------------------- rhythm

const PARTS: IndexPart["key"][] = ["onTime", "focus", "overdue", "journal", "momentum"];

function Ring({ value, size = 92, stroke = 7, children }: { value: number; size?: number; stroke?: number; children: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="k-td-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="k-td-ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        {v > 0 && <circle className="k-td-ring-bar" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} strokeDasharray={`${c * v} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
      </svg>
      <div className="k-td-ring-in">{children}</div>
    </div>
  );
}

/** The rhythm index as a ring, and the parts it is made of. Tap for how it is worked out. */
export function RhythmBlock({ s }: { s: Stats }) {
  const { t } = useI18n();
  const [how, setHow] = useState(false);
  const v = s.index.value;
  const parts = PARTS.map((k) => s.index.parts.find((p) => p.key === k)).filter((p): p is IndexPart => !!p);
  // One part alone is not a rhythm (a new user with nothing overdue would read 100).
  if (v === null || parts.length < 2) return null;
  const band = v >= 70 ? "good" : v >= 40 ? "warn" : "bad";
  return (
    <Sec title={t("k.td.b.rhythm")}>
      <Card onClick={() => setHow((x) => !x)}>
        <div className="k-td-rhythm">
          <Ring value={v / 100}>
            <b>{v}</b>
            <small>{t(`cc.band.${band}` as TKey)}</small>
          </Ring>
          <div className="k-td-parts">
            {parts.map((p) => (
              <div key={p.key} className={`k-td-part${p.key === "overdue" && p.value < 0.7 ? " late" : ""}`}>
                <span>{t(`k.td.part.${p.key}` as TKey)}</span>
                <i>
                  <b style={{ width: `${pct(p.value)}%` }} />
                </i>
                <em>{pct(p.value)}%</em>
              </div>
            ))}
          </div>
        </div>
        {how && <p className="k-td-how">{t("k.td.rhythmHow")}</p>}
      </Card>
    </Sec>
  );
}

// ---------------------------------------------------------------- this week

interface Cell {
  id: string;
  label: string;
  value: ReactNode;
  sub: string;
  go: string;
}

/** Minutes as a number and its unit: "45 m", "3.5 h". */
function Dur({ min }: { min: number }) {
  const h = min / 60;
  return min < 60 ? (
    <>
      {Math.round(min)}
      <small>m</small>
    </>
  ) : (
    <>
      {Number.isInteger(h) ? h : h.toFixed(1)}
      <small>h</small>
    </>
  );
}

/** Four numbers of the week: done, focus, the journal streak, papers read. */
export function WeekBlock({ s, open }: { s: Stats; open: Open }) {
  const { t } = useI18n();
  const cells: Cell[] = [];
  if (s.items.total > 0) {
    const d = delta(s.week.done, s.week.prev).abs;
    cells.push({
      id: "done",
      label: t("k.td.week.done"),
      value: (
        <>
          {s.week.done}
          <small>{t("k.td.unit.item")}</small>
        </>
      ),
      sub: t("k.td.week.vsLast", { d: d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "±0" }),
      go: "board",
    });
  }
  if (s.focus && (s.focus.week > 0 || s.focus.prev > 0 || s.focus.avg7 > 0)) {
    cells.push({ id: "focus", label: t("k.td.week.focus"), value: <Dur min={s.focus.week} />, sub: t("k.td.week.focusToday", { t: fmtShort(s.focus.today) }), go: "focus" });
  }
  if (s.journal && s.journal.last14 > 0) {
    cells.push({
      id: "journal",
      label: t("k.td.week.journal"),
      value: (
        <>
          {s.journal.streak}
          <small>{t("k.td.unit.day")}</small>
        </>
      ),
      sub: t("k.td.week.journal14", { n: s.journal.last14 }),
      go: "journal",
    });
  }
  if (s.library && s.library.total > 0) {
    cells.push({
      id: "read",
      label: t("k.td.week.read"),
      value: (
        <>
          {s.library.read}
          <small>{t("k.td.unit.paper")}</small>
        </>
      ),
      sub: t("k.td.week.reading", { n: s.library.reading }),
      go: "library",
    });
  }
  if (!cells.length) return null;
  return (
    <Sec title={t("k.td.b.week")}>
      <div className="k-card flush k-td-week">
        {cells.map((c) => (
          <button key={c.id} className="k-td-cell" onClick={() => open(c.go)}>
            <span className="k-td-cell-label">{c.label}</span>
            <span className="k-td-cell-value">{c.value}</span>
            <span className="k-td-cell-sub">{c.sub}</span>
          </button>
        ))}
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------- heat map

function longestRun(cells: HeatCell[]): number {
  let most = 0;
  let cur = 0;
  for (const c of cells) {
    if (c.future) break;
    cur = c.level > 0 ? cur + 1 : 0;
    most = Math.max(most, cur);
  }
  return most;
}

/** Twelve weeks of days, a week per column. Tap a day for what was in it. */
export function HeatBlock({ s }: { s: Stats }) {
  const { t, fmt, locale } = useI18n();
  const [sel, setSel] = useState<string | null>(null);
  const cells = s.heat;
  const past = cells.filter((c) => !c.future);
  const active = past.filter((c) => c.level > 0).length;
  if (active === 0) return null;
  const weeks = Math.ceil(cells.length / 7);
  const monthOf = (i: number) => cells[Math.min(i, weeks - 1) * 7].day.slice(0, 7);
  // A month's name over its first week; the first column only when the next month is not right after it.
  const marks = Array.from({ length: weeks }, (_, i) => {
    const starts = i === 0 ? monthOf(1) === monthOf(0) && monthOf(2) === monthOf(0) : monthOf(i) !== monthOf(i - 1);
    return starts ? format(parseDay(cells[i * 7].day), "LLL", { locale }) : "";
  });
  const cols = { gridTemplateColumns: `20px repeat(${weeks}, minmax(0, 1fr))` };
  const picked = sel ? cells.find((c) => c.day === sel && !c.future) : undefined;
  const pick = (e: MouseEvent<HTMLDivElement>) => {
    const day = (e.target as HTMLElement).dataset.day;
    if (day) setSel((x) => (x === day ? null : day));
  };
  return (
    <Sec title={t("k.td.b.heat")}>
      <Card>
        <div className="k-td-heat">
          <div className="k-td-heat-months" style={cols} aria-hidden="true">
            <span />
            {marks.map((m, i) => (
              <span key={i}>{m}</span>
            ))}
          </div>
          <div className="k-td-heat-grid" style={cols} onClick={pick}>
            {fmt.weekHeaders.map((h, i) => (
              <span key={i} aria-hidden="true">
                {i % 2 === 0 ? h : ""}
              </span>
            ))}
            {cells.map((c) =>
              c.future ? <i key={c.day} className="future" /> : <i key={c.day} data-day={c.day} className={`k-td-l${c.level}${c.day === s.today ? " today" : ""}${c.day === sel ? " sel" : ""}`} />,
            )}
          </div>
        </div>
        <div className="k-td-heat-foot">
          {picked ? (
            <span>
              {t("cc.heatTip", { day: picked.day.slice(5), focus: Math.round(picked.focus), done: picked.done })}
              {picked.journal ? ` · ${t("k.td.heat.journal")}` : ""}
            </span>
          ) : (
            <span>{`${t("cc.activeDays", { n: active, total: past.length })} · ${t("cc.longestRun", { n: longestRun(cells) })}`}</span>
          )}
          <span className="k-td-heat-scale" aria-hidden="true">
            {t("cc.less")}
            {[0, 1, 2, 3, 4].map((l) => (
              <i key={l} className={`k-td-l${l}`} />
            ))}
            {t("cc.more")}
          </span>
        </div>
      </Card>
    </Sec>
  );
}

// ---------------------------------------------------------------- deadlines

interface Line {
  key: string;
  left: number;
  title: string;
  sub: string;
  go: () => void;
}

/** What Today's to-do list already shows: things due within these days. */
const TODO_DAYS = 3;
const HORIZON = 30;

/**
 * Days left to what is coming: submissions, experiments, course work, and tasks
 * further off than the to-do list above reaches. A submission or an experiment
 * that is past its day stays, in red.
 */
export function DeadlinesBlock({ s, projects, submissions, due, now, open }: { s: Stats; projects: Project[]; submissions: Submission[] | null; due: DueItem[]; now: Date; open: Open }) {
  const { t, fmt } = useI18n();
  const nav = useNav();
  const lines: Line[] = [];
  const day = (d: string) => fmt.monthDay(fromYmd(d));
  s.deadlines.forEach((d, i) => {
    if (d.kind === "task" && d.left <= TODO_DAYS) return;
    const project = projects.find((p) => p.id === d.projectId)?.name;
    if (d.kind === "submission") {
      const sub = submissions?.find((x) => x.deadline === d.day && `${x.venue ? `${x.venue} · ` : ""}${x.title}` === d.title);
      lines.push({ key: `s${i}`, left: d.left, title: d.title || t("nb.untitled"), sub: [t("k.mod.submissions"), day(d.day)].join(" · "), go: () => (sub ? nav.push(() => <SubmissionDetail id={sub.id} />) : open("submissions")) });
    } else {
      lines.push({ key: d.key ?? `p${i}`, left: d.left, title: d.title || t("nb.untitled"), sub: [t(d.kind === "task" ? "cc.lg.tasks" : "cc.lg.exps"), project, day(d.day)].filter(Boolean).join(" · "), go: () => open("board") });
    }
  });
  // An experiment past its last day is on no to-do list: it is told here.
  for (const it of s.overdue) {
    if (it.kind !== "experiment") continue;
    const project = projects.find((p) => p.id === it.projectId)?.name;
    lines.push({ key: it.key, left: -Math.max(1, daysBetween(it.end, s.today)), title: it.title || t("nb.untitled"), sub: [t("cc.lg.exps"), project, day(it.end)].filter(Boolean).join(" · "), go: () => open("board") });
  }
  for (const it of due) {
    if (it.kind !== "assignment") continue;
    const left = dueInDays(it, now);
    const courseId = it.ref.courseId;
    if (left === null || left <= TODO_DAYS || left > HORIZON || !courseId) continue;
    lines.push({ key: it.key, left, title: it.title || t("nb.untitled"), sub: [it.sub, day(it.due)].filter(Boolean).join(" · "), go: () => nav.push(() => <CoursePage id={courseId} />) });
  }
  if (!lines.length) return null;
  lines.sort((a, b) => a.left - b.left);
  // What is late first, but never the whole block.
  const shown = [...lines.filter((l) => l.left < 0).slice(0, 2), ...lines.filter((l) => l.left >= 0)].slice(0, 4);
  return (
    <Sec title={t("k.td.b.deadlines")}>
      <div className="k-card flush">
        {shown.map((l) => {
          const n = Math.abs(l.left);
          return (
            <button key={l.key} className={`k-td-row${l.left < 0 ? " late" : ""}`} onClick={l.go}>
              <span className="k-td-dl-n">
                {l.left === 0 ? (
                  <b className="word">{t("cc.dueToday")}</b>
                ) : (
                  <>
                    <b>{n}</b>
                    <small>{t(l.left < 0 ? (n === 1 ? "k.td.dl.late1" : "k.td.dl.late") : n === 1 ? "k.td.dl.left1" : "k.td.dl.left")}</small>
                  </>
                )}
              </span>
              <span className="k-td-main">
                <span className="k-td-title">{l.title}</span>
                <span className="k-td-sub">{l.sub}</span>
              </span>
            </button>
          );
        })}
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------- projects

/** Each project that has something in it: how it is doing, how far it is, what is in progress. */
export function ProjectsBlock({ s, open }: { s: Stats; open: Open }) {
  const { t } = useI18n();
  const list = s.projects.filter((p) => p.total > 0);
  if (!list.length) return null;
  return (
    <Sec title={t("k.td.b.projects")}>
      <div className="k-card flush">
        {list.slice(0, 5).map((p) => (
          <button key={p.id} className={`k-td-row k-td-proj ${p.health}`} onClick={() => open("board")}>
            <i className="k-td-proj-dot" />
            <span className="k-td-main">
              <span className="k-td-proj-head">
                <span className="k-td-title">{p.name}</span>
                <span className="k-td-proj-health">{p.overdue > 0 ? t("cc.projLate", { n: p.overdue }) : t(`cc.health.${p.health}` as TKey)}</span>
              </span>
              <span className="k-td-proj-foot">
                <i className="k-td-bar">
                  <b style={{ width: `${pct(p.pct)}%` }} />
                </i>
                <span>{[`${p.done}/${p.total}`, p.doing > 0 ? t("k.td.proj.doing", { n: p.doing }) : ""].filter(Boolean).join(" · ")}</span>
              </span>
            </span>
          </button>
        ))}
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------- experiments

/** Experiments by state, as one bar. */
export function ExpsBlock({ s, open }: { s: Stats; open: Open }) {
  const { t } = useI18n();
  const parts = [
    { k: "running", n: s.exps.running },
    { k: "ok", n: s.exps.ok },
    { k: "failed", n: s.exps.failed },
    { k: "plan", n: s.exps.plan },
  ];
  if (parts.every((p) => p.n === 0)) return null;
  return (
    <Sec title={t("k.td.b.exps")}>
      <Card onClick={() => open("board")}>
        <div className="k-td-seg" role="img" aria-label={parts.map((p) => `${t(`cc.exp.${p.k}` as TKey)} ${p.n}`).join(", ")}>
          {parts
            .filter((p) => p.n > 0)
            .map((p) => (
              <i key={p.k} className={`k-td-st-${p.k}`} style={{ flexGrow: p.n }} />
            ))}
        </div>
        <div className="k-td-keys">
          {parts.map((p) => (
            <span key={p.k}>
              <i className={`k-td-st-${p.k}`} />
              {t(`cc.exp.${p.k}` as TKey)}
              <b>{p.n}</b>
            </span>
          ))}
        </div>
      </Card>
    </Sec>
  );
}

// ---------------------------------------------------------------- submissions

/** How many papers stand at each stage, left to right. */
export function SubsBlock({ s, open }: { s: Stats; open: Open }) {
  const { t } = useI18n();
  const subs = s.subs;
  if (!subs || STAGES.every((st) => subs.stages[st] === 0)) return null;
  return (
    <Sec title={t("k.td.b.subs")}>
      <Card onClick={() => open("submissions")}>
        <div className="k-td-pipe">
          {STAGES.map((st) => (
            <span key={st} className={`k-td-stage ${st}${subs.stages[st] > 0 ? " on" : ""}`}>
              <b>{subs.stages[st]}</b>
              <span>{t(`cc.stage.${st}` as TKey)}</span>
            </span>
          ))}
        </div>
      </Card>
    </Sec>
  );
}

// ---------------------------------------------------------------- output

/** Things done in each of the last eight weeks. */
export function OutputBlock({ s, open }: { s: Stats; open: Open }) {
  const { t } = useI18n();
  const weeks = s.throughput.map((w) => ({ week: w.week, n: w.tasks + w.exps }));
  const most = Math.max(...weeks.map((w) => w.n));
  if (most <= 0) return null;
  const last = weeks.length - 1;
  return (
    <Sec title={t("k.td.b.output")}>
      <Card onClick={() => open("board")}>
        <div className="k-td-out">
          {weeks.map((w, i) => (
            <span key={w.week} className={`k-td-out-col${i === last ? " cur" : ""}`}>
              <span className="k-td-out-n">{w.n > 0 ? w.n : ""}</span>
              <span className="k-td-out-bar">
                <b style={{ height: `${(w.n / most) * 100}%` }} />
              </span>
              <span className="k-td-out-day">{i === last ? t("cc.thisWeek") : (last - i) % 2 === 0 ? w.week.slice(5).replace("-", "/") : ""}</span>
            </span>
          ))}
        </div>
      </Card>
    </Sec>
  );
}

// ---------------------------------------------------------------- recently

const FEED_ICON: Record<FeedKind, LucideIcon> = {
  taskDone: CheckCircle2,
  expDone: FlaskConical,
  expFailed: XCircle,
  expStarted: FlaskConical,
  paperAdded: BookOpen,
  focus: Timer,
  submission: Send,
  radar: Radar,
};
const FEED_GO: Record<FeedKind, string> = {
  taskDone: "board",
  expDone: "board",
  expFailed: "board",
  expStarted: "board",
  paperAdded: "library",
  focus: "focus",
  submission: "submissions",
  radar: "radar",
};

/** The feed's sentence, as the command center's ticker says it. */
function feedText(f: FeedItem, t: TFn): string {
  const title = f.title || t("nb.untitled");
  switch (f.kind) {
    case "focus":
      return f.title ? t("cc.feed.focus", { n: f.n ?? 0, title: f.title }) : t("cc.feed.focusPlain", { n: f.n ?? 0 });
    case "submission":
      return t("cc.feed.submission", { title, status: t(`sub.status.${f.status}` as TKey) });
    case "radar":
      return t("cc.feed.radar", { n: f.n ?? 0 });
    default:
      return t(`cc.feed.${f.kind}` as TKey, { title });
  }
}

/** "20 分钟前", "昨天", "3 天前". `at` is a day or a full time. */
function ago(at: string, now: Date, t: TFn): string {
  const time = at.length > 10 ? new Date(at) : null;
  const exact = time && !Number.isNaN(time.getTime()) ? time : null;
  const days = daysBetween(exact ? dayStr(exact) : at.slice(0, 10), dayStr(now));
  if (days <= 0) {
    if (!exact) return t("k.td.ago.today");
    const min = Math.floor((now.getTime() - exact.getTime()) / 60_000);
    return min < 1 ? t("k.td.ago.now") : min < 60 ? t("k.td.ago.min", { n: min }) : t("k.td.ago.hour", { n: Math.floor(min / 60) });
  }
  return days === 1 ? t("k.td.ago.yesterday") : t("k.td.ago.days", { n: days });
}

/** The last five things that happened. */
export function FeedBlock({ s, now, open }: { s: Stats; now: Date; open: Open }) {
  const { t } = useI18n();
  if (!s.feed.length) return null;
  return (
    <Sec title={t("k.td.b.feed")}>
      <div className="k-card flush">
        {s.feed.slice(0, 5).map((f, i) => {
          const Icon = FEED_ICON[f.kind];
          return (
            <button key={i} className={`k-td-row k-td-feed${f.kind === "expFailed" ? " late" : ""}`} onClick={() => open(FEED_GO[f.kind])}>
              <Icon size={17} className="k-td-feed-icon" />
              <span className="k-td-feed-text">{feedText(f, t)}</span>
              <span className="k-td-feed-when">{ago(f.at, now, t)}</span>
            </button>
          );
        })}
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------- reading and the radar

/** Papers waiting to be read, and what the radar found. */
export function ReadingBlock({ s, open }: { s: Stats; open: Open }) {
  const { t } = useI18n();
  const lib = s.library && s.library.total > 0 ? s.library : null;
  const radar = s.radar && (s.radar.today || s.radar.fetched7 > 0) ? s.radar : null;
  if (!lib && !radar) return null;
  return (
    <Sec title={t("k.td.b.reading")}>
      <div className="k-td-tiles">
        {lib && (
          <button className="k-card tap k-td-tile" onClick={() => open("library")}>
            <span className="k-td-cell-label">{t("k.td.read.unread")}</span>
            <span className="k-td-tile-value">{lib.unread}</span>
            <span className="k-td-cell-sub">{t("k.td.read.total", { n: lib.total })}</span>
          </button>
        )}
        {radar && (
          <button className="k-card tap k-td-tile" onClick={() => open("radar")}>
            <span className="k-td-cell-label">{t(radar.today ? "k.td.read.radarToday" : "k.td.read.radarWeek")}</span>
            <span className="k-td-tile-value">{radar.today ? radar.today.kept : radar.must7}</span>
            <span className="k-td-cell-sub">{radar.today ? t("k.td.read.must", { n: radar.today.must }) : t("k.td.read.fetched", { n: radar.fetched7 })}</span>
          </button>
        )}
      </div>
    </Sec>
  );
}

// ---------------------------------------------------------------- anniversaries, time today

/** Anniversaries of the next two weeks. */
export function AnnivBlock({ list }: { list: Anniversary[] }) {
  const { t } = useI18n();
  if (!list.length) return null;
  return (
    <Sec title={t("m.anniv")}>
      <List>
        {list.slice(0, 3).map((a) => (
          <div key={a.date} className="k-item">
            <span className="k-item-lead" style={{ fontSize: 22 }}>
              {a.mark.emoji}
            </span>
            <span className="k-item-main">
              <span className="k-item-title">{a.mark.label}</span>
              <span className="k-item-sub">{a.inDays === 0 ? t("m.anniv.today", { n: a.years }) : t("m.anniv.inDays", { n: a.inDays, years: a.years })}</span>
            </span>
          </div>
        ))}
      </List>
    </Sec>
  );
}

/** Where today's time went, by category. */
export function TimeBlock({ events, settings, marks, now }: { events: CalEvent[]; settings: TimeSettings; marks: Marks; now: Date }) {
  const { t } = useI18n();
  const tt = useMemo(() => totals(events, settings, marks, startOfDay(now), addDate(startOfDay(now), 1), now), [events, settings, marks, now]);
  if (tt.done <= 0) return null;
  const rows = [...tt.byCat.entries()].sort((a, b) => b[1] - a[1]);
  const colorOf = (id: string) => {
    const c = settings.categories.find((x) => x.id === id);
    return c ? catColor(c.color) : UNCATEGORISED_COLOR;
  };
  return (
    <Sec title={`${t("m.timeToday")} · ${fmtShort(tt.done)}`}>
      <Card>
        <div className="k-timebar">
          {rows.map(([id, min]) => (
            <span key={id || "-"} style={{ flex: min, background: colorOf(id) }} />
          ))}
        </div>
        <div className="k-legend">
          {rows.map(([id, min]) => (
            <span key={id || "-"}>
              <span className="m-dot" style={{ background: colorOf(id), width: 8, height: 8 }} />
              {settings.categories.find((x) => x.id === id)?.name ?? t("m.uncategorised")} {fmtShort(min)}
            </span>
          ))}
        </div>
      </Card>
    </Sec>
  );
}
