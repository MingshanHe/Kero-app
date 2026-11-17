import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, BookOpen, Briefcase, CalendarClock, CheckSquare, Loader2, Mail, NotebookPen, RefreshCw, Send, Sparkles } from "lucide-react";
import { api, errorText } from "../lib/api";
import { runAi, type AiRun } from "../lib/ai";
import { hm, parseEventTime, ymd } from "../lib/dates";
import { daysUntil } from "../lib/records";
import type { AppInfo, BriefData, JumpTarget, ViewId } from "../lib/types";
import { TodayResearch } from "./TodayResearch";
import { useLayout } from "../lib/modules";
import { PluginCards } from "../components/PluginFrame";
import { useI18n, type TKey } from "../i18n";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { STATUS_KEY } from "./submissions/SubmissionsView";
import { classify, loadGroups } from "../lib/mailGroups";
import { eventWhen } from "../lib/eventLabel";
import { JOBS_DIR, toJob, type Job } from "../lib/jobs";
import { loadWatch } from "../lib/watch";

interface Props {
  info: AppInfo;
  onNavigate: (v: ViewId) => void;
  onOpenSettings: () => void;
  onGo: (view: ViewId, jump?: { kind: JumpTarget["kind"]; key: string }) => void;
}

export function briefContext(b: BriefData): string {
  const lines: string[] = [`Date: ${b.date}`];
  lines.push("\nCalendar events today:");
  b.events.forEach((e) => lines.push(`- ${e.allDay ? "all day" : `${hm(parseEventTime(e.start))}-${hm(parseEventTime(e.end))}`} ${e.title}${e.location ? ` @ ${e.location}` : ""}`));
  if (!b.events.length) lines.push("- (none)");
  lines.push("\nUnread mail:");
  b.unread.forEach((m) => lines.push(`- ${m.from}: ${m.subject} — ${m.snippet}`));
  if (!b.unread.length) lines.push("- (none)");
  lines.push("\nOverdue tasks:");
  b.tasksOverdue.forEach((t) => lines.push(`- [${t.project}] ${t.title} (due ${t.due})`));
  lines.push("\nTasks due in the next 3 days:");
  b.tasksDue.forEach((t) => lines.push(`- [${t.project}] ${t.title} (due ${t.due})`));
  lines.push("\nIn progress:");
  b.tasksDoing.forEach((t) => lines.push(`- [${t.project}] ${t.title}`));
  lines.push("\nSubmissions:");
  b.submissions.forEach((s) =>
    lines.push(`- ${s.title} (${s.venue}) status=${s.status}${s.deadline ? ` deadline=${s.deadline}` : ""}${s.totalReviews ? ` reviewer comments open ${s.openReviews}/${s.totalReviews}` : ""}`),
  );
  lines.push("\nPapers being read:");
  b.reading.forEach((p) => lines.push(`- ${p.title}`));
  if (b.yesterdayPlan) lines.push(`\nYesterday's plan for today:\n${b.yesterdayPlan}`);
  return lines.join("\n");
}

