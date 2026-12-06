// One week looked back on: its numbers, its milestones, what comes next week,
// the days written in the journal, and the weekly report — the same file the
// computer keeps (weekly/<year>/<week>.md), written here by hand or by the AI.
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays } from "date-fns";
import { PenLine, Sparkles } from "lucide-react";
import { useI18n, type TFn } from "../../i18n";
import { runAi, type AiRun } from "../../lib/ai";
import { api, errorText } from "../../lib/api";
import { fromYmd, weekKey, ymd } from "../../lib/dates";
import { sessionsBetween } from "../../lib/focus";
import { daysBetween } from "../../lib/plan";
import { today as todayStr } from "../../lib/records";
import { catColor, eventsBetween, fmtMinutes, monthsBetween, totals, totalsText, useTimeData } from "../../lib/timeStats";
import { AiSettingsPage, useAiReady } from "../assistant/ai";
import { openBoard } from "../board";
import { useM } from "../context";
import { preview, Prose } from "../journal/prose";
import { Markdown } from "../Markdown";
import { useNav } from "../nav";
import { DueRow } from "../rows";
import { SubmissionDetail } from "../submissions/Detail";
import { invalidate, useLoad } from "../store";
import { Btn, Card, Dot, Item, List, Loading, Note, Page, Sec, toast } from "../ui";
import { dueLabel } from "../widget";
import { isLate, loadPlan, milestoneSub, milestonesOf, PLAN_KEY, WEEKLY_PREFIX, weeklyKey, type Milestone } from "./data";
import { JournalDayPage, WeeklyEditor } from "./JournalDay";
import { MilestoneRow } from "./marks";

/** "45" minutes or "3.3" hours: a big number and its unit. */
function clock(min: number, t: TFn): { value: string; unit: string } {
  return min < 60 ? { value: String(Math.round(min)), unit: t("k.plan2.unit.min") } : { value: String(Math.round(min / 6) / 10), unit: t("k.plan2.unit.hour") };
}

function Num({ label, value, unit, sub }: { label: string; value: string; unit: string; sub?: string }) {
  return (
    <div className="k-card k-plan-num">
      <div className="k-plan-num-label">{label}</div>
      <div className="k-plan-num-value">
        <b className="k-serif k-num">{value}</b>
        <span>{unit}</span>
      </div>
      {sub && <div className="k-plan-num-sub">{sub}</div>}
    </div>
  );
}

