import { addDays, addMonths, isSameDay, isSameMonth, startOfMonth, startOfISOWeek } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ymd } from "../lib/dates";
import { useI18n } from "../i18n";
import type { Marks } from "../lib/marks";

interface Props {
  month: Date;
  selected: Date;
  marked: Set<string>;
  onSelect: (d: Date) => void;
  onMonthChange: (d: Date) => void;
  highlightWeek?: boolean;
  /** Emoji marks for special days. */
  marks?: Marks;
}

export function MiniCalendar({ month, selected, marked, onSelect, onMonthChange, highlightWeek, marks }: Props) {
  const { t, fmt } = useI18n();
  const start = startOfISOWeek(startOfMonth(month));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const today = new Date();
  const selWeekStart = startOfISOWeek(selected);

  return (
    <div className="mini-cal">
      <div className="mini-cal-head">
        <button className="icon-btn" onClick={() => onMonthChange(addMonths(month, -1))} title={t("cal.prevMonth")}>
          <ChevronLeft size={16} />
        </button>
        <span className="mini-cal-title">{fmt.month(month)}</span>
        <button className="icon-btn" onClick={() => onMonthChange(addMonths(month, 1))} title={t("cal.nextMonth")}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="mini-cal-grid">
        {fmt.weekHeaders.map((h, i) => (
          <div key={i} className="mini-cal-dow">
            {h}
          </div>
        ))}
        {days.map((d) => {
          const key = ymd(d);
          const inWeek = highlightWeek && isSameDay(startOfISOWeek(d), selWeekStart);
          const cls = [
            "mini-cal-day",
            isSameMonth(d, month) ? "" : "muted",
            isSameDay(d, today) ? "today" : "",
            !highlightWeek && isSameDay(d, selected) ? "selected" : "",
            inWeek ? "in-week" : "",
          ].join(" ");
          const mark = marks?.[key];
          return (
            <button key={key} className={`${cls} ${mark ? "has-mark" : ""}`} onClick={() => onSelect(d)} title={mark ? `${mark.emoji} ${mark.label}`.trim() : undefined}>
              <span>{d.getDate()}</span>
              {mark ? <em className="mc-emoji">{mark.emoji}</em> : marked.has(key) && <i className="dot" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
