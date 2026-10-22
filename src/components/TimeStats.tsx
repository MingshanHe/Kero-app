// Calendar time by category: the picker on an event, the bars in the journal / weekly / review,
// and the dialog that manages categories, calendar defaults and keyword rules.
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { format } from "date-fns";
import type { CalEvent, CalendarInfo } from "../lib/types";
import { useI18n, type TKey } from "../i18n";
import {
  CATEGORY_COLORS,
  catColor,
  categoryOf,
  eventKey,
  fmtMinutes,
  fmtShort,
  plannedMinutes,
  seriesKey,
  stateOf,
  type EventMark,
  type Marks,
  type TimeCategory,
  type TimeSettings,
  type TimeTotals,
} from "../lib/timeStats";

export function catInfo(settings: TimeSettings, id: string, t: (k: TKey) => string): { name: string; color: string; emoji?: string } {
  const c = settings.categories.find((x) => x.id === id);
  return c ? { name: c.name, color: catColor(c.color), emoji: c.emoji } : { name: t("time.uncategorised"), color: catColor(undefined) };
}

/** The categories as a row of coloured chips; clicking the chosen one again clears it. */
export function CategoryChips({ value, settings, onChange }: { value: string; settings: TimeSettings; onChange: (id: string) => void }) {
  return (
    <div className="cat-chips">
      {settings.categories.map((c) => (
        <button
          type="button"
          key={c.id}
          className={`cat-chip ${value === c.id ? "on" : ""}`}
          style={{ ["--cat" as string]: catColor(c.color) }}
          onClick={() => onChange(value === c.id ? "" : c.id)}
        >
          <i />
          {c.emoji ? `${c.emoji} ` : ""}
          {c.name}
        </button>
      ))}
    </div>
  );
}

export function CategorySelect({
  value,
  settings,
  onChange,
  className = "",
  title,
}: {
  value: string;
  settings: TimeSettings;
  onChange: (id: string) => void;
  className?: string;
  title?: string;
}) {
  const { t } = useI18n();
  return (
    <select className={`cat-select ${className}`} value={value} onChange={(e) => onChange(e.target.value)} title={title}>
      <option value="">{t("time.uncategorised")}</option>
      {settings.categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.emoji ? `${c.emoji} ` : ""}
          {c.name}
        </option>
      ))}
    </select>
  );
}

