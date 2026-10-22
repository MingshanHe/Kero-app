// The calendar's summary (v0.18): what's coming, grouped by how soon — overdue (not ticked), today,
// this week, this month, later (up to a year) — with "in N days", plus the events without a time
// yet, which can be given a time from here.
import { useEffect, useMemo, useState } from "react";
import { addDays, differenceInCalendarDays, startOfDay } from "date-fns";
import { CalendarPlus, Check, ChevronDown, ChevronRight, Loader2, MapPin, Plus, Repeat2, Trash2 } from "lucide-react";
import { api, errorText } from "../lib/api";
import { hm, parseEventTime } from "../lib/dates";
import { useI18n, type TKey } from "../i18n";
import type { CalEvent } from "../lib/types";
import { categoryOf, monthsBetween, stateOf, useTimeData } from "../lib/timeStats";
import { catInfo, CategorySelect } from "../components/TimeStats";
import { withDeadlineEvents } from "../lib/watch";
import type { useUndated, UndatedItem } from "../lib/undated";

type GroupId = "overdue" | "today" | "week" | "month" | "later" | "undated";
const GROUPS: GroupId[] = ["overdue", "today", "week", "month", "later", "undated"];
const OPEN_KEY = "kero.cal.sumOpen";
const DEFAULT_OPEN: GroupId[] = ["today", "week", "undated"];

function readOpen(): Set<GroupId> {
  try {
    const v = JSON.parse(localStorage.getItem(OPEN_KEY) || "null");
    if (Array.isArray(v)) return new Set(v.filter((x): x is GroupId => GROUPS.includes(x)));
  } catch {
    /* ignore */
  }
  return new Set(DEFAULT_OPEN);
}

/** Which group an event belongs to (null = past and done, not shown). */
export function groupOf(ev: CalEvent, now: Date, pending: boolean): GroupId | null {
  const s = parseEventTime(ev.start);
  const e = parseEventTime(ev.end);
  if (e <= now) return pending ? "overdue" : null;
  const d = s <= now ? 0 : differenceInCalendarDays(startOfDay(s), startOfDay(now));
  if (d <= 0) return "today";
  if (d <= 7) return "week";
  if (d <= 30) return "month";
  return "later";
}

/** "in 3 days", "tomorrow", "in 2 h", "now", "3 days ago". */
export function leftLabel(ev: CalEvent, now: Date, t: (k: TKey, v?: Record<string, string | number>) => string): string {
  const s = parseEventTime(ev.start);
  const e = parseEventTime(ev.end);
  if (s <= now && e > now) return t("sum.ongoing");
  if (e <= now) {
    const d = differenceInCalendarDays(startOfDay(now), startOfDay(s));
    return d <= 0 ? t("sum.earlierToday") : t("sum.overdue", { n: d });
  }
  const d = differenceInCalendarDays(startOfDay(s), startOfDay(now));
  if (d === 0) {
    if (ev.allDay) return t("sum.today");
    const min = Math.round((s.getTime() - now.getTime()) / 60000);
    return min >= 60 ? t("sum.inHours", { n: Math.round(min / 60) }) : t("sum.inMinutes", { n: Math.max(1, min) });
  }
  if (d === 1) return t("sum.tomorrow");
  return t("sum.inDays", { n: d });
}

