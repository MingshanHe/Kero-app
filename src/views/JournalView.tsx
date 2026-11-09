import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, startOfDay, startOfMonth } from "date-fns";
import { AlertTriangle, CalendarClock, CopyCheck, FileDown, ListPlus, RefreshCw, Sparkles } from "lucide-react";
import { AiDraftModal } from "../components/AiDraftModal";
import { briefContext } from "./TodayView";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MiniCalendar } from "../components/MiniCalendar";
import { api, errorText } from "../lib/api";
import { fromYmd, journalRel, parseEventTime, weekDays, weekKey, weeklyRel, weekStartFromKey, ym, ymd } from "../lib/dates";
import type { AppInfo, CalEvent, ConflictFile, DayDoc, JumpTarget } from "../lib/types";
import { statusLabel, useVaultDoc } from "../lib/useVaultDoc";
import { useI18n } from "../i18n";
import { ReviewPane } from "./ReviewView";
import { dataPath } from "../lib/attachments";
import { useMarks, type DayMark } from "../lib/marks";
import { DayMarkButton } from "../components/DayMarkButton";
import { openKeroHref } from "../lib/notebook";
import { PaneResizer } from "../components/PaneResizer";
import { ReportExport } from "../components/ReportExport";
import { FocusButton } from "../components/FocusMode";
import { categoryOf, eventsBetween, fmtMinutes, monthsBetween, stateOf, totals, totalsCsv, totalsText, useTimeData, type TimeTotals } from "../lib/timeStats";
import { catInfo, CategorySelect, DayStacks, TimeBars } from "../components/TimeStats";
import { eventWhen } from "../lib/eventLabel";
import { withFocusEvents } from "../lib/focusCalendar";

interface Props {
  info: AppInfo;
  jump: JumpTarget | null;
  onOpenSettings: () => void;
}