/** Category, done state and actual time of one event (in the event dialog). */
export function EventMarkEditor({
  ev,
  settings,
  marks,
  onMark,
  onSeries,
}: {
  ev: CalEvent;
  settings: TimeSettings;
  marks: Marks;
  onMark: (ev: CalEvent, patch: Partial<EventMark> | null) => void;
  onSeries: (ev: CalEvent, cat: string) => void;
}) {
  const { t } = useI18n();
  const cat = categoryOf(ev, settings, marks);
  const mark = marks[eventKey(ev)] ?? {};
  const st = stateOf(ev, settings, marks);
  const sk = seriesKey(ev);
  const inSeries = !!sk && !!settings.series[sk];
  const planned = plannedMinutes(ev);

  const setCat = (id: string) => {
    if (inSeries) {
      onSeries(ev, id);
      if (mark.cat) onMark(ev, { cat: undefined });
    } else onMark(ev, { cat: id || "-" });
  };

  return (
    <div className="ev-mark">
      <div className="ev-mark-row">
        <span className="ev-mark-label">{t("time.category")}</span>
        <i className="cat-dot" style={{ background: catInfo(settings, cat.id, t).color }} />
        <CategorySelect value={cat.id} settings={settings} onChange={setCat} />
        {cat.source && cat.source !== "event" && <em className="muted small">{t(`time.from.${cat.source}` as TKey)}</em>}
      </div>
      {sk && (
        <label className="ev-mark-row ev-mark-check">
          <span className="ev-mark-label" />
          <input
            type="checkbox"
            checked={inSeries}
            onChange={(e) => {
              if (e.target.checked) {
                onSeries(ev, cat.id);
                if (mark.cat) onMark(ev, { cat: undefined });
              } else onSeries(ev, "");
            }}
          />
          {t("time.wholeSeries")}
        </label>
      )}
      <div className="ev-mark-row">
        <span className="ev-mark-label">{t("time.status")}</span>
        <div className="segmented small-seg">
          <button className={st === "done" ? "on" : ""} onClick={() => onMark(ev, { done: true })}>
            ✓ {t("time.state.done")}
          </button>
          <button className={st === "skipped" ? "on" : ""} onClick={() => onMark(ev, { done: false })}>
            ✕ {t("time.state.skipped")}
          </button>
          <button className={st === "pending" || st === "upcoming" ? "on" : ""} onClick={() => onMark(ev, { done: undefined, minutes: undefined })}>
            {t(st === "upcoming" ? "time.state.upcoming" : "time.state.pending")}
          </button>
        </div>
      </div>
      {st === "done" && (
        <div className="ev-mark-row">
          <span className="ev-mark-label">{t("time.actual")}</span>
          <input
            type="number"
            className="ev-mark-minutes"
            min={0}
            step={5}
            value={mark.minutes ?? ""}
            placeholder={String(planned)}
            onChange={(e) => onMark(ev, { minutes: e.target.value === "" ? undefined : Math.max(0, Math.round(Number(e.target.value))) })}
          />
          <span className="muted small">
            {t("time.minutesUnit")}
            {!ev.allDay && ` · ${t("time.plannedIs", { m: fmtMinutes(planned) })}`}
          </span>
        </div>
      )}
    </div>
  );
}

/** One bar per category (done time), longest first, with the minutes written next to it. */
export function TimeBars({ tt, settings, compact = false }: { tt: TimeTotals; settings: TimeSettings; compact?: boolean }) {
  const { t } = useI18n();
  const rows = [...tt.byCat.entries()].filter(([, m]) => m > 0).sort((a, b) => b[1] - a[1]);
  const max = rows[0]?.[1] ?? 0;
  if (!rows.length) return <p className="muted small">{t("time.nothingDone")}</p>;
  return (
    <div className={`ts-bars ${compact ? "compact" : ""}`}>
      {rows.map(([id, min]) => {
        const c = catInfo(settings, id, t);
        const pct = tt.done ? Math.round((min / tt.done) * 100) : 0;
        return (
          <div key={id || "-"} className="ts-bar-row" title={`${c.name} · ${fmtMinutes(min)} · ${pct}%`}>
            <span className="ts-bar-name">
              <i className="cat-dot" style={{ background: c.color }} />
              {c.emoji ? `${c.emoji} ` : ""}
              {c.name}
            </span>
            <span className="ts-bar-track">
              <span className="ts-bar-fill" style={{ width: `${Math.max(2, (min / max) * 100)}%`, background: c.color }} />
            </span>
            <span className="ts-bar-val">
              {fmtMinutes(min)} <em>{pct}%</em>
            </span>
          </div>
        );
      })}
    </div>
  );
}

export interface StackCol {
  key: string;
  label: string;
  /** Tooltip prefix ("Oct 14", "Week 41"). */
  title: string;
  byCat: Map<string, number> | undefined;
}

