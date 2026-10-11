import { addDays, addMonths, format, isSameDay, isSameMonth, startOfMonth, startOfISOWeek } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ymd } from "../lib/dates";

interface Props {
  month: Date;
  selected: Date;
  marked: Set<string>;
  onSelect: (d: Date) => void;
  onMonthChange: (d: Date) => void;
  highlightWeek?: boolean;
}

const HEAD = ["一", "二", "三", "四", "五", "六", "日"];

export function MiniCalendar({ month, selected, marked, onSelect, onMonthChange, highlightWeek }: Props) {
  const start = startOfISOWeek(startOfMonth(month));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const today = new Date();
  const selWeekStart = startOfISOWeek(selected);

  return (
    <div className="mini-cal">
      <div className="mini-cal-head">
        <button className="icon-btn" onClick={() => onMonthChange(addMonths(month, -1))} title="上个月">
          <ChevronLeft size={16} />
        </button>
        <span className="mini-cal-title">{format(month, "yyyy年M月")}</span>
        <button className="icon-btn" onClick={() => onMonthChange(addMonths(month, 1))} title="下个月">
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="mini-cal-grid">
        {HEAD.map((h) => (
          <div key={h} className="mini-cal-dow">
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
          return (
            <button key={key} className={cls} onClick={() => onSelect(d)}>
              <span>{d.getDate()}</span>
              {marked.has(key) && <i className="dot" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
