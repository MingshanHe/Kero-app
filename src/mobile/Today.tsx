// Today: what comes next, what has to be done today, the tiles and blocks the
// modules add (focus, papers, your own cards), then the dashboard (today/).
import "./today/today.css";
import { useEffect, useMemo, useState } from "react";
import { addDays } from "date-fns";
import { Bell, CalendarPlus, FlaskConical, RefreshCw, TriangleAlert } from "lucide-react";
import { useI18n, type TKey } from "../i18n";
import { useTimeData } from "../lib/timeStats";
import { ym, ymd } from "../lib/dates";
import { useM } from "./context";
import { dayEntries, dueGroup, type DayEntry } from "./data";
import { useModules } from "./layout";
import { useNav } from "./nav";
import { DueRow, EntryRow, hm } from "./rows";
import { AccountsPage } from "./Settings";
import { Dashboard } from "./today/Dashboard";
import { Btn, Card, Empty, IconBtn, List, Page, Sec } from "./ui";

const greeting = (h: number): TKey => (h < 5 ? "k.today.night" : h < 11 ? "k.today.morning" : h < 13 ? "k.today.noon" : h < 18 ? "k.today.afternoon" : "k.today.evening");

export function TodayScreen() {
  const { t, fmt } = useI18n();
  const m = useM();
  const nav = useNav();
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
  const live = timed.find((e) => e.start.getTime() <= now.getTime() && e.end.getTime() > now.getTime());
  const next = timed.find((e) => e.start.getTime() > now.getTime());
  const focusOn: DayEntry | undefined = live ?? next;
  const upcoming = timed.filter((e) => e.end.getTime() > now.getTime() && e !== focusOn);
  const past = timed.filter((e) => e.end.getTime() <= now.getTime());

  const soon = ymd(addDays(now, 3));
  const due = m.data.due.filter((d) => {
    const g = dueGroup(d, now);
    return g === "overdue" || g === "today" || g === "tomorrow" || (g === "week" && d.due <= soon);
  });

  const google = m.info.accounts.length > 0;
  const fresh = !google && !m.data.hasContent && !m.sample;
  const expDays = m.expiryMs ? Math.floor((m.expiryMs - now.getTime()) / 86400_000) : null;

  const mods = useModules();
  const Companion = mods.find((x) => x.Companion)?.Companion;
  const tiles = mods.filter((x) => x.Tile);
  const sections = mods.filter((x) => x.Section);

  // The pet and refresh sit on the date's line, so the greeting keeps the full width in every language.
  return (
    <Page
      title={t(greeting(now.getHours()))}
      eyebrow={
        <div className="k-td-top">
          <span className="k-td-date">{`${fmt.monthDay(now)} ${fmt.weekdayLong(now)}`}</span>
          {Companion && <Companion />}
          <IconBtn icon={<RefreshCw size={18} className={m.loading ? "m-spin" : undefined} />} label={t("m.refresh")} onClick={() => void m.reload()} />
        </div>
      }
    >
      {m.sample && <SampleBanner />}
      {expDays !== null && expDays <= 2 && expDays >= 0 && (
        <div className="k-banner warn">
          <TriangleAlert size={18} />
          <span>{t("m.expirySoon", { n: expDays })}</span>
        </div>
      )}
      {!m.sample && m.permission !== "granted" && (google || m.data.hasContent) && (
        <div className="k-banner">
          <Bell size={18} />
          <span>{m.permission === "denied" ? t("m.rem.denied") : t("m.rem.ask")}</span>
          {m.permission !== "denied" && (
            <Btn small kind="soft" onClick={() => void m.requestPermission()}>
              {t("m.rem.allow")}
            </Btn>
          )}
        </div>
      )}

      {fresh ? (
        <Empty title={t("m.empty.title")} body={t("m.empty.body")}>
          <Btn kind="fill" icon={<CalendarPlus size={18} />} onClick={() => nav.push(() => <AccountsPage />)}>
            {t("k.today.connect")}
          </Btn>
          <Btn kind="ghost" onClick={() => m.setSample(true)}>
            {t("m.empty.sample")}
          </Btn>
        </Empty>
      ) : (
        <>
          {m.data.eventsError && <div className="k-banner warn">{m.data.eventsError}</div>}

          {focusOn ? (
            <Card tone="tint" onClick={() => focusOn.event && m.openEvent(focusOn.event)}>
              <div className="k-next-label">{focusOn === live ? t("k.today.nowUntil", { t: hm(focusOn.end) }) : t("k.today.nextIn", { t: untilText(focusOn.start, now, t) })}</div>
              <div className="k-next-title">{focusOn.title}</div>
              <div className="k-next-meta">{[`${hm(focusOn.start)}–${hm(focusOn.end)}`, focusOn.sub].filter(Boolean).join(" · ")}</div>
            </Card>
          ) : (
            <Card tone="plain">
              <span className="k-mute">{timed.length ? t("k.today.doneForToday") : t("k.today.free")}</span>
            </Card>
          )}

          {(upcoming.length > 0 || allDay.length > 0) && (
            <Sec title={t("k.today.later")}>
              <div className="k-card flush">
                {allDay.length > 0 && (
                  <div className="k-allday">
                    {allDay.map((e) => (
                      <button key={e.key} onClick={() => e.event && m.openEvent(e.event)}>
                        <i style={{ background: e.color }} />
                        {e.title}
                        {e.span && <small className="k-mute">{`${e.span.n}/${e.span.total}`}</small>}
                      </button>
                    ))}
                  </div>
                )}
                {upcoming.map((e) => (
                  <EntryRow key={e.key} e={e} settings={settings} marks={marks} now={now} onOpen={() => e.event && m.openEvent(e.event)} />
                ))}
              </div>
            </Sec>
          )}
          {past.length > 0 && <div className="k-past">{`${t("k.today.past")} · ${past.map((e) => e.title).join(" · ")}`}</div>}

          <Sec
            title={`${t("k.today.todo")}${due.length ? ` · ${due.length}` : ""}`}
            action={
              <button onClick={() => m.goTab("plan")}>
                {t("m.seeAll")}
              </button>
            }
          >
            {due.length ? (
              <List>
                {due.slice(0, 5).map((d) => (
                  <DueRow key={d.key} item={d} />
                ))}
              </List>
            ) : (
              <Card tone="plain">
                <span className="k-mute">{t("k.today.todoNone")}</span>
              </Card>
            )}
          </Sec>

          {tiles.length > 0 && (
            <Sec>
              <div className="k-grid2">
                {tiles.map((x) => {
                  const Tile = x.Tile!;
                  return <Tile key={x.id} />;
                })}
              </div>
            </Sec>
          )}

          {sections.map((x) => {
            const Section = x.Section!;
            return <Section key={x.id} />;
          })}

          <Dashboard now={now} settings={settings} marks={marks} />
        </>
      )}
    </Page>
  );
}

/** "10 分钟" / "2 小时 5 分钟" until `at`. */
function untilText(at: Date, now: Date, t: (k: TKey, v?: Record<string, string | number>) => string): string {
  const min = Math.max(1, Math.round((at.getTime() - now.getTime()) / 60_000));
  if (min < 60) return t("k.dur.min", { n: min });
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? t("k.dur.hourMin", { h, n: r }) : t("k.dur.hour", { h });
}

export function SampleBanner() {
  const { t } = useI18n();
  const m = useM();
  return (
    <div className="k-banner">
      <FlaskConical size={18} />
      <span>{t("m.sample.banner")}</span>
      <Btn small kind="ghost" onClick={() => m.setSample(false)}>
        {t("m.sample.exit")}
      </Btn>
    </div>
  );
}