export function JournalView({ info, jump, onOpenSettings }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"daily" | "weekly" | "review">("daily");
  const [selected, setSelected] = useState(() => startOfDay(new Date()));
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const { marks, setMark } = useMarks();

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
    if (jump.kind === "review") {
      const [y, m] = jump.key.split("-").map(Number);
      const d = new Date(y, (m || 1) - 1, 1);
      setMode("review");
      setSelected(d);
      setMonth(startOfMonth(d));
      return;
    }
    if (jump.kind !== "journal" && jump.kind !== "weekly") return;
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
            {t("journal.daily")}
          </button>
          <button className={mode === "weekly" ? "on" : ""} onClick={() => setMode("weekly")}>
            {t("journal.weekly")}
          </button>
          <button className={mode === "review" ? "on" : ""} onClick={() => setMode("review")}>
            {t("review.tab")}
          </button>
        </div>
        <MiniCalendar
          month={month}
          selected={selected}
          marked={marked}
          onSelect={select}
          onMonthChange={setMonth}
          highlightWeek={mode === "weekly"}
          marks={marks}
        />
        <div className="side-actions">
          <button className="btn subtle" onClick={() => select(new Date())}>
            {t("journal.today")}
          </button>
          <button className="btn subtle" onClick={() => select(addDays(selected, -1))} title={t("journal.prevDay")}>
            ‹
          </button>
          <button className="btn subtle" onClick={() => select(addDays(selected, 1))} title={t("journal.nextDay")}>
            ›
          </button>
        </div>
        <DayEvents date={selected} info={info} onOpenSettings={onOpenSettings} />
      </aside>
      <PaneResizer id="journal-side" />
      <section className="journal-main">
        {mode === "review" ? (
          <ReviewPane anchor={month} aiReady={info.ai.hasKey} dataDir={info.dataDir ?? ""} />
        ) : mode === "daily" ? (
          <DailyPane
            date={ymd(selected)}
            onEntriesChanged={refreshMarked}
            aiReady={info.ai.hasKey}
            dataDir={info.dataDir ?? ""}
            mark={marks[ymd(selected)]}
            onMark={(m) => void setMark(ymd(selected), m)}
          />
        ) : (
          <WeeklyPane
            aiReady={info.ai.hasKey}
            dataDir={info.dataDir ?? ""}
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

function DailyPane({
  date,
  onEntriesChanged,
  aiReady,
  dataDir,
  mark,
  onMark,
}: {
  date: string;
  onEntriesChanged: () => void;
  aiReady: boolean;
  dataDir: string;
  mark?: DayMark;
  onMark: (m: DayMark | null) => void;
}) {
  const { t, fmt, lang } = useI18n();
  const [drafting, setDrafting] = useState(false);
  const [exporting, setExporting] = useState(false);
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
    template: (k) => api.journalTemplate(k, lang),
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

  // "Insert into the journal" from the day's time summary in the side panel.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ date: string; text: string }>).detail;
      if (d?.date === dateRef.current) vd.replaceContent(`${vd.current.current.trimEnd()}\n\n${d.text}\n`);
    };
    window.addEventListener("kero:journal-insert", on);
    return () => window.removeEventListener("kero:journal-insert", on);
  }, [vd]);

  return (
    <div className="doc-pane">
      <header className="doc-head" data-tauri-drag-region>
        <div>
          <div className="doc-title-row">
            <h1>{fmt.longDate(fromYmd(date))}</h1>
            <DayMarkButton mark={mark} onChange={onMark} />
          </div>
          <span className={`save-status ${vd.status}`}>{statusLabel(vd.status, vd.doc?.exists ?? false, t)}</span>
          {vd.error && <span className="save-error">{vd.error}</span>}
        </div>
        <div className="head-actions">
          {aiReady && (
            <button className="btn" onClick={() => setDrafting(true)} title={t("ai.draftJournalHint")}>
              <Sparkles size={15} /> {t("ai.draftJournal")}
            </button>
          )}
          <button
            className="btn ghost"
            onClick={() => void vd.flush().then(() => setExporting(true))}
            title={t("export.hint")}
          >
            <FileDown size={15} /> {t("export.button")}
          </button>
          <FocusButton />
        </div>
      </header>
      {exporting && <ReportExport kind="daily" date={date} dataDir={dataDir} onClose={() => setExporting(false)} />}

      {drafting && (
        <AiDraftModal
          title={t("ai.draftJournal")}
          build={async () => {
            const [brief, tpl] = await Promise.all([api.briefData(date), api.journalTemplate(date, lang)]);
            return {
              prompt: t("ai.prompt.journal", { date }),
              tools: true,
              context: `${briefContext(brief)}\n\nJournal template:\n${tpl}\n\nWhat the user already wrote today:\n${vd.current.current}`,
            };
          }}
          actions={[
            {
              label: t("ai.append"),
              onClick: (text) => {
                vd.replaceContent(`${vd.current.current.trimEnd()}\n\n${text.trim()}\n`);
                setDrafting(false);
              },
            },
            {
              label: t("ai.replace"),
              primary: true,
              onClick: (text) => {
                vd.replaceContent(`${text.trim()}\n`);
                setDrafting(false);
              },
            },
          ]}
          onClose={() => setDrafting(false)}
        />
      )}

      {vd.external !== null && (
        <div className="banner warn">
          <RefreshCw size={16} />
          <span>{t("journal.externalChange")}</span>
          <button className="btn small" onClick={vd.acceptExternal}>
            {t("journal.loadTheirs")}
          </button>
          <button className="btn small ghost" onClick={vd.keepMine}>
            {t("journal.keepMine")}
          </button>
        </div>
      )}
      {conflicts.map((c) => (
        <div className="banner warn" key={c.rel}>
          <AlertTriangle size={16} />
          <span>{t("journal.conflictFound", { name: c.rel.split("/").pop() ?? c.rel })}</span>
          <button className="btn small" onClick={() => setOpenConflict(c)}>
            {t("journal.conflictReview")}
          </button>
        </div>
      ))}

      {vd.doc && (
        <MarkdownEditor
          docKey={`${vd.doc.key}#${vd.doc.rev}`}
          value={vd.doc.content}
          onChange={vd.onChange}
          placeholder={t("journal.placeholder")}
          zoomKey="journal"
          assetBase={dataDir ? dataPath(dataDir, `journal/${date.slice(0, 4)}/${date.slice(5, 7)}`) : undefined}
          attachDir={`journal/${date.slice(0, 4)}/${date.slice(5, 7)}/assets`}
          onLink={openKeroHref}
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
  const { t } = useI18n();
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
        <h2>{t("conflict.title")}</h2>
        <p className="muted">
          {t("conflict.desc")} <code>{file.rel}</code>
        </p>
        {error && <div className="banner error">{error}</div>}
        <div className="conflict-preview">
          {content === null ? (
            <div className="muted">{t("common.loading")}</div>
          ) : (
            <MarkdownEditor docKey={file.rel} value={content} readOnly toolbar={false} />
          )}
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button className="btn danger-ghost" onClick={() => act("discard")} disabled={busy}>
            {t("conflict.discard")}
          </button>
          <button className="btn primary" onClick={() => act("append")} disabled={busy}>
            <CopyCheck size={15} /> {t("conflict.append")}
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

function WeeklyPane({
  weekKey: key,
  anchor,
  onOpenDay,
  aiReady,
  dataDir,
}: {
  weekKey: string;
  anchor: Date;
  onOpenDay: (d: Date) => void;
  aiReady: boolean;
  dataDir: string;
}) {
  const { t, fmt, lang } = useI18n();
  const [drafting, setDrafting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const days = weekDays(anchor);
  const start = ymd(days[0]);
  const end = ymd(days[6]);
  const [dayDocs, setDayDocs] = useState<DayDoc[]>([]);
  const week = useWeekTime(days[0]);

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
    template: (k) => api.weeklyTemplate(k, lang),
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
        return `### ${fmt.monthDay(d)} ${fmt.weekdayShort(d)}\n\n${stripTitle(dd.content)}`;
      })
      .join("\n\n");
    const base = vd.current.current.trimEnd();
    vd.replaceContent(`${base}\n\n## ${t("weekly.rollupHeading")}\n\n${body}\n`);
  };

  return (
    <div className="weekly">
      <div className="doc-pane">
        <header className="doc-head" data-tauri-drag-region>
          <div>
            <h1>
              {t("weekly.title", { week: key })} <small>{`${fmt.monthDay(days[0])} – ${fmt.monthDay(days[6])}`}</small>
            </h1>
            <span className={`save-status ${vd.status}`}>{statusLabel(vd.status, vd.doc?.exists ?? false, t)}</span>
            {vd.error && <span className="save-error">{vd.error}</span>}
          </div>
          <div className="head-actions">
            {aiReady && (
              <button className="btn" onClick={() => setDrafting(true)} disabled={!dayDocs.length}>
                <Sparkles size={15} /> {t("ai.draftWeekly")}
              </button>
            )}
            <button className="btn ghost" onClick={compile} disabled={!dayDocs.length} title={t("weekly.rollupHint")}>
              <ListPlus size={15} /> {t("weekly.rollup")}
            </button>
            <button
              className="btn ghost"
              onClick={() => void vd.flush().then(() => setExporting(true))}
              title={t("export.hint")}
            >
              <FileDown size={15} /> {t("export.button")}
            </button>
            <FocusButton />
          </div>
        </header>
        {exporting && <ReportExport kind="weekly" date={ymd(days[0])} dataDir={dataDir} onClose={() => setExporting(false)} />}
        {drafting && (
          <AiDraftModal
            title={t("ai.draftWeekly")}
            build={async () => {
              const tpl = await api.weeklyTemplate(key, lang);
              const days = dayDocs.map((d) => `=== ${d.date} ===\n${d.content}`).join("\n\n");
              return {
                prompt: t("ai.prompt.weekly", { week: key }),
                context: `Weekly report template:\n${tpl}\n\nDaily journal entries of this week:\n${days}${
                  week.tt && week.tt.done ? `\n\nTime spent this week by category (completed calendar events): ${week.text(week.tt)}; last week: ${week.prev ? week.text(week.prev) : "—"}` : ""
                }\n\nCurrent weekly report draft:\n${vd.current.current}`,
              };
            }}
            actions={[
              {
                label: t("ai.append"),
                onClick: (text) => {
                  vd.replaceContent(`${vd.current.current.trimEnd()}\n\n${text.trim()}\n`);
                  setDrafting(false);
                },
              },
              {
                label: t("ai.replace"),
                primary: true,
                onClick: (text) => {
                  vd.replaceContent(`${text.trim()}\n`);
                  setDrafting(false);
                },
              },
            ]}
            onClose={() => setDrafting(false)}
          />
        )}
        {vd.external !== null && (
          <div className="banner warn">
            <RefreshCw size={16} />
            <span>{t("weekly.externalChange")}</span>
            <button className="btn small" onClick={vd.acceptExternal}>
              {t("journal.loadTheirs")}
            </button>
            <button className="btn small ghost" onClick={vd.keepMine}>
              {t("journal.keepMine")}
            </button>
          </div>
        )}
        {vd.doc && (
          <MarkdownEditor
            docKey={`${vd.doc.key}#${vd.doc.rev}`}
            value={vd.doc.content}
            onChange={vd.onChange}
            placeholder={t("weekly.placeholder")}
            zoomKey="weekly"
            assetBase={dataDir ? dataPath(dataDir, `weekly/${key.slice(0, 4)}`) : undefined}
            attachDir={`weekly/${key.slice(0, 4)}/assets`}
            onLink={openKeroHref}
          />
        )}
      </div>
      <PaneResizer id="week-days" target="next" />
      <aside className="week-days">
        {week.tt && week.tt.plannedCount + week.tt.doneCount > 0 && (
          <WeekTimeCard
            days={days}
            tt={week.tt}
            prev={week.prev}
            settings={week.settings}
            onInsert={(text) => vd.replaceContent(`${vd.current.current.trimEnd()}\n\n${text}\n`)}
            weekKey={key}
          />
        )}
        <div className="week-days-title">{t("weekly.thisWeek")}</div>
        {days.map((d) => {
          const dd = dayDocs.find((x) => x.date === ymd(d));
          return (
            <div className={`week-day ${dd ? "" : "empty"}`} key={ymd(d)}>
              <button className="week-day-head" onClick={() => onOpenDay(d)}>
                <span>
                  {fmt.monthDay(d)} {fmt.weekdayShort(d)}
                </span>
                <span className="muted">{dd ? t("common.open") : t("weekly.noEntry")}</span>
              </button>
              {dd && (
                <MarkdownEditor
                  docKey={`${dd.date}:${dd.content.length}`}
                  value={stripTitle(dd.content)}
                  readOnly
                  toolbar={false}
                  className="compact"
                  assetBase={dataDir ? dataPath(dataDir, `journal/${dd.date.slice(0, 4)}/${dd.date.slice(5, 7)}`) : undefined}
                  onLink={openKeroHref}
                />
              )}
            </div>
          );
        })}
      </aside>
    </div>
  );
}

// ------------------------------------------------------------------ time by category

/** This week's (and last week's) done time by category. */
function useWeekTime(monday: Date) {
  const { t } = useI18n();
  const from = addDays(startOfDay(monday), -7);
  const to = addDays(startOfDay(monday), 7);
  const time = useTimeData(t, monthsBetween(from, to));
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const key = ymd(monday);
  useEffect(() => {
    let alive = true;
    void eventsBetween(from, to).then((ev) => alive && setEvents(ev));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const tt = events ? totals(events, time.settings, time.marks, startOfDay(monday), to) : null;
  const prev = events ? totals(events, time.settings, time.marks, from, startOfDay(monday)) : null;
  return { tt, prev, settings: time.settings, text: (x: TimeTotals) => totalsText(x, time.settings, t("time.uncategorised")) };
}

function WeekTimeCard({
  days,
  tt,
  prev,
  settings,
  onInsert,
  weekKey: wk,
}: {
  days: Date[];
  tt: TimeTotals;
  prev: TimeTotals | null;
  settings: ReturnType<typeof useWeekTime>["settings"];
  onInsert: (text: string) => void;
  weekKey: string;
}) {
  const { t } = useI18n();
  const delta = prev ? tt.done - prev.done : 0;
  const rate = tt.plannedCount ? Math.round((Math.min(tt.doneCount, tt.plannedCount) / tt.plannedCount) * 100) : null;
  const insert = () => {
    const rows = [...tt.byCat.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, min]) => {
        const c = catInfo(settings, id, t);
        const was = prev?.byCat.get(id) ?? 0;
        const d = min - was;
        return `| ${c.emoji ? `${c.emoji} ` : ""}${c.name} | ${fmtMinutes(min)} | ${d === 0 ? "—" : `${d > 0 ? "+" : "−"}${fmtMinutes(Math.abs(d))}`} |`;
      });
    onInsert(
      [`## ${t("time.weekHeading", { total: fmtMinutes(tt.done) })}`, "", `| ${t("time.category")} | ${t("time.duration")} | ${t("time.vsLastWeek")} |`, "|---|---|---|", ...rows].join("\n"),
    );
  };
  const csv = async () => {
    const path = await api.saveFileDialog(t("time.exportCsv"), `kero-time-${wk}.csv`);
    if (path) await api.saveTextFile(path, totalsCsv(tt, settings, t("time.uncategorised")));
  };
  return (
    <div className="week-time">
      <div className="week-time-head">
        <span>{t("time.thisWeek")}</span>
        <b>{fmtMinutes(tt.done)}</b>
        {prev && prev.done > 0 && (
          <em className={delta >= 0 ? "up" : "down"} title={t("time.vsLastWeek")}>
            {delta >= 0 ? "▲" : "▼"} {fmtMinutes(Math.abs(delta))}
          </em>
        )}
      </div>
      {rate !== null && <div className="muted small">{t("time.doneRate", { pct: rate, done: tt.doneCount, total: tt.plannedCount })}</div>}
      {tt.pendingCount > 0 && <div className="muted small">{t("time.pendingN", { n: tt.pendingCount })}</div>}
      <DayStacks days={days} tt={tt} settings={settings} />
      <TimeBars tt={tt} settings={settings} compact />
      <div className="inline-row">
        <button className="btn tiny ghost" onClick={insert} disabled={!tt.done}>
          {t("time.insertWeekly")}
        </button>
        <button className="btn tiny ghost" onClick={() => void csv()} disabled={!tt.done}>
          CSV
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ events

function DayEvents({ date, info, onOpenSettings }: { date: Date; info: AppInfo; onOpenSettings: () => void }) {
  const { t } = useI18n();
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasAccounts = info.accounts.length > 0;
  const time = useTimeData(t, [ymd(date).slice(0, 7)]);

  useEffect(() => {
    if (!hasAccounts) return;
    let alive = true;
    setEvents(null);
    setError(null);
    const s = startOfDay(date);
    api
      .calendarEvents(s.toISOString(), addDays(s, 1).toISOString())
      .then((ev) => withFocusEvents(ev, s, addDays(s, 1)))
      .then(
        (ev) =>
          alive && setEvents([...ev].sort((a, b) => parseEventTime(a.start).getTime() - parseEventTime(b.start).getTime())),
      )
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [date, hasAccounts, info.hiddenCalendars]);

  const s0 = startOfDay(date);
  const tt = events ? totals(events, time.settings, time.marks, s0, addDays(s0, 1)) : null;
  const pending = (events ?? []).filter((e) => stateOf(e, time.settings, time.marks) === "pending");

  // The day's time as a small table at the end of the journal entry.
  const insert = () => {
    if (!tt || !tt.done) return;
    const rows = [...tt.byCat.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, min]) => {
        const c = catInfo(time.settings, id, t);
        return `| ${c.emoji ? `${c.emoji} ` : ""}${c.name} | ${fmtMinutes(min)} |`;
      });
    const text = [`### ${t("time.insertHeading", { total: fmtMinutes(tt.done) })}`, "", `| ${t("time.category")} | ${t("time.duration")} |`, "|---|---|", ...rows].join("\n");
    window.dispatchEvent(new CustomEvent("kero:journal-insert", { detail: { date: ymd(date), text } }));
  };

  return (
    <div className="day-events">
      <div className="day-events-title">
        <CalendarClock size={15} /> {t("journal.dayEvents")}
      </div>
      {!hasAccounts && (
        <button className="hint-card" onClick={onOpenSettings}>
          {t("journal.connectCalendarHint")}
        </button>
      )}
      {hasAccounts && error && <div className="small-error">{error}</div>}
      {hasAccounts && !error && events === null && <div className="muted small">{t("common.loading")}</div>}
      {hasAccounts && events?.length === 0 && <div className="muted small">{t("journal.noEvents")}</div>}
      {events?.map((e) => {
        const st = stateOf(e, time.settings, time.marks);
        const cat = categoryOf(e, time.settings, time.marks).id;
        return (
          <div className={`day-event ev-${st}`} key={`${e.calendarId}:${e.id}`}>
            <input
              type="checkbox"
              className="day-event-done"
              checked={st === "done"}
              disabled={st === "upcoming"}
              title={st === "upcoming" ? t("time.state.upcoming") : t("time.markDone")}
              onChange={(x) => void time.setMark(e, { done: x.target.checked ? true : undefined })}
            />
            <div className="grow">
              <div className="day-event-title">{e.title}</div>
              <div className="muted small">
                {eventWhen(e, date, t)}
                {e.location ? ` · ${e.location}` : ""}
              </div>
              <span className="day-event-cat">
                <i className="cat-dot" style={{ background: catInfo(time.settings, cat, t).color }} />
                <CategorySelect value={cat} settings={time.settings} onChange={(id) => void time.setMark(e, { cat: id || "-" })} className="mini" />
              </span>
            </div>
          </div>
        );
      })}
      {tt && events && events.length > 0 && (
        <div className="day-time">
          <div className="day-time-head">
            <span>{t("time.today")}</span>
            <b>{fmtMinutes(tt.done)}</b>
          </div>
          {pending.length > 0 && (
            <button className="btn tiny ghost" onClick={() => pending.forEach((e) => void time.setMark(e, { done: true }))} title={t("time.confirmAllHint")}>
              ✓ {t("time.confirmAll", { n: pending.length })}
            </button>
          )}
          <TimeBars tt={tt} settings={time.settings} compact />
          {tt.done > 0 && (
            <button className="btn tiny ghost" onClick={insert}>
              {t("time.insertJournal")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