/** Stacked columns of category time: days of a week, weeks of a month, months of a year. */
export function StackColumns({ cols, settings }: { cols: StackCol[]; settings: TimeSettings }) {
  const { t } = useI18n();
  const order = settings.categories.map((c) => c.id).concat("");
  const sum = (m?: Map<string, number>) => [...(m?.values() ?? [])].reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...cols.map((c) => sum(c.byCat)));
  return (
    <div className="ts-stacks" style={{ gridTemplateColumns: `repeat(${cols.length}, 1fr)` }}>
      {cols.map((col) => {
        const total = sum(col.byCat);
        return (
          <div key={col.key} className="ts-stack-col" title={`${col.title} · ${fmtMinutes(total)}`}>
            <div className="ts-stack" style={{ height: `${(total / max) * 100}%` }}>
              {order
                .filter((id) => (col.byCat?.get(id) ?? 0) > 0)
                .map((id) => {
                  const c = catInfo(settings, id, t);
                  const v = col.byCat!.get(id)!;
                  return <span key={id || "-"} style={{ flexGrow: v, background: c.color }} title={`${col.title} · ${c.name} · ${fmtMinutes(v)}`} />;
                })}
            </div>
            <div className="ts-stack-label">{col.label}</div>
            <div className="ts-stack-total">{total ? fmtShort(total) : ""}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Each day of a week as a stacked column. */
export function DayStacks({ days, tt, settings }: { days: Date[]; tt: TimeTotals; settings: TimeSettings }) {
  const { fmt } = useI18n();
  return (
    <StackColumns
      settings={settings}
      cols={days.map((d) => {
        const key = format(d, "yyyy-MM-dd");
        return { key, label: fmt.weekdayShort(d), title: fmt.monthDay(d), byCat: tt.byDay.get(key) };
      })}
    />
  );
}

/** Add days' category time into buckets (weeks of a month, months of a year). */
export function bucketDays(tt: TimeTotals, bucketOf: (day: string) => string): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const [day, m] of tt.byDay) {
    const b = bucketOf(day);
    const acc = out.get(b) ?? new Map<string, number>();
    for (const [cat, v] of m) acc.set(cat, (acc.get(cat) ?? 0) + v);
    out.set(b, acc);
  }
  return out;
}

/** Categories, per-calendar defaults, keyword rules. */
export function CategoryManager({
  settings,
  calendars,
  onSave,
  onClose,
}: {
  settings: TimeSettings;
  calendars: CalendarInfo[];
  onSave: (s: TimeSettings) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [d, setD] = useState<TimeSettings>(settings);
  const setCat = (i: number, p: Partial<TimeCategory>) => setD({ ...d, categories: d.categories.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const move = (i: number, dir: -1 | 1) => {
    const list = [...d.categories];
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setD({ ...d, categories: list });
  };
  const addCat = () => {
    const used = new Set(d.categories.map((c) => c.color.toLowerCase()));
    const color = CATEGORY_COLORS.find((c) => !used.has(c)) ?? CATEGORY_COLORS[d.categories.length % CATEGORY_COLORS.length];
    setD({ ...d, categories: [...d.categories, { id: `c${Date.now().toString(36)}`, name: "", color, emoji: "" }] });
  };
  const removeCat = (id: string) =>
    setD({
      ...d,
      categories: d.categories.filter((c) => c.id !== id),
      rules: d.rules.filter((r) => r.category !== id),
      calendarDefaults: Object.fromEntries(Object.entries(d.calendarDefaults).filter(([, v]) => v !== id)),
    });

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal wide cat-manager" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h2>{t("time.manage")}</h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="muted small">{t("time.manageHint")}</p>

        <h3 className="cat-h">{t("time.categories")}</h3>
        <div className="cat-list">
          {d.categories.map((c, i) => (
            <div className="cat-edit" key={c.id}>
              <input className="cat-emoji" value={c.emoji ?? ""} maxLength={4} placeholder="🙂" onChange={(e) => setCat(i, { emoji: e.target.value })} />
              <input className="cat-name" value={c.name} placeholder={t("time.categoryName")} onChange={(e) => setCat(i, { name: e.target.value })} />
              <span className="cat-swatches">
                {CATEGORY_COLORS.map((col) => (
                  <button key={col} className={`cat-swatch ${c.color.toLowerCase() === col ? "on" : ""}`} style={{ background: catColor(col) }} onClick={() => setCat(i, { color: col })} />
                ))}
                <input type="color" value={c.color} onChange={(e) => setCat(i, { color: e.target.value })} title={t("time.customColor")} />
              </span>
              <button className="icon-btn tiny" onClick={() => move(i, -1)} disabled={i === 0}>
                <ArrowUp size={12} />
              </button>
              <button className="icon-btn tiny" onClick={() => move(i, 1)} disabled={i === d.categories.length - 1}>
                <ArrowDown size={12} />
              </button>
              <button className="icon-btn tiny danger" title={t("common.delete")} onClick={() => removeCat(c.id)}>
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          <button className="btn small ghost" onClick={addCat}>
            <Plus size={13} /> {t("time.addCategory")}
          </button>
        </div>

        <h3 className="cat-h">{t("time.calendarDefaults")}</h3>
        <p className="muted small">{t("time.calendarDefaultsHint")}</p>
        <div className="cat-cal-list">
          {calendars.map((c) => {
            const key = `${c.account}|${c.id}`;
            return (
              <label key={key} className="cat-cal">
                <i className="cat-dot" style={{ background: c.color }} />
                <span className="grow" title={c.account}>
                  {c.summary}
                </span>
                <CategorySelect
                  value={d.calendarDefaults[key] ?? ""}
                  settings={d}
                  onChange={(id) => {
                    const next = { ...d.calendarDefaults };
                    if (id) next[key] = id;
                    else delete next[key];
                    setD({ ...d, calendarDefaults: next });
                  }}
                />
              </label>
            );
          })}
          {calendars.length === 0 && <p className="muted small">{t("time.noCalendars")}</p>}
        </div>

        <h3 className="cat-h">{t("time.rules")}</h3>
        <p className="muted small">{t("time.rulesHint")}</p>
        <div className="cat-rules">
          {d.rules.map((r, i) => (
            <div className="cat-rule" key={i}>
              <span className="muted small">{t("time.ruleIf")}</span>
              <input value={r.match} placeholder={t("time.rulePh")} onChange={(e) => setD({ ...d, rules: d.rules.map((x, j) => (j === i ? { ...x, match: e.target.value } : x)) })} />
              <span className="muted small">→</span>
              <CategorySelect value={r.category} settings={d} onChange={(id) => setD({ ...d, rules: d.rules.map((x, j) => (j === i ? { ...x, category: id } : x)) })} />
              <button className="icon-btn tiny danger" onClick={() => setD({ ...d, rules: d.rules.filter((_, j) => j !== i) })}>
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          <button className="btn small ghost" onClick={() => setD({ ...d, rules: [...d.rules, { match: "", category: d.categories[0]?.id ?? "" }] })}>
            <Plus size={13} /> {t("time.addRule")}
          </button>
        </div>

        <h3 className="cat-h">{t("time.allDayTitle")}</h3>
        <p className="muted small">{t("time.allDayHint")}</p>
        <div className="cat-cal-list">
          {d.categories.map((c, i) => (
            <label key={c.id} className="cat-cal">
              <i className="cat-dot" style={{ background: catColor(c.color) }} />
              <span className="grow">
                {c.emoji ? `${c.emoji} ` : ""}
                {c.name || t("time.categoryName")}
              </span>
              <select value={c.allDayHours ?? 0} onChange={(e) => setCat(i, { allDayHours: Number(e.target.value) || undefined })}>
                <option value={0}>{t("time.allDayOff")}</option>
                {[2, 4, 6, 8].map((h) => (
                  <option key={h} value={h}>
                    {t("time.allDayHours", { h })}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>

        <label className="cat-auto">
          <input type="checkbox" checked={d.autoDone} onChange={(e) => setD({ ...d, autoDone: e.target.checked })} />
          <span>
            {t("time.autoDone")}
            <em className="muted small"> — {t("time.autoDoneHint")}</em>
          </span>
        </label>

        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              onSave({ ...d, categories: d.categories.map((c) => ({ ...c, name: c.name.trim() || t("time.untitled") })), rules: d.rules.filter((r) => r.match.trim() && r.category) });
              onClose();
            }}
          >
            {t("common.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