export function TodayView({ info, onNavigate, onOpenSettings, onGo }: Props) {
  const { t, fmt } = useI18n();
  // Cards of modules that are turned off are left out.
  const { isOff: off } = useLayout();
  const today = ymd(new Date());
  const [data, setData] = useState<BriefData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [brief, setBrief] = useState<string | null>(null);
  const [briefBusy, setBriefBusy] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const runRef = useRef<AiRun | null>(null);
  const autoTried = useRef(false);

  // Deadlines of the journals / conferences you follow, in the next three weeks.
  const [watchDl, setWatchDl] = useState<{ key: string; name: string; label: string; at: string }[]>([]);
  useEffect(() => {
    void loadWatch().then((st) => {
      const now = Date.now();
      const out: { key: string; name: string; label: string; at: string }[] = [];
      for (const it of st.items)
        for (const d of it.deadlines) {
          const ms = new Date(d.at).getTime() - now;
          if (ms >= 0 && ms <= 21 * 86400e3) out.push({ key: `${it.id}-${d.id}`, name: `${it.short || it.name}${it.year ? ` ${it.year}` : ""}`, label: d.label || t(`watch.kind.${d.kind}` as TKey), at: d.at });
        }
      setWatchDl(out.sort((a, b) => a.at.localeCompare(b.at)));
    });
  }, [t]);

  // Job postings closing in the next two weeks that you haven't applied to yet.
  const [jobs, setJobs] = useState<Job[]>([]);
  useEffect(() => {
    api
      .recordsList(JOBS_DIR)
      .then((rs) =>
        setJobs(
          rs
            .map(toJob)
            .filter((j) => {
              const n = daysUntil(j.deadline);
              return n !== null && n >= 0 && n <= 14 && ["new", "interested", "preparing"].includes(j.status);
            })
            .sort((a, b) => a.deadline.localeCompare(b.deadline)),
        ),
      )
      .catch(() => setJobs([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [d0, b, groups] = await Promise.all([api.briefData(today), api.briefRead(today), loadGroups()]);
      // Only mail from groups that are shown in full (no promotions, social… unless you show them).
      const d = { ...d0, unread: d0.unread.filter((m) => (groups.groups.find((g) => g.id === classify(groups, m))?.mode ?? "show") === "show") };
      setData(d);
      setBrief(b);
      return { d, b };
    } catch (e) {
      setError(errorText(e));
      return null;
    } finally {
      setLoading(false);
    }
  }, [today]);

  const generate = useCallback(
    async (d: BriefData) => {
      setBriefBusy(true);
      setBriefError(null);
      setBrief("");
      try {
        const r = runAi({
          messages: [{ role: "user", content: t("ai.prompt.brief") }],
          context: briefContext(d),
          onDelta: (full) => setBrief(full),
        });
        runRef.current = r;
        const text = await r.promise;
        setBrief(text);
        await api.briefWrite(today, text);
      } catch (e) {
        setBriefError(errorText(e));
      } finally {
        runRef.current = null;
        setBriefBusy(false);
      }
    },
    [t, today],
  );

  useEffect(() => {
    void load().then((res) => {
      if (res && !res.b && info.ai.hasKey && info.ai.autoBrief && !autoTried.current) {
        autoTried.current = true;
        void generate(res.d);
      }
    });
    return () => runRef.current?.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const hour = new Date().getHours();
  const greeting = hour < 11 ? t("today.morning") : hour < 18 ? t("today.afternoon") : t("today.evening");

  return (
    <div className="today">
      <header className="page-head today-head" data-tauri-drag-region>
        <div>
          <h1>{greeting}</h1>
          <span className="muted">{fmt.longDate(new Date())}</span>
        </div>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => void load()} title={t("common.refresh")}>
          {loading ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
        </button>
      </header>
      <div className="today-body">
        {error && <div className="banner error pre">{error}</div>}

        <section className="card brief-card">
          <div className="card-head">
            <h3>
              <Sparkles size={15} className="accent" /> {t("today.aiBrief")}
            </h3>
            <span className="spacer" />
            {info.ai.hasKey ? (
              <button className="btn small" onClick={() => data && generate(data)} disabled={!data || briefBusy}>
                {briefBusy ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} {brief ? t("ai.regenerate") : t("today.generate")}
              </button>
            ) : (
              <button className="btn small ghost" onClick={onOpenSettings}>
                {t("ai.openSettings")}
              </button>
            )}
          </div>
          {briefError && <div className="banner error pre">{briefError}</div>}
          {brief ? (
            briefBusy ? (
              <div className="chat-answer streaming">{brief}</div>
            ) : (
              <MarkdownEditor docKey={`brief:${brief.length}`} value={brief} readOnly toolbar={false} className="compact" />
            )
          ) : (
            !briefBusy && <p className="muted small">{info.ai.hasKey ? t("today.briefHint") : t("ai.needKey")}</p>
          )}
        </section>

        <TodayResearch go={onGo} />
        <PluginCards />

        {data && (
          <div className="today-grid">
            {!off("calendar") && (
            <section className="card">
              <div className="card-head">
                <h3>
                  <CalendarClock size={15} /> {t("today.events")}
                </h3>
                <span className="spacer" />
                <button className="link" onClick={() => onNavigate("calendar")}>
                  {t("today.open")}
                </button>
              </div>
              {data.eventsError && <div className="small-error">{data.eventsError}</div>}
              {!info.accounts.length && <p className="muted small">{t("journal.connectCalendarHint")}</p>}
              {info.accounts.length > 0 && data.events.length === 0 && !data.eventsError && <p className="muted small">{t("journal.noEvents")}</p>}
              {data.events.map((e) => (
                <div className="day-event" key={`${e.calendarId}:${e.id}`}>
                  <i style={{ background: e.color }} />
                  <div>
                    <div className="day-event-title">{e.title}</div>
                    <div className="muted small">
                      {eventWhen(e, new Date(), t)}
                      {e.location ? ` · ${e.location}` : ""}
                    </div>
                  </div>
                </div>
              ))}
            </section>
            )}

            {!off("projects") && (
            <section className="card">
              <div className="card-head">
                <h3>
                  <CheckSquare size={15} /> {t("today.tasks")}
                </h3>
                <span className="spacer" />
                <button className="link" onClick={() => onNavigate("projects")}>
                  {t("today.open")}
                </button>
              </div>
              {data.tasksOverdue.length + data.tasksDue.length + data.tasksDoing.length === 0 && <p className="muted small">{t("today.noTasks")}</p>}
              {data.tasksOverdue.map((x) => (
                <div className="today-row" key={`o-${x.projectId}-${x.id}`}>
                  <AlertTriangle size={13} className="overdue-icon" />
                  <span className="grow">{x.title}</span>
                  <span className="due overdue">{t("sub.overdue", { n: -(daysUntil(x.due) ?? 0) })}</span>
                </div>
              ))}
              {data.tasksDue.map((x) => {
                const n = daysUntil(x.due) ?? 0;
                return (
                  <div className="today-row" key={`d-${x.projectId}-${x.id}`}>
                    <CalendarClock size={13} className="muted" />
                    <span className="grow">{x.title}</span>
                    <span className={`due ${n <= 1 ? "soon" : ""}`}>{n === 0 ? t("sub.dueToday") : t("sub.dueIn", { n })}</span>
                  </div>
                );
              })}
              {data.tasksDoing.map((x) => (
                <div className="today-row" key={`p-${x.projectId}-${x.id}`}>
                  <span className="dot-doing" />
                  <span className="grow">{x.title}</span>
                  <span className="muted small">{x.project}</span>
                </div>
              ))}
            </section>
            )}

            {!off("mail") && (
            <section className="card">
              <div className="card-head">
                <h3>
                  <Mail size={15} /> {t("today.unread")} {data.unread.length > 0 && <em className="muted small">{data.unread.length}</em>}
                </h3>
                <span className="spacer" />
                <button className="link" onClick={() => onNavigate("mail")}>
                  {t("today.open")}
                </button>
              </div>
              {data.unread.length === 0 && <p className="muted small">{t("today.noUnread")}</p>}
              {data.unread.map((m) => (
                <div className="today-row mail-row" key={`${m.account}:${m.id}`}>
                  <b className="ellipsis">{m.from}</b>
                  <span className="ellipsis grow">{m.subject}</span>
                </div>
              ))}
            </section>
            )}

            {!off("submissions") && (
            <section className="card">
              <div className="card-head">
                <h3>
                  <Send size={15} /> {t("today.submissions")}
                </h3>
                <span className="spacer" />
                <button className="link" onClick={() => onNavigate("submissions")}>
                  {t("today.open")}
                </button>
              </div>
              {data.submissions.length === 0 && <p className="muted small">{t("today.noSubmissions")}</p>}
              {data.submissions.map((s) => {
                const n = s.deadline ? daysUntil(s.deadline) : null;
                return (
                  <div className="today-row" key={s.id}>
                    <span className={`sub-pill ${s.status}`}>{t(STATUS_KEY[s.status] ?? "sub.status.drafting")}</span>
                    <span className="grow ellipsis">{s.title}</span>
                    {n !== null && (
                      <span className={`due ${n < 0 ? "overdue" : n <= 7 ? "soon" : ""}`}>
                        {n < 0 ? t("sub.overdue", { n: -n }) : n === 0 ? t("sub.dueToday") : t("sub.dueIn", { n })}
                      </span>
                    )}
                  </div>
                );
              })}
            </section>
            )}

            {watchDl.length > 0 && !off("submissions") && (
              <section className="card">
                <div className="card-head">
                  <h3>
                    <CalendarClock size={15} /> {t("today.watch")}
                  </h3>
                  <span className="spacer" />
                  <button
                    className="link"
                    onClick={() => {
                      try {
                        localStorage.setItem("kero.subs.mode", "watch");
                      } catch {
                        /* storage unavailable */
                      }
                      onNavigate("submissions");
                    }}
                  >
                    {t("today.open")}
                  </button>
                </div>
                {watchDl.map((d) => {
                  const n = Math.ceil((new Date(d.at).getTime() - Date.now()) / 86400e3);
                  return (
                    <div className="today-row" key={d.key}>
                      <span className="grow ellipsis">
                        <b>{d.name}</b> {d.label}
                      </span>
                      <span className="muted small">{fmt.monthDay(new Date(d.at))}</span>
                      <span className={`due ${n <= 7 ? "soon" : ""}`}>{n === 0 ? t("sub.dueToday") : t("sub.dueIn", { n })}</span>
                    </div>
                  );
                })}
              </section>
            )}

            {jobs.length > 0 && !off("jobs") && (
              <section className="card">
                <div className="card-head">
                  <h3>
                    <Briefcase size={15} /> {t("today.jobs")}
                  </h3>
                  <span className="spacer" />
                  <button className="link" onClick={() => onNavigate("jobs")}>
                    {t("today.open")}
                  </button>
                </div>
                {jobs.map((j) => {
                  const n = daysUntil(j.deadline) ?? 0;
                  return (
                    <div className="today-row" key={j.id}>
                      <span className={`job-kind ${j.kind}`}>{t(`jobs.kind.${j.kind}` as TKey)}</span>
                      <span className="grow ellipsis">
                        {j.title}
                        {j.institution && <em className="muted small"> · {j.institution}</em>}
                      </span>
                      <span className={`due ${n <= 7 ? "soon" : ""}`}>{n === 0 ? t("jobs.dueToday") : t("jobs.dueIn", { n })}</span>
                    </div>
                  );
                })}
              </section>
            )}

            {!off("library") && (
            <section className="card">
              <div className="card-head">
                <h3>
                  <BookOpen size={15} /> {t("today.reading")}
                </h3>
                <span className="spacer" />
                <button className="link" onClick={() => onNavigate("library")}>
                  {t("today.open")}
                </button>
              </div>
              {data.reading.length === 0 && <p className="muted small">{t("today.noReading")}</p>}
              {data.reading.map((p) => (
                <div className="today-row" key={p.id}>
                  <span className="grow ellipsis">{p.title}</span>
                  <span className="muted small">{p.year ?? ""}</span>
                </div>
              ))}
            </section>
            )}

            {!off("journal") && (
            <section className="card">
              <div className="card-head">
                <h3>
                  <NotebookPen size={15} /> {t("today.plan")}
                </h3>
                <span className="spacer" />
                <button className="link" onClick={() => onNavigate("journal")}>
                  {data.journalToday ? t("today.openJournal") : t("today.startJournal")}
                </button>
              </div>
              {data.yesterdayPlan ? (
                <MarkdownEditor docKey={`plan:${data.date}`} value={data.yesterdayPlan.split("\n").slice(1).join("\n")} readOnly toolbar={false} className="compact" />
              ) : (
                <p className="muted small">{t("today.noPlan")}</p>
              )}
            </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
