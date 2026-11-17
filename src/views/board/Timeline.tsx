// The timeline (a Gantt chart) of tasks and experiments, one row each, grouped by project.
// Days are the smallest unit: drag a bar to move it, drag its ends to change the start or the
// end, drag along an empty row to plan it. Ctrl / ⌘ + Z undoes the last change. Export as SVG.
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { format } from "date-fns";
import { Check, CheckSquare, ChevronDown, ChevronLeft, ChevronRight, Download, FlaskConical } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { addDays, daysBetween, dayStr, isOverdue, parseDay, span, weekStart, type PlanItem } from "../../lib/plan";
import { today as todayStr } from "../../lib/records";
import type { Project } from "../../lib/types";
import type { Milestone } from "./usePlan";

export type Zoom = "day" | "week" | "month";

const DAY_W: Record<Zoom, number> = { day: 30, week: 10, month: 3 };
const WINDOW: Record<Zoom, number> = { day: 56, week: 182, month: 540 };
const STEP: Record<Zoom, number> = { day: 14, week: 56, month: 90 };
const LABEL_W = 250;
const ROW_H = 30;

function startFor(zoom: Zoom, day: string): string {
  if (zoom === "day") return addDays(weekStart(day), -14);
  if (zoom === "week") return addDays(weekStart(day), -28);
  const d = parseDay(day);
  return dayStr(new Date(d.getFullYear(), d.getMonth() - 2, 1));
}

interface Drag {
  key: string;
  mode: "move" | "start" | "end" | "create";
  x0: number;
  /** The day under the pointer when it started (create). */
  d0: string;
  start: string;
  end: string;
  moved: boolean;
}

interface Props {
  items: PlanItem[];
  projects: Project[];
  milestones?: Milestone[];
  /** Group rows by project (the overview); off inside one project. */
  grouped: boolean;
  onDates: (it: PlanItem, start: string, end: string) => void | Promise<void>;
  onOpen: (it: PlanItem) => void;
}

