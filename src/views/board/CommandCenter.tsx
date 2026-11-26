// The command center: the overview board as one live wall screen. Completion, deadlines, the
// rhythm of the last weeks, experiments, focus, submissions, the paper radar, the journal and
// today's calendar, with numbers that count up and refresh on their own. The numbers come from
// lib/dashboard (pure); this file loads what isn't in the plan yet and draws.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  FlaskConical,
  Flame,
  Gauge,
  Maximize,
  Minimize2,
  Minus,
  NotebookPen,
  Radar,
  RefreshCw,
  Send,
  Target,
  Timer,
  TrendingDown,
  TrendingUp,
  XCircle,
} from "lucide-react";
import type { JumpTarget, ViewId } from "../../lib/types";
import { api } from "../../lib/api";
import { useI18n, type TKey } from "../../i18n";
import { addDays, dayStr, parseDay, weekStart, type PlanItem } from "../../lib/plan";
import { today as todayStr } from "../../lib/records";
import { computeStats, STAGES, type FeedItem, type Health, type HeatCell, type Inputs, type RadarDay, type Stats } from "../../lib/dashboard";
import { onSession, sessionsBetween } from "../../lib/focus";
import { loadProfile, recentDayFiles } from "../../lib/radar/model";
import { best, MUST, onRadarDone, WORTH } from "../../lib/radar/run";
import { useLayout } from "../../lib/modules";
import { useFocusMode } from "../../components/FocusMode";
import type { PlanData } from "./usePlan";

type Go = (v: ViewId, jump?: { kind: JumpTarget["kind"]; key: string }) => void;

const PREFS = "kero.cc";
const GOALS = [60, 120, 180, 240, 300, 360];
function readGoal(): number {
  try {
    const g = Number(JSON.parse(localStorage.getItem(PREFS) || "{}").goal);
    return GOALS.includes(g) ? g : 240;
  } catch {
    return 240;
  }
}

const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- small pieces