/** `start`: the Monday of the week (yyyy-MM-dd). */
export function WeekPage({ start }: { start: string }) {
  const { t, fmt, lang } = useI18n();
  const m = useM();
  const nav = useNav();
  const aiReady = useAiReady();
  const d0 = fromYmd(start);
  const d7 = addDays(d0, 7);
  const end = ymd(addDays(d0, 6));
  const week = weekKey(d0);
  const todayS = todayStr();
  const started = start <= todayS;

  const plan = useLoad(PLAN_KEY, loadPlan);
  const journal = useLoad(`journal.plan.docs.${start}`, async () => (await api.journalRange(start, end)).filter((d) => d.content.trim()));
  const focus = useLoad(`focus.plan.${start}`, () => sessionsBetween(start, end));
  const events = useLoad(`plan.events.${start}`, () => eventsBetween(d0, d7));
  const report = useLoad(weeklyKey(week), () => api.weeklyRead(week));
  const months = useMemo(() => monthsBetween(d0, d7), [start]); // eslint-disable-line react-hooks/exhaustive-deps
  const time = useTimeData(t, months);
  const tt = useMemo(() => (events.data ? totals(events.data, time.settings, time.marks, d0, d7) : null), [events.data, time.settings, time.marks, start]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = plan.data?.items;
  const milestones = useMemo(() => milestonesOf(m.data.submissions, items ?? []), [m.data.submissions, items]);
  const projectName = (id: string) => m.data.projects.find((p) => p.id === id)?.name ?? "";
  const tasksDone = (items ?? []).filter((it) => it.kind === "task" && it.state === "done" && it.doneOn >= start && it.doneOn <= end);
  const focusMin = (focus.data ?? []).reduce((s, x) => s + x.minutes, 0);
  const docs = journal.data ?? [];
  const cats: [string, number][] = tt ? [...tt.byCat.entries()].filter(([, min]) => min > 0).sort((a, b) => b[1] - a[1]) : [];

  // This week's milestones, then what the week after asks for.
  const inWeek = milestones.filter((x) => x.day >= start && x.day <= end);
  const next0 = ymd(d7);
  const next6 = ymd(addDays(d0, 13));
  const nextMs = milestones.filter((x) => !x.done && x.day >= next0 && x.day <= next6);
  const shown = new Set(nextMs.map((x) => x.dueKey));
  const nextDue = m.data.due.filter((d) => d.due >= next0 && d.due <= next6 && !shown.has(d.key));

  const openMilestone = (x: Milestone) => (x.submissionId ? nav.push(() => <SubmissionDetail id={x.submissionId} />) : openBoard(nav, x.projectId));
  const milestoneRow = (x: Milestone) => (
    <MilestoneRow
      key={x.key}
      ms={x}
      sub={`${fmt.monthDay(fromYmd(x.day))} · ${milestoneSub(x, t, projectName(x.projectId))}`}
      late={isLate(x, todayS)}
      trail={x.done ? t("k.plan2.ms.reached") : dueLabel(t, daysBetween(todayS, x.day))}
      onOpen={() => openMilestone(x)}
    />
  );

  // ------------------------------------------------------------ the weekly report
  const reportText = report.data ?? "";
  const hasReport = reportText.trim().length > 0;
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useRef<AiRun | null>(null);
  const stopped = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      run.current?.cancel();
    };
  }, []);

  /** What the AI is given: the template, the week's journal, its numbers and the report so far (as on the computer). */
  const aiContext = (template: string) =>
    [
      `Weekly report template:\n${template}`,
      `Daily journal entries of this week:\n${docs.map((d) => `=== ${d.date} ===\n${d.content}`).join("\n\n")}`,
      tasksDone.length ? `Tasks finished this week:\n${tasksDone.map((it) => `- ${projectName(it.projectId)} / ${it.title}`).join("\n")}` : "",
      inWeek.length ? `Milestones of this week:\n${inWeek.map((x) => `- ${x.day} ${x.title} (${x.done ? "reached" : "open"})`).join("\n")}` : "",
      focusMin ? `Focus time this week: ${fmtMinutes(focusMin)}` : "",
      tt && tt.done ? `Time spent this week by category (completed calendar events): ${totalsText(tt, time.settings, t("time.uncategorised"))}` : "",
      `Current weekly report draft:\n${reportText}`,
    ]
      .filter(Boolean)
      .join("\n\n");

  const write = async () => {
    if (busy) return;
    setBusy(true);
    setDraft("");
    stopped.current = false;
    let got = "";
    try {
      const template = await api.weeklyTemplate(week, lang).catch(() => "");
      const r = runAi({
        messages: [{ role: "user", content: t("ai.prompt.weekly", { week }) }],
        context: aiContext(template),
        onDelta: (full) => {
          got = full;
          if (here.current) setDraft(full);
        },
      });
      run.current = r;
      got = await r.promise;
      if (!here.current) return;
      if (got.trim()) setDraft(got);
      else {
        setDraft(null);
        toast(t("k.plan2.ai.empty"));
      }
    } catch (e) {
      if (!here.current) return;
      // Stopped by hand: what was written so far stays.
      if (stopped.current && got.trim()) setDraft(got);
      else {
        setDraft(null);
        if (!stopped.current) toast(errorText(e));
      }
    } finally {
      run.current = null;
      if (here.current) setBusy(false);
    }
  };

  const stop = () => {
    stopped.current = true;
    run.current?.cancel();
  };

  const keep = async (how: "replace" | "append") => {
    const text = (draft ?? "").trim();
    if (!text) return;
    const old = reportText.trimEnd();
    const next = how === "append" && old ? `${old}\n\n${text}\n` : `${text}\n`;
    try {
      await api.weeklyWrite(week, next);
      report.set(next);
      invalidate(WEEKLY_PREFIX);
      setDraft(null);
      toast(t("m.cap.saved"));
    } catch (e) {
      toast(errorText(e));
    }
  };

  const focusNum = clock(focusMin, t);
  const timeNum = clock(tt?.done ?? 0, t);

  return (
    <Page title={`${fmt.monthDay(d0)} – ${fmt.monthDay(addDays(d0, 6))}`}>
      {started ? (
        <div className="k-plan-nums">
          {tt && tt.doneCount + tt.plannedCount > 0 && <Num label={t("k.plan2.kind.schedule")} value={timeNum.value} unit={timeNum.unit} sub={t("k.plan2.num.eventsDone", { n: tt.doneCount })} />}
          {plan.data && <Num label={t("k.plan2.num.tasks")} value={String(tasksDone.length)} unit={t("k.plan2.unit.items")} />}
          {focus.data && focusMin > 0 && <Num label={t("k.mod.focus")} value={focusNum.value} unit={focusNum.unit} />}
          {journal.data && <Num label={t("k.mod.journal")} value={String(docs.length)} unit={t("k.plan2.unit.ofWeek")} />}
        </div>
      ) : (
        <Note>{t("k.plan2.week.future")}</Note>
      )}

      {cats.length > 0 && tt && (
        <Sec title={t("time.distribution")}>
          <Card>
            {cats.map(([id, min]) => {
              const c = time.settings.categories.find((x) => x.id === id);
              return (
                <div key={id || "-"} className="k-plan-cat">
                  <span className="k-plan-cat-name">
                    <Dot color={catColor(c?.color)} />
                    <span>{c ? `${c.emoji ? `${c.emoji} ` : ""}${c.name}` : t("time.uncategorised")}</span>
                  </span>
                  <span className="k-plan-bar">
                    <i style={{ width: `${Math.max(2, Math.round((min / cats[0][1]) * 100))}%` }} />
                  </span>
                  <span className="k-plan-cat-val k-num">{fmtMinutes(min)}</span>
                </div>
              );
            })}
          </Card>
        </Sec>
      )}

      {inWeek.length > 0 && (
        <Sec title={t("k.plan2.kind.milestone")}>
          <List>{inWeek.map(milestoneRow)}</List>
        </Sec>
      )}

      {nextMs.length + nextDue.length > 0 && (
        <Sec title={t(start <= todayS && todayS <= end ? "k.plan2.week.next" : "k.plan2.week.after")}>
          <List>
            {nextMs.map(milestoneRow)}
            {nextDue.map((d) => (
              <DueRow key={d.key} item={d} />
            ))}
          </List>
        </Sec>
      )}

      {docs.length > 0 && (
        <Sec title={t("k.plan2.week.journal")}>
          <List>
            {docs.map((d) => {
              const date = fromYmd(d.date);
              return <Item key={d.date} title={`${fmt.monthDay(date)} ${fmt.weekdayShort(date)}`} sub={preview(d.content) || undefined} chevron onClick={() => nav.push(() => <JournalDayPage day={d.date} />)} />;
            })}
          </List>
        </Sec>
      )}

      {(started || hasReport) && (
        <Sec title={t("k.plan2.weekly")}>
          {draft !== null ? (
            <>
              <Card>
                <div className="k-plan-draft-head">{t(busy ? "k.plan2.ai.writing" : "k.plan2.ai.draft")}</div>
                {draft.trim() ? <Markdown text={draft} /> : <Loading />}
              </Card>
              <div className="k-plan-actions">
                {busy ? (
                  <Btn kind="soft" wide onClick={stop}>
                    {t("ai.stop")}
                  </Btn>
                ) : (
                  <>
                    {hasReport ? (
                      <>
                        <Btn kind="fill" onClick={() => void keep("append")}>
                          {t("k.plan2.ai.append")}
                        </Btn>
                        <Btn kind="soft" onClick={() => void keep("replace")}>
                          {t("k.plan2.ai.replace")}
                        </Btn>
                      </>
                    ) : (
                      <Btn kind="fill" onClick={() => void keep("replace")}>
                        {t("k.plan2.ai.save")}
                      </Btn>
                    )}
                    <Btn kind="ghost" onClick={() => setDraft(null)}>
                      {t("k.plan2.ai.discard")}
                    </Btn>
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              {hasReport ? (
                <Card>
                  <Prose text={reportText} dir={`weekly/${week.slice(0, 4)}`} />
                </Card>
              ) : report.data === undefined && report.loading ? (
                <Loading />
              ) : (
                <Card tone="plain">
                  <span className="k-mute">{t("k.plan2.week.none")}</span>
                </Card>
              )}
              {started && (
                <div className="k-plan-actions">
                  {aiReady ? (
                    docs.length > 0 && (
                      <Btn kind={hasReport ? "soft" : "fill"} icon={<Sparkles size={16} />} onClick={() => void write()}>
                        {t(hasReport ? "k.plan2.ai.rewrite" : "k.plan2.ai.write")}
                      </Btn>
                    )
                  ) : (
                    <Btn kind="soft" icon={<Sparkles size={16} />} onClick={() => nav.push(() => <AiSettingsPage />)}>
                      {t("k.plan2.ai.setup")}
                    </Btn>
                  )}
                  <Btn kind="soft" icon={<PenLine size={16} />} onClick={() => nav.push(() => <WeeklyEditor week={week} />)}>
                    {t(hasReport ? "k.plan2.self.edit" : "k.plan2.self.write")}
                  </Btn>
                </div>
              )}
              {started && !aiReady && <Note>{t("k.plan2.ai.need")}</Note>}
              {started && aiReady && docs.length === 0 && journal.data !== undefined && <Note>{t("k.plan2.ai.noJournal")}</Note>}
            </>
          )}
        </Sec>
      )}
    </Page>
  );
}
