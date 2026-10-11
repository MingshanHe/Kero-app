import { useState, type ReactNode } from "react";
import { BookOpen, CalendarDays, Check, Clock, Inbox, Mail, NotebookPen, Send } from "lucide-react";
import { api, errorText } from "../lib/api";
import type { AppInfo, BriefData, CalEvent, NavigateTarget, TaskInfo } from "../lib/types";
import { useI18n, type TKey } from "../i18n";
import { hm, parseEventTime, ymd } from "../lib/dates";
import { daysUntil } from "../lib/records";
import type { PanelType } from "./grid";

export const PANEL_META: Record<PanelType, { title: TKey; icon: typeof Clock }> = {
  schedule: { title: "w.panel.schedule", icon: CalendarDays },
  tasks: { title: "w.panel.tasks", icon: Check },
  deadlines: { title: "w.panel.deadlines", icon: Send },
  note: { title: "w.panel.note", icon: NotebookPen },
  mail: { title: "w.panel.mail", icon: Mail },
  reading: { title: "w.panel.reading", icon: BookOpen },
};

export interface PanelCtx {
  info: AppInfo;
  data: BriefData | null;
  now: Date;
  open: (t: NavigateTarget) => void;
  refresh: () => void;
}

const Empty = ({ children }: { children: ReactNode }) => <div className="w-empty">{children}</div>;

// ---------------------------------------------------------------- schedule

function eventTimes(e: CalEvent) {
  const start = parseEventTime(e.start);
  const end = parseEventTime(e.end);
  return { start, end };
}

function useMinutes() {
  const { t } = useI18n();
  return (min: number) => {
    if (min < 1) return t("w.soon");
    if (min < 60) return t("w.inMin", { n: Math.round(min) });
    const h = Math.floor(min / 60);
    const m = Math.round(min % 60);
    return m ? t("w.inHourMin", { h, m }) : t("w.inHour", { h });
  };
}

export function scheduleSummary(ctx: PanelCtx, t: ReturnType<typeof useI18n>["t"]): string {
  const evs = (ctx.data?.events ?? []).filter((e) => !e.allDay);
  const next = evs.map((e) => ({ e, ...eventTimes(e) })).find((x) => x.end > ctx.now);
  if (next) return `${hm(next.start)} ${next.e.title}`;
  return evs.length ? t("w.dayDone") : "";
}

