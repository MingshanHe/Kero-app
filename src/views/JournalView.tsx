import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, format, startOfDay, startOfMonth } from "date-fns";
import { AlertTriangle, CalendarClock, CopyCheck, ListPlus, RefreshCw } from "lucide-react";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MiniCalendar } from "../components/MiniCalendar";
import { api, errorText } from "../lib/api";
import {
  fromYmd,
  hm,
  journalRel,
  longDate,
  parseEventTime,
  weekDays,
  weekKey,
  weeklyRel,
  weekStartFromKey,
  weekdayShort,
  ym,
  ymd,
} from "../lib/dates";
import type { AppInfo, CalEvent, ConflictFile, DayDoc, JumpTarget } from "../lib/types";
import { statusLabel, useVaultDoc } from "../lib/useVaultDoc";

interface Props {
  info: AppInfo;
  jump: JumpTarget | null;
  onOpenSettings: () => void;
}

export function JournalView({ info, jump, onOpenSettings }: Props) {
  const [mode, setMode] = useState<"daily" | "weekly">("daily");
  const [selected, setSelected] = useState(() => startOfDay(new Date()));
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [marked, setMarked] = useState<Set<string>>(new Set());

  const refreshMarked = useCallback(() => {
    api
      .journalMonth(ym(month))
      .then((ds) => setMarked(new Set(ds)))
      .catch(() => {});
  }, [month]);

  useEffect(refreshMarked, [refreshMarked]);

  useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    api.onVaultReady(refreshMarked).then((u) => (disposed ? u() : (un = u)));
    return () => {
      disposed = true;
      un?.();
    };
  }, [refreshMarked]);

  useEffect(() => {
    if (!jump) return;
    const d = jump.kind === "journal" ? fromYmd(jump.key) : weekStartFromKey(jump.key);
    setMode(jump.kind === "journal" ? "daily" : "weekly");
    setSelected(d);
    setMonth(startOfMonth(d));
  }, [jump]);

  const select = (d: Date) => {
    setSelected(startOfDay(d));
    setMonth(startOfMonth(d));
  };

  return (
    <div className="journal">
      <aside className="journal-side">
        <div className="side-top" data-tauri-drag-region />
        <div className="seg">
          <button className={mode === "daily" ? "on" : ""} onClick={() => setMode("daily")}>
            日报
          </button>
          <button className={mode === "weekly" ? "on" : ""} onClick={() => setMode("weekly")}>
            周报
          </button>
        </div>
        <MiniCalendar
          month={month}
          selected={selected}
          marked={marked}
          onSelect={select}
          onMonthChange={setMonth}
          highlightWeek={mode === "weekly"}
        />
        <div className="side-actions">
          <button className="btn subtle" onClick={() => select(new Date())}>
            回到今天
          </button>
          <button className="btn subtle" onClick={() => select(addDays(selected, -1))} title="前一天">
            ‹
          </button>
          <button className="btn subtle" onClick={() => select(addDays(selected, 1))} title="后一天">
            ›
          </button>
        </div>
        <DayEvents date={selected} info={info} onOpenSettings={onOpenSettings} />
      </aside>
      <section className="journal-main">
        {mode === "daily" ? (
          <DailyPane date={ymd(selected)} onEntriesChanged={refreshMarked} />
        ) : (
          <WeeklyPane
            weekKey={weekKey(selected)}
            anchor={selected}
            onOpenDay={(d) => {
              setMode("daily");
              select(d);
            }}
          />
        )}
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ daily

function DailyPane({ date, onEntriesChanged }: { date: string; onEntriesChanged: () => void }) {
  const [conflicts, setConflicts] = useState<ConflictFile[]>([]);
  const [openConflict, setOpenConflict] = useState<ConflictFile | null>(null);
  const dateRef = useRef(date);
  dateRef.current = date;

  const refreshConflicts = useCallback(() => {
    api
      .listConflicts()
      .then((cs) => setConflicts(cs.filter((c) => c.date === dateRef.current)))
      .catch(() => setConflicts([]));
  }, []);

  const vd = useVaultDoc({
    docKey: date,
    rel: journalRel(date),
    read: api.journalRead,
    template: api.journalTemplate,
    write: api.journalWrite,
    onSaved: onEntriesChanged,
    onVaultChange: (paths) => {
      if (paths.some((p) => p.startsWith("journal/"))) {
        onEntriesChanged();
        refreshConflicts();
      }
    },
  });

  useEffect(refreshConflicts, [date, refreshConflicts]);

  const d = fromYmd(date);
  return (
    <div className="doc-pane">
      <header className="doc-head" data-tauri-drag-region>
        <div>
          <h1>{longDate(d)}</h1>
          <span className={`save-status ${vd.status}`}>{statusLabel(vd.status, vd.doc?.exists ?? false)}</span>
          {vd.error && <span className="save-error">{vd.error}</span>}
        </div>
      </header>

      {vd.external !== null && (
        <div className="banner warn">
          <RefreshCw size={16} />
          <span>这篇日报在另一台电脑上被修改了，而你这里也有未保存的编辑。</span>
          <button className="btn small" onClick={vd.acceptExternal}>
            载入对方版本
          </button>
          <button className="btn small ghost" onClick={vd.keepMine}>
            保留我的版本
          </button>
        </div>
      )}
      {conflicts.map((c) => (
        <div className="banner warn" key={c.rel}>
          <AlertTriangle size={16} />
          <span>发现同步冲突副本：{c.rel.split("/").pop()}</span>
          <button className="btn small" onClick={() => setOpenConflict(c)}>
            查看并处理
          </button>
        </div>
      ))}

      {vd.doc && (
        <MarkdownEditor
          docKey={`${vd.doc.key}#${vd.doc.rev}`}
          value={vd.doc.content}
          onChange={vd.onChange}
          placeholder="今天做了什么？"
        />
      )}

      {openConflict && (
        <ConflictModal
          file={openConflict}
          onClose={() => setOpenConflict(null)}
          onResolved={async () => {
            setOpenConflict(null);
            refreshConflicts();
            await vd.reload();
          }}
          beforeResolve={vd.flush}
        />
      )}
    </div>
  );
}

function ConflictModal({
  file,
  onClose,
  onResolved,
  beforeResolve,
}: {
  file: ConflictFile;
  onClose: () => void;
  onResolved: () => void;
  beforeResolve: () => Promise<void>;
}) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.readConflict(file.rel).then(setContent).catch((e) => setError(errorText(e)));
  }, [file.rel]);

  const act = async (action: "append" | "discard") => {
    setBusy(true);
    try {
      await beforeResolve();
      await api.resolveConflict(file.rel, action);
      onResolved();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal wide" onMouseDown={(e) => e.stopPropagation()}>
        <h2>同步冲突副本</h2>
        <p className="muted">
          网盘在两台电脑同时修改同一篇日报时，会另存一份副本：<code>{file.rel}</code>。你可以把副本内容追加到当前日报，或直接删除副本。
        </p>
        {error && <div className="banner error">{error}</div>}
        <div className="conflict-preview">
          {content === null ? (
            <div className="muted">读取中…</div>
          ) : (
            <MarkdownEditor docKey={file.rel} value={content} readOnly toolbar={false} />
          )}
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="btn danger-ghost" onClick={() => act("discard")} disabled={busy}>
            删除副本
          </button>
          <button className="btn primary" onClick={() => act("append")} disabled={busy}>
            <CopyCheck size={15} /> 追加到当前日报并删除副本
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ weekly

function stripTitle(md: string): string {
  const lines = md.split("\n");
  if (lines[0]?.startsWith("# ")) lines.shift();
  return lines
    .join("\n")
    .trim()
    .replace(/^(#{1,5}) /gm, "#$1 "); // demote headings one level
}

function WeeklyPane({ weekKey: key, anchor, onOpenDay }: { weekKey: string; anchor: Date; onOpenDay: (d: Date) => void }) {
  const days = weekDays(anchor);
  const start = ymd(days[0]);
  const end = ymd(days[6]);
  const [dayDocs, setDayDocs] = useState<DayDoc[]>([]);

  const loadDays = useCallback(() => {
    api
      .journalRange(start, end)
      .then(setDayDocs)
      .catch(() => setDayDocs([]));
  }, [start, end]);
  useEffect(loadDays, [loadDays]);

  const vd = useVaultDoc({
    docKey: key,
    rel: weeklyRel(key),
    read: api.weeklyRead,
    template: api.weeklyTemplate,
    write: api.weeklyWrite,
    onVaultChange: (paths) => {
      if (paths.some((p) => p.startsWith("journal/"))) loadDays();
    },
  });

  const compile = () => {
    if (!dayDocs.length) return;
    const body = dayDocs
      .map((dd) => {
        const d = fromYmd(dd.date);
        return `### ${format(d, "M/d")} 周${weekdayShort(d)}\n\n${stripTitle(dd.content)}`;
      })
      .join("\n\n");
    const base = vd.current.current.trimEnd();
    vd.replaceContent(`${base}\n\n## 本周日报汇总\n\n${body}\n`);
  };

  return (
    <div className="weekly">
      <div className="doc-pane">
        <header className="doc-head" data-tauri-drag-region>
          <div>
            <h1>
              {key} 周报 <small>{`${format(days[0], "M月d日")} – ${format(days[6], "M月d日")}`}</small>
            </h1>
            <span className={`save-status ${vd.status}`}>{statusLabel(vd.status, vd.doc?.exists ?? false)}</span>
            {vd.error && <span className="save-error">{vd.error}</span>}
          </div>
          <button className="btn" onClick={compile} disabled={!dayDocs.length} title="把本周每天的日报追加到周报末尾">
            <ListPlus size={15} /> 汇总本周日报
          </button>
        </header>
        {vd.external !== null && (
          <div className="banner warn">
            <RefreshCw size={16} />
            <span>这份周报在另一台电脑上被修改了。</span>
            <button className="btn small" onClick={vd.acceptExternal}>
              载入对方版本
            </button>
            <button className="btn small ghost" onClick={vd.keepMine}>
              保留我的版本
            </button>
          </div>
        )}
        {vd.doc && (
          <MarkdownEditor
            docKey={`${vd.doc.key}#${vd.doc.rev}`}
            value={vd.doc.content}
            onChange={vd.onChange}
            placeholder="本周总结…"
          />
        )}
      </div>
      <aside className="week-days">
        <div className="week-days-title">本周日报</div>
        {days.map((d) => {
          const dd = dayDocs.find((x) => x.date === ymd(d));
          return (
            <div className={`week-day ${dd ? "" : "empty"}`} key={ymd(d)}>
              <button className="week-day-head" onClick={() => onOpenDay(d)}>
                <span>
                  {format(d, "M/d")} 周{weekdayShort(d)}
                </span>
                <span className="muted">{dd ? "打开" : "未记录"}</span>
              </button>
              {dd && <MarkdownEditor docKey={`${dd.date}:${dd.content.length}`} value={stripTitle(dd.content)} readOnly toolbar={false} className="compact" />}
            </div>
          );
        })}
      </aside>
    </div>
  );
}

// ------------------------------------------------------------------ events

function DayEvents({ date, info, onOpenSettings }: { date: Date; info: AppInfo; onOpenSettings: () => void }) {
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasAccounts = info.accounts.length > 0;

  useEffect(() => {
    if (!hasAccounts) return;
    let alive = true;
    setEvents(null);
    setError(null);
    const s = startOfDay(date);
    api
      .calendarEvents(s.toISOString(), addDays(s, 1).toISOString())
      .then((ev) => alive && setEvents(ev))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [date, hasAccounts, info.hiddenCalendars]);

  return (
    <div className="day-events">
      <div className="day-events-title">
        <CalendarClock size={15} /> 当天日程
      </div>
      {!hasAccounts && (
        <button className="hint-card" onClick={onOpenSettings}>
          连接 Google 日历后，这里会显示当天的日程 →
        </button>
      )}
      {hasAccounts && error && <div className="small-error">{error}</div>}
      {hasAccounts && !error && events === null && <div className="muted small">加载中…</div>}
      {hasAccounts && events?.length === 0 && <div className="muted small">没有日程</div>}
      {events?.map((e) => {
        const s = parseEventTime(e.start);
        const en = parseEventTime(e.end);
        return (
          <div className="day-event" key={`${e.calendarId}:${e.id}`}>
            <i style={{ background: e.color }} />
            <div>
              <div className="day-event-title">{e.title}</div>
              <div className="muted small">{e.allDay ? "全天" : `${hm(s)} – ${hm(en)}`}{e.location ? ` · ${e.location}` : ""}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
