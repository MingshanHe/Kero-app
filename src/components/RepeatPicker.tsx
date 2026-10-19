// "Repeat" for a new event: none / daily / weekly (which days) / monthly (the 20th, the 3rd
// Wednesday, the last day) / yearly, every N, until a date or N times, with the rule in words and
// the next few dates.
import { format } from "date-fns";
import { useI18n, type TKey } from "../i18n";
import { describeRepeat, firstOccurrence, nthOfMonth, occurrences, type Freq, type MonthlyMode, type Repeat, type RepeatEnd } from "../lib/rrule";
import { DateField } from "./DateField";

const FREQS: (Freq | "")[] = ["", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"];
const ymd = (d: Date) => format(d, "yyyy-MM-dd");

export function useRepeatText() {
  const { t, locale, fmt } = useI18n();
  const weekday = (d: number) => format(new Date(2026, 0, 4 + d), "EEE", { locale });
  const tt = (k: string, v?: Record<string, string | number>) => t(k as TKey, v);
  return (r: Repeat, start: Date) => describeRepeat(r, start, tt, weekday, (d) => fmt.monthDay(d) + (d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ""));
}

export function RepeatPicker({ value, start, onChange, compact }: { value: Repeat; start: Date; onChange: (r: Repeat) => void; compact?: boolean }) {
  const { t, locale, fmt } = useI18n();
  const text = useRepeatText();
  const set = (p: Partial<Repeat>) => onChange({ ...value, ...p });
  const weekdayShort = (d: number) => format(new Date(2026, 0, 4 + d), "EEEEEE", { locale });
  const weekday = (d: number) => format(new Date(2026, 0, 4 + d), "EEE", { locale });
  const first = firstOccurrence(value, start);
  const moved = value.freq && ymd(first) !== ymd(start);
  const next = value.freq ? occurrences(value, start, 4) : [];
  const unit: Record<Freq, TKey> = { DAILY: "rep.unit.day", WEEKLY: "rep.unit.week", MONTHLY: "rep.unit.month", YEARLY: "rep.unit.year" };
  const nth = nthOfMonth(start);

  return (
    <div className={`repeat-picker ${compact ? "compact" : ""}`}>
      <div className="repeat-row">
        <select value={value.freq} onChange={(e) => set({ freq: e.target.value as Freq | "", byDay: value.byDay.length ? value.byDay : [start.getDay()] })}>
          {FREQS.map((f) => (
            <option key={f || "none"} value={f}>
              {t((f ? `rep.freq.${f}` : "rep.none") as TKey)}
            </option>
          ))}
        </select>
        {value.freq && (
          <label className="repeat-every">
            {t("rep.every")}
            <input type="number" min={1} max={99} value={value.interval} onChange={(e) => set({ interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} />
            {t(unit[value.freq])}
          </label>
        )}
      </div>
      {value.freq === "WEEKLY" && (
        <div className="repeat-days">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button
              type="button"
              key={d}
              className={`chip ${value.byDay.includes(d) ? "on" : ""}`}
              title={weekday(d)}
              onClick={() => {
                const has = value.byDay.includes(d);
                const byDay = has ? value.byDay.filter((x) => x !== d) : [...value.byDay, d];
                set({ byDay: byDay.length ? byDay : [d] });
              }}
            >
              {weekdayShort(d)}
            </button>
          ))}
        </div>
      )}
      {value.freq === "MONTHLY" && (
        <div className="repeat-row">
          <select value={value.monthly} onChange={(e) => set({ monthly: e.target.value as MonthlyMode })}>
            <option value="date">{t("rep.d.monthDay", { n: start.getDate() })}</option>
            <option value="nth">{nth === -1 ? t("rep.d.lastWeekday", { day: weekday(start.getDay()) }) : t("rep.d.nthWeekday", { n: nth, day: weekday(start.getDay()) })}</option>
            <option value="last">{t("rep.d.lastDay")}</option>
          </select>
        </div>
      )}
      {value.freq && (
        <div className="repeat-row">
          <select value={value.end} onChange={(e) => set({ end: e.target.value as RepeatEnd, until: value.until || ymd(new Date(start.getFullYear(), start.getMonth() + 3, start.getDate())) })}>
            <option value="never">{t("rep.end.never")}</option>
            <option value="until">{t("rep.end.until")}</option>
            <option value="count">{t("rep.end.count")}</option>
          </select>
          {value.end === "until" && <DateField value={value.until} clearable={false} min={ymd(start)} onChange={(until) => set({ until })} />}
          {value.end === "count" && (
            <label className="repeat-every">
              <input type="number" min={1} max={999} value={value.count} onChange={(e) => set({ count: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />
              {t("rep.times")}
            </label>
          )}
        </div>
      )}
      {value.freq && (
        <p className="muted small repeat-summary">
          🔁 {text(value, start)}
          {next.length > 0 && <span className="repeat-next"> · {next.map((d) => fmt.monthDay(d)).join(t("rep.listSep"))}{value.end !== "count" || value.count > 4 ? "…" : ""}</span>}
          {moved && <span className="repeat-moved"> {t("rep.firstMoved", { date: fmt.monthDay(first) })}</span>}
        </p>
      )}
    </div>
  );
}