export function CalendarSummary({
  reloadKey,
  onEvent,
  undated,
  canSchedule,
  onSchedule,
}: {
  reloadKey: number;
  onEvent: (ev: CalEvent) => void;
  undated: ReturnType<typeof useUndated>;
  canSchedule: boolean;
  onSchedule: (item: UndatedItem) => void;
}) {
  const { t, fmt } = useI18n();
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<GroupId>>(readOpen);
  const [filter, setFilter] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", cat: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const range = useMemo(() => {
    const today = startOfDay(new Date());
    return { from: addDays(today, -30), to: addDays(today, 366) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);
  const time = useTimeData(t, monthsBetween(range.from, range.to));

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .calendarEvents(range.from.toISOString(), range.to.toISOString())
      .then((ev) => withDeadlineEvents(ev, range.from, range.to, (k) => t(`watch.kind.${k}` as TKey), t("sub.deadlineEvent")))
      .then((ev) => alive && setEvents([...ev].sort((a, b) => parseEventTime(a.start).getTime() - parseEventTime(b.start).getTime())))
      .catch((e) => alive && (setError(errorText(e)), setEvents([])));
    return () => {
      alive = false;
    };
  }, [range, t]);

  const toggle = (g: GroupId) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });

  const catOf = (ev: CalEvent) => categoryOf(ev, time.settings, time.marks).id;
  const passes = (cat: string) => filter === null || cat === filter;

  // Events into groups; a repeating series shows only its next (or latest overdue) occurrence.
  const groups = useMemo(() => {
    const now = new Date();
    const out: Record<GroupId, CalEvent[]> = { overdue: [], today: [], week: [], month: [], later: [], undated: [] };
    const seen = new Set<string>();
    const overdueSeries = new Map<string, number>();
    for (const ev of events ?? []) {
      if (!passes(catOf(ev))) continue;
      const pending = stateOf(ev, time.settings, time.marks, now) === "pending";
      const g = groupOf(ev, now, pending);
      if (!g) continue;
      const series = ev.recurringEventId ? `${ev.account}|${ev.calendarId}|${ev.recurringEventId}` : "";
      if (g === "overdue") {
        // Keep the latest missed one of a series.
        if (series && overdueSeries.has(series)) out.overdue.splice(overdueSeries.get(series)!, 1, ev);
        else {
          if (series) overdueSeries.set(series, out.overdue.length);
          out.overdue.push(ev);
        }
        continue;
      }
      if (series) {
        if (seen.has(series)) continue;
        seen.add(series);
      }
      out[g].push(ev);
    }
    out.overdue.reverse();
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, time.settings, time.marks, filter]);

  const items = undated.items.filter((x) => passes(x.cat ?? ""));
  const todo = items.filter((x) => !x.done);
  const done = items.filter((x) => x.done);
  const counts: Record<GroupId, number> = { ...Object.fromEntries(GROUPS.map((g) => [g, groups[g].length])), undated: todo.length } as Record<GroupId, number>;
  const now = new Date();

  const add = async () => {
    if (!draft.title.trim()) return;
    await undated.add({ title: draft.title.trim(), cat: draft.cat || undefined });
    setDraft({ title: "", cat: draft.cat });
  };

  const when = (ev: CalEvent) => {
    const s = parseEventTime(ev.start);
    const e = parseEventTime(ev.end);
    const days = ev.allDay ? differenceInCalendarDays(startOfDay(e), startOfDay(s)) : 1;
    const date = `${fmt.monthDay(s)} ${fmt.weekdayShort(s)}`;
    if (ev.allDay) return days > 1 ? `${date} · ${t("cal.nDays", { n: days })}` : `${date} · ${t("cal.allDay")}`;
    return `${date} ${hm(s)}–${hm(e)}`;
  };

  return (
    <div className="cal-summary">
      <div className="sum-filters">
        <button className={`chip ${filter === null ? "on" : ""}`} onClick={() => setFilter(null)}>
          {t("sum.all")}
        </button>
        {time.settings.categories.map((c) => (
          <button key={c.id} className={`chip ${filter === c.id ? "on" : ""}`} onClick={() => setFilter(filter === c.id ? null : c.id)}>
            <i className="cat-dot" style={{ background: catInfo(time.settings, c.id, t).color }} /> {c.emoji ? `${c.emoji} ` : ""}
            {c.name}
          </button>
        ))}
        <button className={`chip ${filter === "" ? "on" : ""}`} onClick={() => setFilter(filter === "" ? null : "")}>
          {t("time.uncategorised")}
        </button>
        <span className="spacer" />
        {!events && <Loader2 size={14} className="spin muted" />}
      </div>
      {error && <div className="banner error">{error}</div>}
      <div className="sum-groups">
        {GROUPS.filter((g) => g !== "overdue" || counts.overdue > 0).map((g) => (
          <section key={g} className={`sum-group ${g}`}>
            <button className="sum-group-head" onClick={() => toggle(g)}>
              {open.has(g) ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              <strong>{t(`sum.g.${g}` as TKey)}</strong>
              <em>{counts[g]}</em>
              <span className="muted small">{t(`sum.gh.${g}` as TKey)}</span>
            </button>
            {open.has(g) && g !== "undated" && (
              <ul className="sum-list">
                {groups[g].length === 0 && <li className="muted small sum-empty">{events ? t("sum.none") : t("common.loading")}</li>}
                {groups[g].map((ev) => {
                  const cat = catOf(ev);
                  const info = cat ? catInfo(time.settings, cat, t) : null;
                  return (
                    <li key={`${ev.account}|${ev.calendarId}|${ev.id}`}>
                      <button className="sum-item" onClick={() => onEvent(ev)}>
                        <i className="cat-dot" style={{ background: info?.color ?? ev.color }} />
                        <span className="sum-title">
                          {ev.title || t("sum.noTitle")}
                          {ev.recurringEventId && <Repeat2 size={12} className="muted" />}
                        </span>
                        <span className="sum-when muted small">{when(ev)}</span>
                        <span className={`sum-left ${g}`}>{leftLabel(ev, now, t)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {open.has(g) && g === "undated" && (
              <div className="sum-undated">
                <form
                  className="sum-add"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void add();
                  }}
                >
                  <Plus size={14} className="muted" />
                  <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder={t("sum.addPh")} />
                  {time.settings.categories.length > 0 && <CategorySelect value={draft.cat} settings={time.settings} onChange={(cat) => setDraft({ ...draft, cat })} />}
                  <button className="btn small" type="submit" disabled={!draft.title.trim()}>
                    {t("sum.add")}
                  </button>
                </form>
                <ul className="sum-list">
                  {todo.length === 0 && <li className="muted small sum-empty">{t("sum.undatedEmpty")}</li>}
                  {todo.map((x) => {
                    const info = x.cat ? catInfo(time.settings, x.cat, t) : null;
                    const age = differenceInCalendarDays(startOfDay(now), startOfDay(new Date(x.createdAt)));
                    return (
                      <li key={x.id} className="sum-undated-item">
                        <button className="sum-check" title={t("sum.markDone")} onClick={() => void undated.patch(x.id, { done: true, doneAt: new Date().toISOString() })}>
                          <Check size={12} />
                        </button>
                        <i className="cat-dot" style={{ background: info?.color ?? "var(--border-strong)" }} />
                        {editing === x.id ? (
                          <input
                            className="sum-edit"
                            autoFocus
                            defaultValue={x.title}
                            onBlur={(e) => {
                              setEditing(null);
                              if (e.target.value.trim() && e.target.value.trim() !== x.title) void undated.patch(x.id, { title: e.target.value.trim() });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                              if (e.key === "Escape") setEditing(null);
                            }}
                          />
                        ) : (
                          <span className="sum-title" onDoubleClick={() => setEditing(x.id)} title={t("sum.editHint")}>
                            {x.title}
                            {x.location && (
                              <em className="muted small">
                                <MapPin size={11} /> {x.location}
                              </em>
                            )}
                          </span>
                        )}
                        {time.settings.categories.length > 0 && (
                          <CategorySelect className="sum-cat" value={x.cat ?? ""} settings={time.settings} onChange={(cat) => void undated.patch(x.id, { cat: cat || undefined })} />
                        )}
                        <span className="muted small sum-age">{age <= 0 ? t("sum.addedToday") : t("sum.addedAgo", { n: age })}</span>
                        <button className="btn small" disabled={!canSchedule} onClick={() => onSchedule(x)} title={t("sum.scheduleHint")}>
                          <CalendarPlus size={13} /> {t("sum.schedule")}
                        </button>
                        <button className="icon-btn tiny danger" title={t("common.delete")} onClick={() => void undated.remove(x.id)}>
                          <Trash2 size={12} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {done.length > 0 && (
                  <div className="sum-done">
                    <button className="link small" onClick={() => setShowDone((v) => !v)}>
                      {showDone ? <ChevronDown size={12} /> : <ChevronRight size={12} />} {t("sum.doneN", { n: done.length })}
                    </button>
                    {showDone && (
                      <>
                        <ul className="sum-list">
                          {done.map((x) => (
                            <li key={x.id} className="sum-undated-item done">
                              <button className="sum-check on" title={t("sum.markUndone")} onClick={() => void undated.patch(x.id, { done: false, doneAt: undefined })}>
                                <Check size={12} />
                              </button>
                              <span className="sum-title">{x.title}</span>
                              <button className="icon-btn tiny danger" title={t("common.delete")} onClick={() => void undated.remove(x.id)}>
                                <Trash2 size={12} />
                              </button>
                            </li>
                          ))}
                        </ul>
                        <button className="btn tiny ghost" onClick={() => void undated.write(undated.items.filter((x) => !x.done))}>
                          {t("sum.clearDone")}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
