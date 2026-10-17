// Rows shared by Today, Calendar and To-do.
import { BookOpen, FileText, GraduationCap, LayoutList, Users, X, Check as CheckIcon, MapPin } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { catColor, categoryOf, stateOf, type Marks, type TimeSettings } from "../lib/timeStats";
import { useM } from "./context";
import { dueInDays, type DayEntry, type DueItem, type DueKind } from "./data";
import { dueLabel } from "./widget";
import { Check } from "./ui";

const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export const KIND_ICON: Record<DueKind, typeof FileText> = { submission: FileText, assignment: GraduationCap, card: LayoutList, action: Users };

export function DueRow({ item, showKind = true }: { item: DueItem; showKind?: boolean }) {
  const { t } = useI18n();
  const { doneKeys, toggleDone } = useM();
  const done = !!doneKeys[item.key];
  const n = dueInDays(item);
  const Icon = KIND_ICON[item.kind];
  const overdue = n !== null && n < 0 && !done;
  return (
    <div className={`m-due${done ? " done" : ""}`}>
      {item.kind === "submission" ? (
        <span className="m-due-icon" style={{ color: item.color }}>
          <FileText size={18} />
        </span>
      ) : (
        <Check done={done} color={item.color} onClick={() => void toggleDone(item)} label={t("m.todo.markDone")} />
      )}
      <div className="m-due-main">
        <div className="m-due-title">{item.title}</div>
        <div className="m-due-sub">
          {showKind && <Icon size={12} />}
          <span>{item.sub || t(`m.kind.${item.kind}` as TKey)}</span>
        </div>
      </div>
      {item.due && (
        <span className={`m-due-when${overdue ? " overdue" : n === 0 ? " today" : ""}`}>
          {dueLabel(t, n)}
          {item.time ? ` ${item.time}` : ""}
        </span>
      )}
    </div>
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
  return (
    <button className={`m-entry${past && !e.allDay ? " past" : ""}${live ? " live" : ""}`} onClick={onOpen}>
      <span className="m-entry-time">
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
      <span className="m-entry-bar" style={{ background: color }} />
      <span className="m-entry-main">
        <span className="m-entry-title">
          {e.kind === "class" && <BookOpen size={13} className="m-entry-kind" />}
          {e.title}
        </span>
        <span className="m-entry-sub">
          {e.span && <span className="m-entry-span">{t("cal.dayOf", { n: e.span.n, total: e.span.total })}</span>}
          {e.sub && (
            <>
              <MapPin size={11} /> {e.sub}
            </>
          )}
          {catObj && (
            <span className="m-entry-cat">
              {catObj.emoji ? `${catObj.emoji} ` : ""}
              {catObj.name}
            </span>
          )}
        </span>
      </span>
      {state === "done" && (
        <span className="m-entry-state done" title={t("m.ev.done")}>
          <CheckIcon size={14} strokeWidth={3} />
        </span>
      )}
      {state === "skipped" && (
        <span className="m-entry-state skipped" title={t("m.ev.skipped")}>
          <X size={14} strokeWidth={3} />
        </span>
      )}
      {state === "pending" && <span className="m-entry-state pending" title={t("m.ev.pending")} />}
    </button>
  );
}