export function Timeline({ items, projects, milestones = [], grouped, onDates, onOpen }: Props) {
  const { t, locale } = useI18n();
  const today = todayStr();
  const [zoom, setZoomState] = useState<Zoom>(() => {
    try {
      const z = localStorage.getItem("kero.timelineZoom");
      return z === "week" || z === "month" ? z : "day";
    } catch {
      return "day";
    }
  });
  const [from, setFrom] = useState(() => startFor(zoom, today));
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<Drag | null>(null);
  const [error, setError] = useState<string | null>(null);
  const undo = useRef<{ key: string; start: string; end: string }[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const scrollRef = useRef<HTMLDivElement>(null);

  const dayW = DAY_W[zoom];
  const days = WINDOW[zoom];
  const to = addDays(from, days - 1);
  const width = days * dayW;

  const setZoom = (z: Zoom) => {
    setZoomState(z);
    setFrom(startFor(z, today));
    try {
      localStorage.setItem("kero.timelineZoom", z);
    } catch {
      /* ignore */
    }
  };

  // Start with today in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const x = daysBetween(from, today) * dayW;
    if (x > 0 && x < width) el.scrollLeft = Math.max(0, x - (el.clientWidth - LABEL_W) / 3);
  }, [from, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = async (it: PlanItem, start: string, end: string) => {
    if (start === it.start && end === it.end) return;
    undo.current.push({ key: it.key, start: it.start, end: it.end });
    if (undo.current.length > 30) undo.current.shift();
    try {
      await onDates(it, start, end);
    } catch (e) {
      setError(errorText(e));
    }
  };

  // Ctrl / ⌘ + Z: the last change on the timeline.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.closest("input, textarea, [contenteditable=true]") || el.isContentEditable)) return;
      const last = undo.current.pop();
      if (!last) return;
      const it = itemsRef.current.find((x) => x.key === last.key);
      if (!it) return;
      e.preventDefault();
      void Promise.resolve(onDates(it, last.start, last.end)).catch((err) => setError(errorText(err)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDates]);

  const groups = useMemo(() => {
    const sortItems = (list: PlanItem[]) =>
      [...list].sort((a, b) => {
        const sa = span(a)?.[0] ?? "9999";
        const sb = span(b)?.[0] ?? "9999";
        return sa.localeCompare(sb) || (a.kind === b.kind ? a.order - b.order : a.kind === "task" ? -1 : 1);
      });
    if (!grouped) return [{ project: projects[0], items: sortItems(items) }];
    return projects.map((p) => ({ project: p, items: sortItems(items.filter((it) => it.projectId === p.id)) })).filter((g) => g.items.length > 0);
  }, [items, projects, grouped]);

  const color = (pid: string) => projects.find((p) => p.id === pid)?.color ?? "var(--accent)";

  // ---------------------------------------------------------------- dragging

  const dayAt = (track: HTMLElement, clientX: number) => addDays(from, Math.floor((clientX - track.getBoundingClientRect().left) / dayW));

  const begin = (e: ReactPointerEvent, it: PlanItem, mode: Drag["mode"]) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const track = (e.currentTarget as HTMLElement).closest<HTMLElement>(".tl-track");
    if (!track) return;
    const d0 = dayAt(track, e.clientX);
    const s = span(it);
    const first: Drag = { key: it.key, mode, x0: e.clientX, d0, start: s?.[0] ?? d0, end: s?.[1] ?? d0, moved: false };
    let cur = first;
    setDrag(first);
    const move = (ev: PointerEvent) => {
      const delta = Math.round((ev.clientX - first.x0) / dayW);
      let { start, end } = first;
      if (mode === "move") {
        start = addDays(first.start, delta);
        end = addDays(first.end, delta);
      } else if (mode === "start") {
        start = addDays(first.start, delta);
        if (start > end) start = end;
      } else if (mode === "end") {
        end = addDays(first.end, delta);
        if (end < start) end = start;
      } else {
        const d = dayAt(track, ev.clientX);
        start = d < d0 ? d : d0;
        end = d < d0 ? d0 : d;
      }
      cur = { ...first, start, end, moved: cur.moved || delta !== 0 || mode === "create" };
      setDrag(cur);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setDrag(null);
      if (!cur.moved) {
        if (mode === "move") onOpen(it);
        return;
      }
      // A single-day task that only had a due day keeps having just a due day when moved.
      if (mode === "move" && !it.start && it.end) void change(it, "", cur.end);
      else if (mode === "move" && it.start && !it.end && it.kind === "task") void change(it, cur.start, "");
      else void change(it, cur.start, cur.end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  // ---------------------------------------------------------------- scale

  const scale = useMemo(() => {
    const top: { label: string; x: number; w: number }[] = [];
    const bottom: { label: string; x: number; w: number; weekend?: boolean; today?: boolean }[] = [];
    let i = 0;
    while (i < days) {
      const d = parseDay(addDays(from, i));
      let n: number;
      if (zoom === "month") {
        // Years on top.
        const end = new Date(d.getFullYear() + 1, 0, 1);
        n = Math.min(days - i, daysBetween(dayStr(d), dayStr(end)));
        top.push({ label: String(d.getFullYear()), x: i * dayW, w: n * dayW });
      } else {
        const end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
        n = Math.min(days - i, daysBetween(dayStr(d), dayStr(end)));
        top.push({ label: format(d, t("fmt.month"), { locale }), x: i * dayW, w: n * dayW });
      }
      i += n;
    }
    for (let k = 0; k < days; ) {
      const s = addDays(from, k);
      const d = parseDay(s);
      if (zoom === "day") {
        bottom.push({ label: String(d.getDate()), x: k * dayW, w: dayW, weekend: d.getDay() === 0 || d.getDay() === 6, today: s === today });
        k += 1;
      } else if (zoom === "week") {
        const n = k === 0 ? 7 - ((d.getDay() + 6) % 7) : 7;
        bottom.push({ label: `${d.getMonth() + 1}/${d.getDate()}`, x: k * dayW, w: Math.min(n, days - k) * dayW });
        k += n;
      } else {
        const end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
        const n = Math.min(days - k, daysBetween(s, dayStr(end)));
        bottom.push({ label: format(d, "MMM", { locale }), x: k * dayW, w: n * dayW });
        k += n;
      }
    }
    return { top, bottom };
  }, [from, zoom, days, dayW, today, t, locale]);

  const weekends = useMemo(() => {
    if (zoom === "month") return [];
    const out: number[] = [];
    for (let k = 0; k < days; k++) {
      const wd = parseDay(addDays(from, k)).getDay();
      if (wd === 0 || wd === 6) out.push(k * dayW);
    }
    return out;
  }, [from, zoom, days, dayW]);

  const todayX = daysBetween(from, today);
  const inView = (s: string) => s >= from && s <= to;

  // ---------------------------------------------------------------- export

  const exportSvg = async () => {
    try {
      const rows: { label: string; it?: PlanItem; group?: boolean }[] = [];
      for (const g of groups) {
        if (grouped && g.project) rows.push({ label: g.project.name, group: true });
        for (const it of g.items) rows.push({ label: it.title, it });
      }
      const H = 48 + rows.length * ROW_H + 8;
      const W = LABEL_W + width;
      const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const parts: string[] = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif" font-size="12">`,
        `<rect width="${W}" height="${H}" fill="#fff"/>`,
      ];
      for (const x of weekends) parts.push(`<rect x="${LABEL_W + x}" y="48" width="${dayW}" height="${H - 48}" fill="#f4f4f2"/>`);
      for (const c of scale.top) parts.push(`<text x="${LABEL_W + c.x + 4}" y="18" fill="#555" font-weight="600">${esc(c.label)}</text>`);
      for (const c of scale.bottom) parts.push(`<text x="${LABEL_W + c.x + c.w / 2}" y="38" fill="#888" text-anchor="middle" font-size="11">${esc(c.label)}</text>`);
      parts.push(`<line x1="0" y1="47.5" x2="${W}" y2="47.5" stroke="#ddd"/>`);
      rows.forEach((r, i) => {
        const y = 48 + i * ROW_H;
        parts.push(`<text x="10" y="${y + 19}" fill="${r.group ? "#222" : "#333"}" font-weight="${r.group ? 700 : 400}">${esc(r.label.slice(0, 34))}</text>`);
        const sp = r.it ? span(r.it) : null;
        if (r.it && sp) {
          const a = Math.max(0, daysBetween(from, sp[0]));
          const b = Math.min(days - 1, daysBetween(from, sp[1]));
          if (b >= 0 && a < days) {
            const c = color(r.it.projectId);
            const op = r.it.state === "plan" ? 0.45 : r.it.state === "done" ? 0.7 : 1;
            parts.push(`<rect x="${LABEL_W + a * dayW + 1}" y="${y + 6}" width="${Math.max(dayW - 2, (b - a + 1) * dayW - 2)}" height="18" rx="5" fill="${c}" fill-opacity="${op}"/>`);
          }
        }
      });
      if (todayX >= 0 && todayX < days) parts.push(`<line x1="${LABEL_W + todayX * dayW + dayW / 2}" y1="40" x2="${LABEL_W + todayX * dayW + dayW / 2}" y2="${H}" stroke="#e5484d" stroke-width="1.5"/>`);
      parts.push("</svg>");
      const path = await api.saveFileDialog(t("plan.export"), `kero-timeline-${today}.svg`);
      if (path) await api.saveTextFile(path, parts.join("\n"));
    } catch (e) {
      setError(errorText(e));
    }
  };

  // ---------------------------------------------------------------- render

  const bar = (it: PlanItem) => {
    const live = drag?.key === it.key ? { start: drag.start, end: drag.end } : null;
    const sp = live ? [live.start, live.end] : span(it);
    if (!sp) return <span className="tl-empty-hint">{t("plan.dragToPlan")}</span>;
    const [a, b] = sp;
    if (b < from || a > to) {
      return (
        <button className={`tl-off ${a > to ? "right" : "left"}`} onClick={() => setFrom(startFor(zoom, a))} title={`${a} → ${b}`}>
          {a > to ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
        </button>
      );
    }
    const x = Math.max(0, daysBetween(from, a)) * dayW;
    const x2 = (Math.min(days - 1, daysBetween(from, b)) + 1) * dayW;
    const milestone = !it.start && !!it.end && !live;
    const cls = `tl-bar ${it.state} ${it.failed ? "failed" : ""} ${isOverdue(it, today) ? "overdue" : ""} ${milestone ? "milestone" : ""} ${live ? "dragging" : ""}`;
    if (milestone) {
      return (
        <span className={cls} style={{ left: x + dayW / 2 - 7, ["--c" as string]: color(it.projectId) }} title={`${it.title} · ${it.end}`} onPointerDown={(e) => begin(e, it, "move")} />
      );
    }
    return (
      <span className={cls} style={{ left: x + 1, width: Math.max(dayW - 2, x2 - x - 2), ["--c" as string]: color(it.projectId) }} title={`${it.title} · ${a}${b !== a ? ` → ${b}` : ""}`} onPointerDown={(e) => begin(e, it, "move")}>
        <i className="tl-handle l" onPointerDown={(e) => begin(e, it, "start")} />
        {it.state === "done" && <Check size={11} />}
        {zoom === "day" && x2 - x > 60 && <em>{it.title}</em>}
        <i className="tl-handle r" onPointerDown={(e) => begin(e, it, "end")} />
      </span>
    );
  };

  return (
    <div className="tl">
      <div className="tl-toolbar">
        <div className="seg small fit">
          {(["day", "week", "month"] as Zoom[]).map((z) => (
            <button key={z} className={zoom === z ? "on" : ""} onClick={() => setZoom(z)}>
              {t(`plan.zoom.${z}` as TKey)}
            </button>
          ))}
        </div>
        <button className="icon-btn" onClick={() => setFrom(addDays(from, -STEP[zoom]))} title={t("plan.earlier")}>
          <ChevronLeft size={15} />
        </button>
        <button className="btn small" onClick={() => setFrom(startFor(zoom, today))}>
          {t("plan.today")}
        </button>
        <button className="icon-btn" onClick={() => setFrom(addDays(from, STEP[zoom]))} title={t("plan.later")}>
          <ChevronRight size={15} />
        </button>
        <span className="muted small tl-range">
          {from} → {to}
        </span>
        <span className="grow" />
        <span className="muted small">{t("plan.tlHint")}</span>
        <button className="icon-btn" onClick={() => void exportSvg()} title={t("plan.export")}>
          <Download size={15} />
        </button>
      </div>
      {error && <div className="banner error pre">{error}</div>}
      <div className="tl-scroll" ref={scrollRef}>
        <div className="tl-grid" style={{ width: LABEL_W + width }}>
          <div className="tl-head">
            <div className="tl-corner" />
            <div className="tl-scale" style={{ width }}>
              {scale.top.map((c) => (
                <span key={`t${c.x}`} className="tl-top" style={{ left: c.x, width: c.w }}>
                  {c.label}
                </span>
              ))}
              {scale.bottom.map((c) => (
                <span key={`b${c.x}`} className={`tl-cell ${c.weekend ? "weekend" : ""} ${c.today ? "today" : ""}`} style={{ left: c.x, width: c.w }}>
                  {c.label}
                </span>
              ))}
            </div>
          </div>
          <div className="tl-body">
            <div className="tl-shade" style={{ left: LABEL_W, width }}>
              {weekends.map((x) => (
                <i key={x} style={{ left: x, width: dayW }} />
              ))}
              {todayX >= 0 && todayX < days && <b className="tl-now" style={{ left: todayX * dayW + dayW / 2 }} />}
            </div>
            {milestones.some((m) => inView(m.day)) && (
              <div className="tl-row tl-ms-row">
                <div className="tl-label muted small">{t("plan.milestones")}</div>
                <div className="tl-track" style={{ width }}>
                  {milestones
                    .filter((m) => inView(m.day) && (grouped || !m.projectId || m.projectId === projects[0]?.id))
                    .map((m) => (
                      <span key={`${m.day}${m.title}`} className="tl-ms" style={{ left: daysBetween(from, m.day) * dayW + dayW / 2 - 6 }} title={`${m.day} · ${m.title}`} />
                    ))}
                </div>
              </div>
            )}
            {groups.map((g) => {
              const key = g.project?.id ?? "-";
              const shut = collapsed.has(key);
              return (
                <div key={key} className="tl-group">
                  {grouped && g.project && (
                    <div className="tl-row tl-group-row">
                      <button
                        className="tl-label"
                        onClick={() =>
                          setCollapsed((s) => {
                            const n = new Set(s);
                            if (n.has(key)) n.delete(key);
                            else n.add(key);
                            return n;
                          })
                        }
                      >
                        {shut ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                        <i className="acct-dot" style={{ background: g.project.color }} />
                        <b>{g.project.name}</b>
                        <em className="muted small">{g.items.length}</em>
                      </button>
                      <div className="tl-track" style={{ width }} />
                    </div>
                  )}
                  {!shut &&
                    g.items.map((it) => (
                      <div key={it.key} className={`tl-row ${it.state}`}>
                        <button className="tl-label" onClick={() => onOpen(it)} title={it.title}>
                          {it.kind === "task" ? <CheckSquare size={13} /> : <FlaskConical size={13} />}
                          <span className="ellipsis">{it.title || t("nb.untitled")}</span>
                        </button>
                        <div className="tl-track" style={{ width }} onPointerDown={(e) => !span(it) && begin(e, it, "create")}>
                          {bar(it)}
                        </div>
                      </div>
                    ))}
                </div>
              );
            })}
            {groups.length === 0 && <p className="muted tl-none">{t("plan.empty")}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