function SchedulePanel({ ctx }: { ctx: PanelCtx }) {
  const { t } = useI18n();
  const minutes = useMinutes();
  const { data, now } = ctx;
  if (!data) return null;
  const all = [...data.events].sort((a, b) => (a.allDay === b.allDay ? a.start.localeCompare(b.start) : a.allDay ? -1 : 1));
  const nextId = all.filter((e) => !e.allDay).find((e) => eventTimes(e).start > now)?.id;
  return (
    <>
      {data.eventsError && <div className="w-error">{data.eventsError}</div>}
      {all.length === 0 && <Empty>{ctx.info.accounts.length ? t("w.noEvents") : t("w.noCalendar")}</Empty>}
      <ul className="w-list">
        {all.map((e) => {
          const { start, end } = eventTimes(e);
          const past = !e.allDay && end <= now;
          const current = !e.allDay && start <= now && end > now;
          return (
            <li
              key={`${e.account}-${e.id}`}
              className={`w-event ${past ? "past" : ""} ${current ? "now" : ""}`}
              onClick={() => ctx.open({ view: "calendar" })}
            >
              <i style={{ background: e.color }} />
              <span className="w-time">{e.allDay ? t("w.allDay") : `${hm(start)}–${hm(end)}`}</span>
              <span className="w-title">{e.title}</span>
              {current && <em className="w-tag accent">{t("w.ongoing")}</em>}
              {e.id === nextId && <em className="w-tag">{minutes((start.getTime() - now.getTime()) / 60000)}</em>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------- tasks

export function taskSummary(ctx: PanelCtx, t: ReturnType<typeof useI18n>["t"]): string {
  const d = ctx.data;
  if (!d) return "";
  const parts: string[] = [];
  if (d.tasksOverdue.length) parts.push(t("w.overdueN", { n: d.tasksOverdue.length }));
  if (d.tasksDue.length) parts.push(t("w.todayN", { n: d.tasksDue.length }));
  if (d.tasksDoing.length) parts.push(t("w.doingN", { n: d.tasksDoing.length }));
  return parts.join(" · ");
}

function TasksPanel({ ctx }: { ctx: PanelCtx }) {
  const { t } = useI18n();
  const [done, setDone] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const d = ctx.data;
  if (!d) return null;
  const seen = new Set<string>();
  const rows: { task: TaskInfo; kind: "overdue" | "today" | "doing" }[] = [];
  const push = (list: TaskInfo[], kind: "overdue" | "today" | "doing") =>
    list.forEach((task) => {
      const k = `${task.projectId}/${task.id}`;
      if (!seen.has(k)) {
        seen.add(k);
        rows.push({ task, kind });
      }
    });
  push(d.tasksOverdue, "overdue");
  push(d.tasksDue, "today");
  push(d.tasksDoing, "doing");

  const complete = async (task: TaskInfo) => {
    const k = `${task.projectId}/${task.id}`;
    setDone((s) => new Set(s).add(k));
    try {
      await api.taskSetDone(task.projectId, task.id, true);
      window.setTimeout(ctx.refresh, 600);
    } catch (e) {
      setError(errorText(e));
      setDone((s) => {
        const n = new Set(s);
        n.delete(k);
        return n;
      });
    }
  };

  return (
    <>
      {error && <div className="w-error">{error}</div>}
      {rows.length === 0 && <Empty>{t("w.noTasks")}</Empty>}
      <ul className="w-list">
        {rows.map(({ task, kind }) => {
          const k = `${task.projectId}/${task.id}`;
          const days = daysUntil(task.due);
          const isDone = done.has(k);
          return (
            <li key={k} className={`w-task ${isDone ? "done" : ""}`}>
              <button className="w-check" title={t("w.markDone")} onClick={() => !isDone && complete(task)}>
                {isDone && <Check size={11} />}
              </button>
              <span className="w-title w-click" onClick={() => ctx.open({ view: "projects", jump: { kind: "card", key: k } })}>
                {task.title}
              </span>
              {kind === "overdue" && days !== null && <em className="w-tag danger">{t("w.overdueDays", { n: -days })}</em>}
              {kind === "today" && <em className="w-tag accent">{t("w.today")}</em>}
              {kind === "doing" && <em className="w-tag">{task.project}</em>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------- deadlines

export function deadlineSummary(ctx: PanelCtx, t: ReturnType<typeof useI18n>["t"]): string {
  const s = (ctx.data?.submissions ?? [])
    .map((x) => ({ x, days: daysUntil(x.deadline) }))
    .filter((v) => v.days !== null)
    .sort((a, b) => a.days! - b.days!)[0];
  return s ? `${s.x.venue || s.x.title} · ${t("w.daysLeft", { n: s.days! })}` : "";
}

function DeadlinesPanel({ ctx }: { ctx: PanelCtx }) {
  const { t } = useI18n();
  const d = ctx.data;
  if (!d) return null;
  const list = d.submissions
    .map((s) => ({ s, days: daysUntil(s.deadline) }))
    .sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
  return (
    <>
      {list.length === 0 && <Empty>{t("w.noDeadlines")}</Empty>}
      <ul className="w-list">
        {list.map(({ s, days }) => (
          <li key={s.id} className="w-deadline" onClick={() => ctx.open({ view: "submissions", jump: { kind: "submission", key: s.id } })}>
            <div className={`w-days ${days !== null && days <= 3 ? "urgent" : ""}`}>
              {days === null ? "—" : days < 0 ? "!" : days}
              <small>{days === null ? "" : days < 0 ? t("w.passed") : t("w.days")}</small>
            </div>
            <div className="w-dl-main">
              <span className="w-title">{s.venue || s.title}</span>
              <span className="w-sub">
                {s.venue ? s.title : ""}
                {s.totalReviews > 0 && s.openReviews > 0 ? ` · ${t("w.openReviews", { n: s.openReviews, total: s.totalReviews })}` : ""}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------- quick note

function NotePanel({ ctx }: { ctx: PanelCtx }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<{ time: string; text: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = ymd(ctx.now);

  const submit = async () => {
    const v = text.trim();
    if (!v || busy) return;
    setBusy(true);
    setError(null);
    const time = hm(new Date());
    try {
      await api.journalAppend(today, `- ${time} ${v}`);
      setSaved((s) => [{ time, text: v }, ...s].slice(0, 4));
      setText("");
      ctx.refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-note">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submit()}
        placeholder={t("w.notePlaceholder")}
        disabled={busy}
      />
      {error && <div className="w-error">{error}</div>}
      <ul className="w-list compact">
        {saved.map((s, i) => (
          <li key={i} className="w-saved">
            <span className="w-time">{s.time}</span>
            <span className="w-title">{s.text}</span>
            <Check size={12} className="w-ok" />
          </li>
        ))}
      </ul>
      <div className="w-note-foot">
        <span>{ctx.data?.journalToday || saved.length ? t("w.journalStarted") : t("w.journalEmpty")}</span>
        <button className="w-link" onClick={() => ctx.open({ view: "journal", jump: { kind: "journal", key: today } })}>
          {t("w.openJournal")}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- mail

export function mailSummary(ctx: PanelCtx, t: ReturnType<typeof useI18n>["t"]): string {
  const n = ctx.data?.unread.length ?? 0;
  return n ? t("w.unreadN", { n }) : "";
}

function MailPanel({ ctx }: { ctx: PanelCtx }) {
  const { t } = useI18n();
  const d = ctx.data;
  if (!d) return null;
  if (!ctx.info.accounts.length) return <Empty>{t("w.noMailAccount")}</Empty>;
  const byAccount = new Map<string, number>();
  d.unread.forEach((m) => byAccount.set(m.account, (byAccount.get(m.account) ?? 0) + 1));
  const name = (email: string) => ctx.info.accounts.find((a) => a.email === email)?.name || email.split("@")[0];
  const color = (email: string) => ctx.info.accounts.find((a) => a.email === email)?.color ?? "var(--muted)";
  return (
    <>
      <div className="w-accounts">
        {ctx.info.accounts.map((a) => (
          <span key={a.email} className="w-acc" onClick={() => ctx.open({ view: "mail" })}>
            <i style={{ background: a.color }} />
            {name(a.email)} <b>{byAccount.get(a.email) ?? 0}</b>
          </span>
        ))}
      </div>
      {d.unread.length === 0 && (
        <Empty>
          <Inbox size={14} /> {t("w.inboxZero")}
        </Empty>
      )}
      <ul className="w-list">
        {d.unread.slice(0, 6).map((m) => (
          <li key={`${m.account}-${m.id}`} className="w-mail" onClick={() => ctx.open({ view: "mail" })}>
            <i style={{ background: color(m.account) }} />
            <span className="w-from">{m.from || m.fromEmail}</span>
            <span className="w-title">{m.subject}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------- reading

function ReadingPanel({ ctx }: { ctx: PanelCtx }) {
  const { t } = useI18n();
  const d = ctx.data;
  if (!d) return null;
  return (
    <>
      {d.reading.length === 0 && <Empty>{t("w.noReading")}</Empty>}
      <ul className="w-list">
        {d.reading.map((p) => (
          <li key={p.id} className="w-paper" onClick={() => ctx.open({ view: "library", jump: { kind: "paper", key: p.id } })}>
            <span className="w-title">{p.title || p.id}</span>
            <span className="w-sub">
              {p.authors.slice(0, 2).join(", ")}
              {p.authors.length > 2 ? " et al." : ""} {p.year ?? ""}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function panelSummary(type: PanelType, ctx: PanelCtx, t: ReturnType<typeof useI18n>["t"]): string {
  switch (type) {
    case "schedule":
      return scheduleSummary(ctx, t);
    case "tasks":
      return taskSummary(ctx, t);
    case "deadlines":
      return deadlineSummary(ctx, t);
    case "mail":
      return mailSummary(ctx, t);
    case "reading":
      return ctx.data?.reading.length ? String(ctx.data.reading.length) : "";
    default:
      return "";
  }
}

export function PanelBody({ type, ctx }: { type: PanelType; ctx: PanelCtx }) {
  switch (type) {
    case "schedule":
      return <SchedulePanel ctx={ctx} />;
    case "tasks":
      return <TasksPanel ctx={ctx} />;
    case "deadlines":
      return <DeadlinesPanel ctx={ctx} />;
    case "note":
      return <NotePanel ctx={ctx} />;
    case "mail":
      return <MailPanel ctx={ctx} />;
    case "reading":
      return <ReadingPanel ctx={ctx} />;
  }
}
