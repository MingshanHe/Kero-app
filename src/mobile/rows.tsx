// Rows shared by Today and Plan: a calendar entry and something with a due date.
import { BookOpen, FileText, GraduationCap, LayoutList, Users, X, Check as CheckIcon } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { catColor, categoryOf, stateOf, type Marks, type TimeSettings } from "../lib/timeStats";
import { useM } from "./context";
import { dueInDays, type DayEntry, type DueItem, type DueKind } from "./data";
import { dueLabel } from "./widget";
import { Item, Tick } from "./ui";

export const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export const KIND_ICON: Record<DueKind, typeof FileText> = { submission: FileText, assignment: GraduationCap, card: LayoutList, action: Users };

export function DueRow({ item }: { item: DueItem }) {
  const { t } = useI18n();
  const { doneKeys, toggleDone } = useM();
  const done = !!doneKeys[item.key];
  const n = dueInDays(item);
  const overdue = n !== null && n < 0 && !done;
  return (
    <Item
      done={done}
      lead={
        item.kind === "submission" ? (
          <FileText size={20} style={{ color: item.color }} />
        ) : (
          <Tick done={done} onClick={() => void toggleDone(item)} label={t("m.todo.markDone")} />
        )
      }
      title={item.title}
      sub={item.sub || t(`m.kind.${item.kind}` as TKey)}
      trail={
        item.due ? (
          <span className={`k-item-value${overdue ? " late" : n === 0 ? " soon" : ""}`}>
            {dueLabel(t, n)}
            {item.time ? ` ${item.time}` : ""}
          </span>
        ) : undefined
      }
    />
  );
}

/** A timed or all-day item of a day (event or class), with done marks for events. */
export function EntryRow({ e, settings, marks, now, onOpen }: { e: DayEntry; settings: TimeSettings; marks: Marks; now: Date; onOpen?: () => void }) {
  const { t } = useI18n();
  const ev = e.event;
  const cat = ev ? categoryOf(ev, settings, marks) : null;
  const catObj = cat?.id ? settings.categories.find((c) => c.id === cat.id) : undefined;
  const state = ev ? stateOf(ev, settings, marks, now) : null;
  const past = e.end.getTime() <= now.getTime();
  const live = !e.allDay && e.start.getTime() <= now.getTime() && !past;
  const color = catObj ? catColor(catObj.color) : e.color;
  const sub = [e.span ? t("cal.dayOf", { n: e.span.n, total: e.span.total }) : "", e.sub, catObj ? `${catObj.emoji ? `${catObj.emoji} ` : ""}${catObj.name}` : ""].filter(Boolean).join(" · ");
  return (
    <button className={`k-ag${past && !e.allDay ? " past" : ""}${live ? " live" : ""}`} onClick={onOpen}>
      <span className="k-ag-time">
        {e.allDay ? (
          <span>{t("m.allDay")}</span>
        ) : e.span && e.span.n > 1 ? (
          <>
            <span>→</span>
            <small>{hm(e.end)}</small>
          </>
        ) : (
          <>
            <span>{hm(e.start)}</span>
            <small>{e.span ? "→" : hm(e.end)}</small>
          </>
        )}
      </span>
      <span className="k-ag-bar" style={{ background: color }} />
      <span className="k-ag-main">
        <div className="k-ag-title">
          {e.kind === "class" && <BookOpen size={13} style={{ marginRight: 5, verticalAlign: -1 }} />}
          {e.title}
        </div>
        {sub && <div className="k-ag-sub">{sub}</div>}
      </span>
      {state === "done" && (
        <span className="k-ag-state done" title={t("m.ev.done")}>
          <CheckIcon size={13} strokeWidth={3} />
        </span>
      )}
      {state === "skipped" && (
        <span className="k-ag-state skipped" title={t("m.ev.skipped")}>
          <X size={13} strokeWidth={3} />
        </span>
      )}
      {state === "pending" && <span className="k-ag-state pending" title={t("m.ev.pending")} />}
    </button>
  );
}