/** A number that runs from its last value to the new one. */
function useCountUp(v: number, ms = 900): number {
  const [shown, setShown] = useState(() => (reduced() ? v : 0));
  const from = useRef(0);
  useEffect(() => {
    if (reduced()) {
      setShown(v);
      from.current = v;
      return;
    }
    const a = from.current;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      const x = a + (v - a) * (1 - Math.pow(1 - k, 3));
      from.current = x;
      setShown(x);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [v, ms]);
  return shown;
}

function Num({ v, digits = 0 }: { v: number; digits?: number }) {
  const x = useCountUp(v);
  return <>{x.toFixed(digits)}</>;
}

const pctText = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

function Pct({ v }: { v: number | null }) {
  const x = useCountUp(v === null ? 0 : v * 100);
  return v === null ? <>—</> : <>{Math.round(x)}%</>;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver((es) => setW(es[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

interface Tip {
  x: number;
  y: number;
  text: string;
}
type ShowTip = (e: { clientX: number; clientY: number } | null, text?: string) => void;

/** A ring meter, 0–1. */
function Ring({ value, size = 64, stroke = 6, color, children, label }: { value: number; size?: number; stroke?: number; color?: string; children?: ReactNode; label?: string }) {
  const v = useCountUp(Math.max(0, Math.min(1, value)) * 1000) / 1000;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="cc-ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className="cc-ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        <circle
          className="cc-ring-bar"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          style={color ? { stroke: color } : undefined}
          strokeDasharray={`${c * v} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="cc-ring-in">{children}</div>
    </div>
  );
}

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}
function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p0 = polar(cx, cy, r, a0);
  const p1 = polar(cx, cy, r, a1);
  return `M${p0.x.toFixed(2)},${p0.y.toFixed(2)} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${p1.x.toFixed(2)},${p1.y.toFixed(2)}`;
}

/** Band of a "higher is better" share: the meter's colour, icon and word. */
function band(v: number | null): "good" | "warn" | "bad" | "none" {
  return v === null ? "none" : v >= 0.7 ? "good" : v >= 0.4 ? "warn" : "bad";
}

/** The rhythm index: a 250° gauge with ticks and the number in the middle. */
function IndexGauge({ value, band: b, label, title }: { value: number | null; band: string; label: string; title: string }) {
  const v = useCountUp(value ?? 0, 1200);
  return (
    <svg viewBox="0 0 220 158" className={`cc-gauge is-${b}`} role="img" aria-label={`${title} ${value ?? "—"}`}>
      <path d={arc(110, 112, 88, -125, 125)} className="cc-gauge-track" />
      <path d={arc(110, 112, 88, -125, 125)} className="cc-gauge-bar" pathLength={100} strokeDasharray={`${value === null ? 0 : Math.max(0.5, v)} 100`} />
      {Array.from({ length: 21 }, (_, i) => {
        const a = -125 + i * 12.5;
        const p0 = polar(110, 112, 100, a);
        const p1 = polar(110, 112, i % 5 === 0 ? 109 : 104, a);
        return <line key={i} x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} className={`cc-gauge-tick ${value !== null && i * 5 <= v ? "lit" : ""}`} />;
      })}
      {[0, 50, 100].map((n) => {
        const p = polar(110, 112, 72, -125 + n * 2.5);
        return (
          <text key={n} x={p.x} y={p.y + 3} textAnchor="middle" className="cc-gauge-scale">
            {n}
          </text>
        );
      })}
      <text x="110" y="120" textAnchor="middle" className="cc-gauge-value">
        {value === null ? "—" : Math.round(v)}
      </text>
      <text x="110" y="146" textAnchor="middle" className="cc-gauge-label">
        {label}
      </text>
    </svg>
  );
}

/** A sparkline, oldest to newest. */
function Spark({ data, w = 84, h = 26 }: { data: number[]; w?: number; h?: number }) {
  if (data.length < 2) return null;
  const max = Math.max(1, ...data);
  const pts = data.map((v, i) => [2 + (i * (w - 4)) / (data.length - 1), h - 3 - (v / max) * (h - 6)] as const);
  const last = pts[pts.length - 1];
  return (
    <svg className="cc-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <path d={`M${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L")} L${last[0].toFixed(1)},${h} L2,${h} Z`} className="cc-spark-fill" />
      <polyline points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} className="cc-spark-line" />
      <circle cx={last[0]} cy={last[1]} r={3} className="cc-spark-dot" />
    </svg>
  );
}

function Delta({ now, before, goodUp = true, unit = "", label }: { now: number; before: number; goodUp?: boolean; unit?: string; label: string }) {
  const d = Math.round((now - before) * 10) / 10;
  const dir = d > 0 ? "up" : d < 0 ? "down" : "flat";
  const good = dir === "flat" ? "flat" : (dir === "up") === goodUp ? "good" : "bad";
  const Icon = dir === "up" ? TrendingUp : dir === "down" ? TrendingDown : Minus;
  return (
    <span className={`cc-delta ${good}`}>
      <Icon size={12} /> {d > 0 ? "+" : ""}
      {d}
      {unit} <em>{label}</em>
    </span>
  );
}

function Panel({ title, icon, extra, className = "", children }: { title: string; icon: ReactNode; extra?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`cc-panel ${className}`}>
      <header className="cc-panel-head">
        <span className="cc-panel-icon">{icon}</span>
        <h3>{title}</h3>
        <span className="grow" />
        {extra}
      </header>
      <div className="cc-panel-body">{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------- the clock

function isoWeek(d: Date): number {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  return Math.ceil(((x.getTime() - y0.getTime()) / 86400e3 + 1) / 7);
}

function LiveClock() {
  const { t, fmt } = useI18n();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const ws = parseDay(weekStart(dayStr(now)));
  const y0 = new Date(now.getFullYear(), 0, 1);
  const y1 = new Date(now.getFullYear() + 1, 0, 1);
  const shares: [TKey, number][] = [
    ["cc.dayPct", (now.getTime() - d0.getTime()) / 86400e3],
    ["cc.weekPct", (now.getTime() - ws.getTime()) / (7 * 86400e3)],
    ["cc.yearPct", (now.getTime() - y0.getTime()) / (y1.getTime() - y0.getTime())],
  ];
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    <div className="cc-clock">
      <div className="cc-time" aria-label={fmt.time(now)}>
        {two(now.getHours())}
        <span className="cc-colon">:</span>
        {two(now.getMinutes())}
        <span className="cc-sec">{two(now.getSeconds())}</span>
      </div>
      <div className="cc-date">
        {fmt.date(now)} · {fmt.weekdayLong(now)} · {t("cc.weekNo", { n: isoWeek(now) })}
      </div>
      <div className="cc-shares">
        {shares.map(([k, v]) => (
          <div key={k} className="cc-share">
            <span>{t(k)}</span>
            <i>
              <b style={{ width: `${(v * 100).toFixed(2)}%` }} />
            </i>
            <em>{(v * 100).toFixed(1)}%</em>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- charts

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** A column with a rounded top (data end) and a square base. */
function colPath(x: number, base: number, top: number, w: number, r = 4) {
  const h = base - top;
  if (h <= 0) return "";
  const rr = Math.min(r, h, w / 2);
  return `M${x},${base} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + w - rr} Q${x + w},${top} ${x + w},${top + rr} V${base} Z`;
}

function Throughput({ data, tip }: { data: Stats["throughput"]; tip: ShowTip }) {
  const { t } = useI18n();
  const [ref, w] = useWidth<HTMLDivElement>();
  const H = 168;
  const pad = { l: 28, r: 10, t: 18, b: 24 };
  const totals = data.map((d) => d.tasks + d.exps);
  const top = niceMax(Math.max(1, ...totals));
  const ticks = [0, top / 2, top];
  const iw = Math.max(0, w - pad.l - pad.r);
  const bandW = iw / data.length;
  const bw = Math.max(6, Math.min(24, bandW * 0.5));
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / top);
  const avg = totals.reduce((m, v) => m + v, 0) / data.length;
  const base = y(0);
  return (
    <div className="cc-chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={H} role="img" aria-label={t("cc.throughput")}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className={v === 0 ? "cc-axis" : "cc-gridline"} />
              <text x={pad.l - 6} y={y(v) + 3.5} className="cc-tick" textAnchor="end">
                {Number.isInteger(v) ? v : v.toFixed(1)}
              </text>
            </g>
          ))}
          {avg > 0 && (
            <g>
              <line x1={pad.l} x2={w - pad.r} y1={y(avg)} y2={y(avg)} className="cc-avg" />
              <text x={pad.l + 4} y={y(avg) - 4} className="cc-tick" textAnchor="start">
                {t("cc.avg", { n: avg.toFixed(1) })}
              </text>
            </g>
          )}
          {data.map((d, i) => {
            const x = pad.l + bandW * i + (bandW - bw) / 2;
            const yt = y(d.tasks);
            const ye = y(d.tasks + d.exps);
            const cur = i === data.length - 1;
            const label = t("cc.weekTip", { week: d.week.slice(5), tasks: d.tasks, exps: d.exps });
            return (
              <g key={d.week} className={cur ? "cc-col cur" : "cc-col"}>
                {d.tasks > 0 && <path d={d.exps > 0 ? `M${x},${base} V${yt} H${x + bw} V${base} Z` : colPath(x, base, yt, bw)} className="cc-s1" />}
                {d.exps > 0 && <path d={colPath(x, d.tasks > 0 ? yt - 2 : base, ye, bw)} className="cc-s2" />}
                {d.tasks + d.exps > 0 && (
                  <text x={x + bw / 2} y={ye - 5} className="cc-cap" textAnchor="middle">
                    {d.tasks + d.exps}
                  </text>
                )}
                {(bandW >= 44 || i % 2 === data.length % 2 || cur) && (
                  <text x={x + bw / 2} y={H - 7} className={`cc-tick ${cur ? "cur" : ""}`} textAnchor="middle">
                    {cur ? t("cc.thisWeek") : d.week.slice(5).replace("-", "/")}
                  </text>
                )}
                <rect
                  x={pad.l + bandW * i}
                  y={pad.t}
                  width={bandW}
                  height={H - pad.t - pad.b}
                  fill="transparent"
                  onMouseMove={(e) => tip(e, label)}
                  onMouseLeave={() => tip(null)}
                >
                  <title>{label}</title>
                </rect>
              </g>
            );
          })}
        </svg>
      )}
      <div className="cc-legend">
        <span>
          <i className="cc-s1" /> {t("cc.lg.tasks")}
        </span>
        <span>
          <i className="cc-s2" /> {t("cc.lg.exps")}
        </span>
      </div>
    </div>
  );
}

function longestRun(cells: HeatCell[]): number {
  let best = 0;
  let cur = 0;
  for (const c of cells) {
    if (c.future) break;
    cur = c.level > 0 ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return best;
}

function Heatmap({ cells, today, tip }: { cells: HeatCell[]; today: string; tip: ShowTip }) {
  const { t, fmt } = useI18n();
  const weeks = Math.ceil(cells.length / 7);
  const months = Array.from({ length: weeks }, (_, i) => {
    const d = cells[i * 7].day;
    const prev = i > 0 ? cells[(i - 1) * 7].day : "";
    return !prev || prev.slice(5, 7) !== d.slice(5, 7) ? fmt.month(parseDay(d)).replace(/^\d{4}\s*年\s*/, "") : "";
  });
  const past = cells.filter((c) => !c.future);
  const active = past.filter((c) => c.level > 0).length;
  const focusH = past.reduce((m, c) => m + c.focus, 0) / 60;
  return (
    <div className="cc-heat">
      <div className="cc-heat-months" style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }}>
        {months.map((m, i) => (
          <span key={i}>{m}</span>
        ))}
      </div>
      <div className="cc-heat-body">
        <div className="cc-heat-days">
          {fmt.weekHeaders.map((h, i) => (
            <span key={i}>{i % 2 === 0 ? h : ""}</span>
          ))}
        </div>
        <div className="cc-heat-grid" style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }}>
          {cells.map((c) => {
            const label = c.future ? c.day : t("cc.heatTip", { day: c.day.slice(5), focus: Math.round(c.focus), done: c.done }) + (c.journal ? ` · ${t("cc.heatJournal")}` : "");
            return (
              <i
                key={c.day}
                className={`l${c.level} ${c.future ? "future" : ""} ${c.day === today ? "is-today" : ""}`}
                aria-label={label}
                onMouseMove={(e) => !c.future && tip(e, label)}
                onMouseLeave={() => tip(null)}
              />
            );
          })}
        </div>
      </div>
      <div className="cc-heat-foot">
        <span>{t("cc.activeDays", { n: active, total: past.length })}</span>
        <span>{t("cc.longestRun", { n: longestRun(cells) })}</span>
        <span>{t("cc.focusTotal", { n: focusH.toFixed(1) })}</span>
        <span className="grow" />
        <span className="cc-heat-scale">
          {t("cc.less")}
          {[0, 1, 2, 3, 4].map((l) => (
            <i key={l} className={`l${l}`} />
          ))}
          {t("cc.more")}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- data

interface Extra {
  sessions: Inputs["sessions"];
  journal: string[] | null;
  papers: Inputs["papers"];
  radar: RadarDay[] | null;
  events: Inputs["events"];
  at: Date;
}

function monthsFrom(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = to.slice(0, 7);
  while (out.length < 6) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    out.push(k);
    if (k >= end) break;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

async function radarDays(): Promise<RadarDay[] | null> {
  const prof = await loadProfile().catch(() => null);
  if (!prof || !prof.directions.length) return null;
  const files = await recentDayFiles(14);
  return files.map((d) => {
    const scores = d.papers.map(best);
    return { date: d.date, fetched: d.fetched, kept: d.papers.length, must: scores.filter((s) => s >= MUST).length, worth: scores.filter((s) => s >= WORTH && s < MUST).length };
  });
}

function useExtra(on: { journal: boolean; library: boolean; calendar: boolean }) {
  const [extra, setExtra] = useState<Extra | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    const today = todayStr();
    const from = addDays(weekStart(today), -7 * 11);
    const d0 = parseDay(today);
    const d1 = new Date(d0.getTime() + 86400e3);
    const [sessions, journal, papers, radar, events] = await Promise.all([
      sessionsBetween(from, today).catch(() => []),
      on.journal ? Promise.all(monthsFrom(from, today).map((m) => api.journalMonth(m).catch(() => [] as string[]))).then((x) => x.flat()) : Promise.resolve(null),
      on.library ? api.libraryList().catch(() => null) : Promise.resolve(null),
      on.library ? radarDays().catch(() => null) : Promise.resolve(null),
      on.calendar ? api.calendarEvents(d0.toISOString(), d1.toISOString()).catch(() => null) : Promise.resolve(null),
    ]);
    setExtra({ sessions, journal, papers, radar, events, at: new Date() });
    setBusy(false);
  }, [on.journal, on.library, on.calendar]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 120_000);
    let timer: number | undefined;
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 1500);
    };
    const offSession = onSession(soon);
    const offRadar = onRadarDone(soon);
    let un: (() => void) | undefined;
    let alive = true;
    void api
      .onVaultChanged((paths) => {
        if (paths.some((p) => /^(journal|library|focus|feeds\/days)\//.test(p))) soon();
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      window.clearInterval(id);
      window.clearTimeout(timer);
      offSession();
      offRadar();
      un?.();
    };
  }, [load]);
  return { extra, busy, load };
}

// ---------------------------------------------------------------- the page

const HEALTH_ICON: Record<Health, typeof CheckCircle2> = { ok: CheckCircle2, watch: AlertTriangle, late: XCircle, idle: Clock };

export function CommandCenter({ plan, onGo, onOpen, onOverdue }: { plan: PlanData; onGo: Go; onOpen: (it: PlanItem) => void; onOverdue: () => void }) {
  const { t, fmt } = useI18n();
  const { isOff } = useLayout();
  const { focus: wallOn, wall, setFocus } = useFocusMode();
  const on = useMemo(() => ({ journal: !isOff("journal"), library: !isOff("library"), calendar: !isOff("calendar") }), [isOff]);
  const { extra, busy, load } = useExtra(on);
  const [goal, setGoal] = useState(readGoal);
  const [tip, setTip] = useState<Tip | null>(null);
  const today = todayStr();

  const showTip: ShowTip = useCallback((e, text) => setTip(e && text ? { x: e.clientX, y: e.clientY, text } : null), []);

  const s = useMemo(
    () =>
      computeStats({
        today,
        items: plan.items,
        projects: plan.projects,
        submissions: isOff("submissions") ? null : plan.submissions,
        sessions: extra?.sessions ?? [],
        journal: extra ? extra.journal : on.journal ? [] : null,
        papers: extra?.papers ?? null,
        radar: extra?.radar ?? null,
        events: extra?.events ?? null,
        focusGoal: goal,
      }),
    [plan.items, plan.projects, plan.submissions, extra, goal, today, isOff, on.journal],
  );

  const saveGoal = (g: number) => {
    setGoal(g);
    try {
      localStorage.setItem(PREFS, JSON.stringify({ goal: g }));
    } catch {
      /* ignore */
    }
  };

  const projectOf = (id?: string) => (id ? plan.projects.find((p) => p.id === id) : undefined);
  const refresh = () => {
    void plan.reload();
    void load();
  };

  const status = s.overdue.length > 0 ? "bad" : s.projects.some((p) => p.health === "watch" || p.health === "idle") ? "warn" : "good";
  const idx = s.index.value;
  const idxBand = band(idx === null ? null : idx / 100);
  const h = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, "0")}` : `${Math.round(min)}m`);

  return (
    <div className={`cc ${wallOn ? "wall" : ""}`} onMouseLeave={() => setTip(null)}>
      {/* ------------------------------------------------ top bar */}
      <div className="cc-top">
        <div className="cc-brand">
          <span className={`cc-live is-${status}`} />
          <div>
            <div className="cc-title">{t("cc.title")}</div>
            <div className="cc-sub">KERO · RESEARCH OPERATIONS</div>
          </div>
          <span className={`cc-status is-${status}`}>
            {status === "good" ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
            {status === "good" ? t("cc.status.good") : status === "bad" ? t("cc.status.bad", { n: s.overdue.length }) : t("cc.status.warn")}
          </span>
        </div>
        <LiveClock />
        <div className="cc-actions">
          <span className="cc-updated">
            <i className="cc-pulse" /> LIVE · {t("cc.updated", { time: extra ? fmt.time(extra.at) : "--:--" })}
          </span>
          <button className="cc-btn" onClick={refresh} title={t("common.refresh")}>
            <RefreshCw size={14} className={busy || !plan.loaded ? "spin" : ""} />
          </button>
          <button className="cc-btn" onClick={() => (wallOn ? setFocus(false) : wall())} title={wallOn ? t("cc.wallExit") : t("cc.wall")}>
            {wallOn ? <Minimize2 size={14} /> : <Maximize size={14} />}
            <span>{wallOn ? t("cc.wallExit") : t("cc.wall")}</span>
          </button>
        </div>
      </div>

      {/* ------------------------------------------------ KPI tiles */}
      <div className="cc-kpis">
        <div className="cc-kpi">
          <div className="cc-kpi-label">
            <Target size={13} /> {t("cc.kpi.completion")}
          </div>
          <div className="cc-kpi-value">
            <Pct v={s.completion} />
          </div>
          <div className="cc-meter">
            <b style={{ width: pctText(s.completion === null ? 0 : s.completion) }} />
          </div>
          <div className="cc-kpi-sub">{t("cc.kpi.completionSub", { done: s.items.done, total: s.items.total })}</div>
        </div>
        <div className="cc-kpi">
          <div className="cc-kpi-label">
            <Activity size={13} /> {t("cc.kpi.doing")}
          </div>
          <div className="cc-kpi-value">
            <Num v={s.items.doing} />
          </div>
          <div className="cc-kpi-sub">
            {t("cc.kpi.doingSub", { plan: s.items.plan, due: s.week.due })}
          </div>
          <div className="cc-kpi-sub">
            <i className="cc-pulse small" /> {t("cc.kpi.running", { n: s.exps.running })}
          </div>
        </div>
        <button className={`cc-kpi ${s.overdue.length ? "alert" : ""}`} onClick={onOverdue} title={t("plan.overdueOnly")}>
          <div className="cc-kpi-label">
            <AlertTriangle size={13} /> {t("cc.kpi.overdue")}
          </div>
          <div className="cc-kpi-value">
            <Num v={s.overdue.length} />
          </div>
          <div className="cc-kpi-sub">{t("cc.kpi.onTime", { pct: pctText(s.onTime.rate) })}</div>
          {s.overdue[0] && <div className="cc-kpi-sub ellipsis">{t("cc.kpi.oldest", { title: s.overdue[0].title || t("nb.untitled"), day: s.overdue[0].end.slice(5) })}</div>}
        </button>
        <div className="cc-kpi">
          <div className="cc-kpi-label">
            <CheckCircle2 size={13} /> {t("cc.kpi.weekDone")}
          </div>
          <div className="cc-kpi-value">
            <Num v={s.week.done} />
          </div>
          <Delta now={s.week.done} before={s.week.prev} label={t("cc.vsLastWeek")} />
          <Spark data={s.throughput.map((w) => w.tasks + w.exps)} />
        </div>
        <div className="cc-kpi">
          <div className="cc-kpi-label">
            <Timer size={13} /> {t("cc.kpi.focusWeek")}
          </div>
          <div className="cc-kpi-value">
            <Num v={(s.focus?.week ?? 0) / 60} digits={1} />
            <small>h</small>
          </div>
          {s.focus && <Delta now={Math.round((s.focus.week / 60) * 10) / 10} before={Math.round((s.focus.prev / 60) * 10) / 10} unit="h" label={t("cc.vsSameTime")} />}
          <Spark data={s.focus?.days ?? []} />
        </div>
        {s.library && (
          <div className="cc-kpi">
            <div className="cc-kpi-label">
              <BookOpen size={13} /> {t("cc.kpi.read")}
            </div>
            <div className="cc-kpi-value">
              <Pct v={s.library.rate} />
            </div>
            <div className="cc-kpi-sub">{t("cc.kpi.readSub", { read: s.library.read, total: s.library.total, reading: s.library.reading })}</div>
            <div className="cc-kpi-sub">{t("cc.kpi.added", { n: s.library.week })}</div>
            <Spark data={s.library.days} />
          </div>
        )}
      </div>

      <div className="cc-grid">
        {/* ------------------------------------------------ the rhythm index */}
        <Panel className="span4" title={t("cc.index")} icon={<Gauge size={14} />} extra={<span className="cc-hint" title={t("cc.indexHow")}>?</span>}>
          <div className="cc-index">
            <IndexGauge value={idx} band={idxBand} label={t(`cc.band.${idxBand}` as TKey)} title={t("cc.index")} />
            <div className="cc-parts">
              {(["onTime", "focus", "journal", "overdue", "momentum"] as const).map((k) => {
                const p = s.index.parts.find((x) => x.key === k);
                return (
                  <div key={k} className={`cc-part is-${p ? band(p.value) : "none"}`}>
                    <span>{t(`cc.part.${k}` as TKey)}</span>
                    <i>
                      <b style={{ width: p ? `${p.value * 100}%` : 0 }} />
                    </i>
                    <em>{p ? <Pct v={p.value} /> : "—"}</em>
                  </div>
                );
              })}
            </div>
          </div>
        </Panel>

        {/* ------------------------------------------------ 8 weeks of output */}
        <Panel className="span5" title={t("cc.throughput")} icon={<Activity size={14} />} extra={<span className="cc-muted">{t("cc.createdWeek", { n: s.week.created })}</span>}>
          <Throughput data={s.throughput} tip={showTip} />
        </Panel>

        {/* ------------------------------------------------ experiments */}
        <Panel className="span3" title={t("cc.exps")} icon={<FlaskConical size={14} />}>
          {(() => {
            const parts = [
              { k: "plan", n: s.exps.plan },
              { k: "running", n: s.exps.running },
              { k: "ok", n: s.exps.ok },
              { k: "failed", n: s.exps.failed },
            ];
            const all = parts.reduce((m, p) => m + p.n, 0);
            return (
              <div className="cc-exps">
                <div className="cc-exps-top">
                  <Ring value={s.exps.rate ?? 0} size={78} stroke={7} label={t("cc.successRate")}>
                    <b>{pctText(s.exps.rate)}</b>
                    <small>{t("cc.successRate")}</small>
                  </Ring>
                  <div className="cc-exps-legend">
                    {parts.map((p) => (
                      <div key={p.k}>
                        <i className={`cc-st-${p.k}`} /> <span>{t(`cc.exp.${p.k}` as TKey)}</span> <b>{p.n}</b>
                      </div>
                    ))}
                  </div>
                </div>
                {all > 0 && (
                  <div className="cc-seg" role="img" aria-label={parts.map((p) => `${t(`cc.exp.${p.k}` as TKey)} ${p.n}`).join(", ")}>
                    {parts.filter((p) => p.n > 0).map((p) => (
                      <i key={p.k} className={`cc-st-${p.k}`} style={{ flexGrow: p.n }} onMouseMove={(e) => showTip(e, `${t(`cc.exp.${p.k}` as TKey)} ${p.n} · ${Math.round((p.n / all) * 100)}%`)} onMouseLeave={() => showTip(null)} />
                    ))}
                  </div>
                )}
                <div className="cc-running">
                  {s.exps.runningList.length === 0 ? (
                    <span className="cc-muted">{t("cc.noRunning")}</span>
                  ) : (
                    s.exps.runningList.map(({ item, days }) => (
                      <button key={item.key} className="cc-row" onClick={() => onOpen(item)}>
                        <i className="cc-pulse small" />
                        <span className="ellipsis">{item.title || t("nb.untitled")}</span>
                        <em>{t("cc.dayN", { n: days + 1 })}</em>
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })()}
        </Panel>

        {/* ------------------------------------------------ projects */}
        <Panel className="span5" title={t("cc.projects")} icon={<Target size={14} />} extra={<span className="cc-muted">{t("cc.projectsN", { n: s.projects.length })}</span>}>
          {s.projects.length === 0 ? (
            <p className="cc-muted">{t("plan.none")}</p>
          ) : (
            <div className="cc-projects">
              {s.projects.slice(0, 9).map((p) => {
                const Icon = HEALTH_ICON[p.health];
                return (
                  <button key={p.id} className="cc-proj" onClick={() => onGo("projects")}>
                    <Ring value={p.pct} size={48} stroke={5} color={p.color} label={`${p.name} ${Math.round(p.pct * 100)}%`}>
                      <b className="small">{Math.round(p.pct * 100)}</b>
                    </Ring>
                    <div className="cc-proj-main">
                      <div className="cc-proj-name">
                        <i style={{ background: p.color }} />
                        <span className="ellipsis">{p.name}</span>
                      </div>
                      <div className="cc-proj-meta">
                        {t("cc.projMeta", { done: p.done, total: p.total, doing: p.doing })}
                        {p.overdue > 0 && <span className="cc-late"> · {t("cc.projLate", { n: p.overdue })}</span>}
                      </div>
                      <span className={`cc-health ${p.health}`}>
                        <Icon size={11} /> {t(`cc.health.${p.health}` as TKey)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Panel>

        {/* ------------------------------------------------ 12 weeks of activity */}
        <Panel className="span4" title={t("cc.heat")} icon={<Flame size={14} />}>
          <Heatmap cells={s.heat} today={today} tip={showTip} />
        </Panel>

        {/* ------------------------------------------------ deadlines */}
        <Panel className="span3" title={t("cc.deadlines")} icon={<CalendarClock size={14} />}>
          <div className="cc-deadlines">
            {s.overdue.slice(0, 3).map((it) => (
              <button key={`o-${it.key}`} className="cc-dl late" onClick={() => onOpen(it)}>
                <b>
                  <AlertTriangle size={12} /> +{Math.max(1, Math.round((parseDay(today).getTime() - parseDay(it.end).getTime()) / 86400e3))}
                </b>
                <span className="ellipsis">{it.title || t("nb.untitled")}</span>
                <i style={{ background: projectOf(it.projectId)?.color }} />
              </button>
            ))}
            {s.deadlines.slice(0, Math.max(3, 7 - Math.min(3, s.overdue.length))).map((d, i) => (
              <button
                key={`${d.day}-${i}`}
                className={`cc-dl ${d.left <= 3 ? "soon" : d.left <= 7 ? "near" : ""}`}
                onClick={() => {
                  const it = d.key ? plan.items.find((x) => x.key === d.key) : undefined;
                  if (it) onOpen(it);
                  else onGo("submissions");
                }}
              >
                <b>{d.left <= 0 ? t("cc.dueToday") : `D-${d.left}`}</b>
                <span className="ellipsis">
                  {d.kind === "submission" ? <Send size={11} /> : d.kind === "experiment" ? <FlaskConical size={11} /> : null} {d.title || t("nb.untitled")}
                </span>
                <i style={{ background: projectOf(d.projectId)?.color }} />
              </button>
            ))}
            {s.overdue.length === 0 && s.deadlines.length === 0 && <span className="cc-muted">{t("cc.noDeadlines")}</span>}
          </div>
        </Panel>

        {/* ------------------------------------------------ focus */}
        <Panel
          className="span3"
          title={t("cc.focus")}
          icon={<Timer size={14} />}
          extra={
            <select className="cc-select" value={goal} onChange={(e) => saveGoal(Number(e.target.value))} title={t("cc.goal")}>
              {GOALS.map((g) => (
                <option key={g} value={g}>
                  {t("cc.goalH", { n: g / 60 })}
                </option>
              ))}
            </select>
          }
        >
          {s.focus && (
            <div className="cc-focus">
              <Ring value={s.focus.today / Math.max(1, goal)} size={104} stroke={8} label={t("cc.focusToday")}>
                <b>{h(s.focus.today)}</b>
                <small>
                  {t("cc.focusToday")} · {pctText(s.focus.today / Math.max(1, goal))}
                </small>
              </Ring>
              <div className="cc-focus-days">
                {s.focus.days.map((m, i) => {
                  const max = Math.max(goal, ...s.focus!.days);
                  const day = addDays(today, i - 6);
                  return (
                    <div key={day} className={day === today ? "is-today" : ""} onMouseMove={(e) => showTip(e, `${day.slice(5)} · ${h(m)}`)} onMouseLeave={() => showTip(null)}>
                      <i>
                        <b style={{ height: `${(m / max) * 100}%` }} className={m >= goal ? "met" : ""} />
                        <u style={{ bottom: `${(goal / max) * 100}%` }} />
                      </i>
                      <span>{fmt.weekHeaders[(parseDay(day).getDay() + 6) % 7]}</span>
                    </div>
                  );
                })}
              </div>
              <div className="cc-muted small">{t("cc.focusAvg", { n: h(s.focus.avg7) })}</div>
            </div>
          )}
        </Panel>

        {/* ------------------------------------------------ submissions */}
        {s.subs && (
          <Panel className="span4" title={t("cc.subs")} icon={<Send size={14} />} extra={<span className="cc-muted">{t("cc.acceptRate", { pct: pctText(s.subs.rate) })}</span>}>
            <div className="cc-pipe">
              {STAGES.map((st, i) => {
                const n = s.subs!.stages[st];
                return (
                  <button key={st} className={`cc-stage ${n > 0 ? "on" : ""} ${st}`} onClick={() => onGo("submissions")}>
                    {i > 0 && <span className="cc-stage-line" />}
                    <b>
                      <Num v={n} />
                    </b>
                    <span>{t(`cc.stage.${st}` as TKey)}</span>
                  </button>
                );
              })}
            </div>
            <div className="cc-pipe-foot">
              <span>{t("cc.subsActive", { n: s.subs.active })}</span>
              <span>{t("cc.subsAccepted", { n: s.subs.accepted })}</span>
              <span>{t("cc.subsClosed", { n: s.subs.closed })}</span>
            </div>
          </Panel>
        )}

        {/* ------------------------------------------------ radar */}
        {on.library && (
          <Panel className="span3" title={t("radar.title")} icon={<Radar size={14} />} extra={<button className="cc-link" onClick={() => onGo("library")}>{t("cc.open")}</button>}>
            {!s.radar ? (
              <p className="cc-muted">{t("cc.radarOff")}</p>
            ) : (
              <div className="cc-radar">
                <div className="cc-trio">
                  <div>
                    <b>
                      <Num v={s.radar.today?.fetched ?? 0} />
                    </b>
                    <span>{t("cc.radarFetched")}</span>
                  </div>
                  <div>
                    <b>
                      <Num v={s.radar.today?.kept ?? 0} />
                    </b>
                    <span>{t("cc.radarKept")}</span>
                  </div>
                  <div className="hot">
                    <b>
                      <Num v={s.radar.today?.must ?? 0} />
                    </b>
                    <span>{t("cc.radarMust")}</span>
                  </div>
                </div>
                <div className="cc-radar-days">
                  {s.radar.days.map((d) => {
                    const max = Math.max(1, ...s.radar!.days.map((x) => x.kept));
                    return (
                      <div key={d.date} onMouseMove={(e) => showTip(e, t("cc.radarTip", { day: d.date.slice(5), kept: d.kept, must: d.must }))} onMouseLeave={() => showTip(null)}>
                        <i>
                          <b style={{ height: `${(d.kept / max) * 100}%` }} />
                        </i>
                        <em>{d.must > 0 ? d.must : ""}</em>
                      </div>
                    );
                  })}
                </div>
                <div className="cc-muted small">{t("cc.radarWeek", { n: s.radar.must7, fetched: s.radar.fetched7 })}</div>
              </div>
            )}
          </Panel>
        )}

        {/* ------------------------------------------------ journal and today */}
        <Panel className="span2" title={t("cc.today")} icon={<NotebookPen size={14} />}>
          <div className="cc-today">
            {s.journal && (
              <button className="cc-streak" onClick={() => onGo("journal")}>
                <Flame size={18} className={s.journal.streak > 0 ? "lit" : ""} />
                <b>
                  <Num v={s.journal.streak} />
                </b>
                <span>{t("cc.streak")}</span>
                <small className={s.journal.today ? "ok" : ""}>{s.journal.today ? t("cc.wroteToday") : t("cc.notYet")}</small>
              </button>
            )}
            {s.agenda && (
              <div className="cc-agenda">
                {s.agenda.now && (
                  <div className="cc-ev now">
                    <i className="cc-pulse small" /> <span className="ellipsis">{s.agenda.now.title}</span>
                  </div>
                )}
                {s.agenda.next.map((e) => (
                  <div key={e.id} className="cc-ev">
                    <em>{fmt.time(new Date(e.start))}</em> <span className="ellipsis">{e.title}</span>
                  </div>
                ))}
                {!s.agenda.now && s.agenda.next.length === 0 && <span className="cc-muted small">{t("cc.noEvents")}</span>}
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* ------------------------------------------------ the ticker */}
      <Ticker feed={s.feed} projectOf={projectOf} />

      {tip && (
        <div className="cc-tip" style={{ left: tip.x + 12, top: tip.y + 14 }}>
          {tip.text}
        </div>
      )}
    </div>
  );
}

function Ticker({ feed, projectOf }: { feed: FeedItem[]; projectOf: (id?: string) => { color: string } | undefined }) {
  const { t } = useI18n();
  if (feed.length === 0) return null;
  const text = (f: FeedItem) => {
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
  };
  const when = (at: string) => (at.length > 10 ? `${at.slice(5, 10)} ${new Date(at).toTimeString().slice(0, 5)}` : at.slice(5));
  const row = feed.map((f, i) => (
    <span key={i} className={`cc-tick-item k-${f.kind}`}>
      <em>{when(f.at)}</em>
      {f.projectId && <i style={{ background: projectOf(f.projectId)?.color }} />}
      {text(f)}
    </span>
  ));
  return (
    <div className="cc-ticker" aria-label={t("cc.feed")}>
      <span className="cc-ticker-label">
        <i className="cc-pulse small" /> {t("cc.feed")}
      </span>
      <div className="cc-ticker-win">
        <div className="cc-ticker-track" style={{ animationDuration: `${Math.max(30, feed.length * 6)}s` }}>
          {row}
          <span aria-hidden className="cc-ticker-dup">
            {row}
          </span>
        </div>
      </div>
    </div>
  );
}
