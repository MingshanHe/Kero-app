// Today: the day's schedule with a "now" line, what's due soon, anniversaries
// and where today's time went.
import { useEffect, useMemo, useState } from "react";
import { addDays, startOfDay } from "date-fns";
import { Bell, CalendarPlus, Cloud, FlaskConical, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { useI18n } from "../i18n";
import { catColor, fmtShort, totals, useTimeData, UNCATEGORISED_COLOR } from "../lib/timeStats";
import { ym } from "../lib/dates";
import { useM } from "./context";
import { dayEntries, dueGroup } from "./data";
import { DueRow, EntryRow } from "./rows";
import { Empty, LargeTitle, Section } from "./ui";

export function TodayScreen() {
  const { t, fmt } = useI18n();
  const m = useM();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const months = useMemo(() => [ym(addDays(now, -1)), ym(now)].filter((v, i, a) => a.indexOf(v) === i), [now]);
  const { settings, marks } = useTimeData(t, months);

  const entries = useMemo(() => dayEntries(m.data, now), [m.data, now]);
  const allDay = entries.filter((e) => e.allDay);
  const timed = entries.filter((e) => !e.allDay);
  const nowIndex = timed.findIndex((e) => e.start.getTime() > now.getTime());
  const due = m.data.due.filter((d) => {
    const g = dueGroup(d, now);
    return g === "overdue" || g === "today" || g === "tomorrow" || (g === "week" && (d.due <= addDaysYmd(now, 3)));
  });
  const dueToday = m.data.due.filter((d) => dueGroup(d, now) === "today").length;
  const classes = timed.filter((e) => e.kind === "class").length;

  const tt = useMemo(() => totals(m.data.events, settings, marks, startOfDay(now), addDays(startOfDay(now), 1), now), [m.data.events, settings, marks, now]);
  const catRows = [...tt.byCat.entries()].sort((a, b) => b[1] - a[1]);

  const google = m.info.accounts.length > 0;
  const fresh = !google && !m.data.hasContent && !m.sample;
  const expDays = m.expiryMs ? Math.floor((m.expiryMs - now.getTime()) / 86400_000) : null;

  const events = entries.length - classes;
  const summary = [
    events === 1 ? t("m.n.event1") : t("m.n.events", { n: events }),
    classes ? (classes === 1 ? t("m.n.class1") : t("m.n.classes", { n: classes })) : "",
    dueToday ? (dueToday === 1 ? t("m.n.due1") : t("m.n.due", { n: dueToday })) : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="m-screen">
      <LargeTitle
        title={t("m.tab.today")}
        subtitle={`${fmt.monthDay(now)} ${fmt.weekdayLong(now)}`}
        right={
          <button className="m-icon-btn" onClick={() => void m.reload()} aria-label={t("m.refresh")}>
            {m.loading ? <Loader2 size={20} className="m-spin" /> : <RefreshCw size={20} />}
          </button>
        }
      />
      {m.sample && <SampleBanner />}
      {expDays !== null && expDays <= 2 && expDays >= 0 && (
        <div className="m-banner warn">
          <TriangleAlert size={18} />
          <span>{t("m.expirySoon", { n: expDays })}</span>
        </div>
      )}
      {!m.sample && m.permission !== "granted" && (google || m.data.hasContent) && (
        <div className="m-banner">
          <Bell size={18} />
          <span>{m.permission === "denied" ? t("m.rem.denied") : t("m.rem.ask")}</span>
          {m.permission !== "denied" && (
            <button className="m-pill-btn" onClick={() => void m.requestPermission()}>
              {t("m.rem.allow")}
            </button>
          )}
        </div>
      )}

      {fresh ? (
        <Welcome />
      ) : (
        <>
          <div className="m-summary">{summary}</div>
          {m.data.eventsError && <div className="m-banner warn small">{m.data.eventsError}</div>}
          <Section title={t("m.schedule")}>
            {allDay.length > 0 && (
              <div className="m-allday">
                {allDay.map((e) => (
                  <button key={e.key} className="m-allday-chip" style={{ borderColor: e.color }} onClick={() => e.event && m.openEvent(e.event)}>
                    <span className="m-dot" style={{ background: e.color }} />
                    {e.title}
                    {e.span && <small className="m-allday-span">{`${e.span.n}/${e.span.total}`}</small>}
                  </button>
                ))}
              </div>
            )}
            {timed.length === 0 && allDay.length === 0 && <div className="m-card-empty">{t("m.nothingToday")}</div>}
            {timed.map((e, i) => (
              <div key={e.key}>
                {i === nowIndex && <NowLine now={now} start={i === 0} />}
                <EntryRow e={e} settings={settings} marks={marks} now={now} onOpen={() => e.event && m.openEvent(e.event)} />
              </div>
            ))}
            {timed.length > 0 && nowIndex === -1 && <NowLine now={now} end />}
          </Section>

          {due.length > 0 && (
            <Section
              title={
                <span className="m-section-title-row">
                  <span>{t("m.due.title")}</span>
                  <button className="m-link small" onClick={() => m.goTab("todo")}>
                    {t("m.seeAll")}
                  </button>
                </span>
              }
            >
              {due.slice(0, 6).map((d) => (
                <DueRow key={d.key} item={d} />
              ))}
            </Section>
          )}

          {m.data.anniversaries.length > 0 && (
            <Section title={t("m.anniv")}>
              {m.data.anniversaries.slice(0, 3).map((a) => (
                <div key={a.date} className="m-anniv">
                  <span className="m-anniv-emoji">{a.mark.emoji}</span>
                  <span className="m-anniv-main">
                    <b>{a.mark.label}</b>
                    <small>{a.inDays === 0 ? t("m.anniv.today", { n: a.years }) : t("m.anniv.inDays", { n: a.inDays, years: a.years })}</small>
                  </span>
                </div>
              ))}
            </Section>
          )}

          {tt.done > 0 && (
            <Section title={`${t("m.timeToday")} · ${fmtShort(tt.done)}`}>
              <div className="m-timebar">
                {catRows.map(([id, min]) => {
                  const c = settings.categories.find((x) => x.id === id);
                  return <span key={id || "-"} style={{ flex: min, background: c ? catColor(c.color) : UNCATEGORISED_COLOR }} />;
                })}
              </div>
              <div className="m-timelegend">
                {catRows.map(([id, min]) => {
                  const c = settings.categories.find((x) => x.id === id);
                  return (
                    <span key={id || "-"}>
                      <span className="m-dot" style={{ background: c ? catColor(c.color) : UNCATEGORISED_COLOR }} />
                      {c ? c.name : t("m.uncategorised")} {fmtShort(min)}
                    </span>
                  );
                })}
              </div>
            </Section>
          )}
        </>
      )}
    </div>
  );
}

const addDaysYmd = (d: Date, n: number) => {
  const x = addDays(d, n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

function NowLine({ now, end, start }: { now: Date; end?: boolean; start?: boolean }) {
  const { t } = useI18n();
  return (
    <div className={`m-now${end ? " end" : ""}${start ? " start" : ""}`}>
      <span className="m-now-time">{`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`}</span>
      <span className="m-now-dot" />
      <span className="m-now-line" />
      <span className="m-sr">{t("m.now")}</span>
    </div>
  );
}

export function SampleBanner() {
  const { t } = useI18n();
  const m = useM();
  return (
    <div className="m-banner sample">
      <FlaskConical size={18} />
      <span>{t("m.sample.banner")}</span>
      <button className="m-pill-btn" onClick={() => m.setSample(false)}>
        {t("m.sample.exit")}
      </button>
    </div>
  );
}

function Welcome() {
  const { t } = useI18n();
  const m = useM();
  return (
    <Empty title={t("m.empty.title")} body={t("m.empty.body")}>
      <div className="m-welcome-actions">
        <button className="m-btn-fill" onClick={() => m.goTab("me", "google")}>
          <CalendarPlus size={18} /> {t("m.empty.google")}
        </button>
        <button className="m-btn-soft" onClick={() => m.goTab("me", "sync")}>
          <Cloud size={18} /> {t("m.empty.sync")}
        </button>
        <button className="m-link" onClick={() => m.setSample(true)}>
          {t("m.empty.sample")}
        </button>
      </div>
    </Empty>
  );
}
