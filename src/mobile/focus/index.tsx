// Focus: a countdown you can walk away from. Pick a length, start, and come
// back when it is done; the session is logged the way the computer logs its own.
import "./focus.css";
import { useEffect, useRef, useState } from "react";
import { addDays } from "date-fns";
import { Pause, Play, Square, Timer } from "lucide-react";
import { useI18n, type TFn } from "../../i18n";
import { hm, ymd } from "../../lib/dates";
import { minutesByDay, mmss, sessionsBetween } from "../../lib/focus";
import { setFocusNames } from "../../lib/focusCalendar";
import type { FocusSession } from "../../lib/types";
import { useM } from "../context";
import type { HubModule } from "../modules";
import { useNav } from "../nav";
import { invalidate, useLoad } from "../store";
import { Btn, Card, Field, Item, List, Note, Page, Sec, Stat, toast } from "../ui";
import { focusCalTarget, onFocusDone, pauseFocus, remainingMs, resumeFocus, startFocus, stopFocus, takeFocusDone, usePhoneFocus, type PhoneFocus } from "./timer";

type Preset = "25" | "50" | "custom";
const PRESETS: Preset[] = ["25", "50", "custom"];
const MAX_MINUTES = 240;
const R = 108;
const RING = 2 * Math.PI * R;

/** "45 分钟" / "1 小时 20 分钟" */
const dur = (t: TFn, min: number) => (min < 60 ? t("k.dur.min", { n: min }) : min % 60 ? t("k.dur.hourMin", { h: Math.floor(min / 60), n: min % 60 }) : t("k.dur.hour", { h: min / 60 }));

const dayOf = (s: FocusSession) => ymd(new Date(s.start));
const endOf = (s: FocusSession) => (s.end ? new Date(s.end) : new Date(new Date(s.start).getTime() + s.minutes * 60_000));

/** The timer, and a word on the screen when a session ends (whichever focus block is showing says it). */
function useTimer(): PhoneFocus {
  const { t } = useI18n();
  const m = useM();
  const s = usePhoneFocus();
  const reload = useRef(m.reload);
  reload.current = m.reload;
  useEffect(() => {
    setFocusNames({ cal: t("focus.calName"), focus: t("focus.word") });
    const tell = () => {
      const d = takeFocusDone();
      if (!d) return;
      toast(d.logged ? t("k.focus.logged", { n: d.minutes }) : t("k.focus.tooShort"));
      if (d.logged) {
        invalidate("focus.");
        void reload.current();
      }
    };
    tell();
    return onFocusDone(tell);
  }, [t]);
  return s;
}

/** The sessions of the last seven days, today included. */
function useWeek() {
  const today = ymd(new Date());
  const from = ymd(addDays(new Date(), -6));
  return useLoad(`focus.week.${today}`, () => sessionsBetween(from, today));
}

const minutesToday = (sessions: FocusSession[] | undefined) => {
  const today = ymd(new Date());
  return (sessions ?? []).filter((s) => dayOf(s) === today).reduce((n, s) => n + s.minutes, 0);
};

function FocusPage() {
  const { t, fmt } = useI18n();
  const m = useM();
  const s = useTimer();
  const { data: sessions } = useWeek();
  const [preset, setPreset] = useState<Preset>(() => (s.minutes === 25 ? "25" : s.minutes === 50 ? "50" : "custom"));
  const [custom, setCustom] = useState(() => String(s.minutes));
  const [label, setLabel] = useState("");
  const [projectId, setProjectId] = useState("");
  const projects = m.data.projects;

  const typed = Math.round(Number(custom));
  const minutes = preset === "custom" ? (typed >= 1 && typed <= MAX_MINUTES ? typed : 0) : Number(preset);
  const left = remainingMs(s);
  const frac = s.running ? (s.total ? left / s.total : 0) : 1;

  const start = () => {
    if (!minutes) return;
    const p = projects.find((x) => x.id === projectId);
    startFocus(minutes, label.trim() || p?.name || "", p?.id ?? "", focusCalTarget(m.data.calendars));
  };

  const now = new Date();
  const today = ymd(now);
  const todays = (sessions ?? []).filter((x) => dayOf(x) === today).sort((a, b) => b.start.localeCompare(a.start));
  const byDay = minutesByDay(sessions ?? []);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(now, i - 6);
    return { date, key: ymd(date), min: byDay.get(ymd(date)) ?? 0 };
  });
  const most = Math.max(1, ...days.map((d) => d.min));
  const weekTotal = days.reduce((n, d) => n + d.min, 0);

  return (
    <Page title={t("k.mod.focus")}>
      <div className="k-focus-ring">
        <svg viewBox="0 0 240 240" aria-hidden="true">
          <circle className="k-focus-track" cx="120" cy="120" r={R} />
          <circle className="k-focus-arc" cx="120" cy="120" r={R} strokeDasharray={RING} strokeDashoffset={RING * (1 - frac)} />
        </svg>
        <div className="k-focus-center">
          <div className="k-focus-time">{s.running ? mmss(left) : minutes ? `${minutes}:00` : "–"}</div>
          <div className="k-focus-state">{s.running ? (s.paused ? t("k.focus.paused") : t("k.focus.running")) : t("k.focus.ready")}</div>
          {s.running && s.label && <div className="k-focus-label">{s.label}</div>}
        </div>
      </div>

      {s.running ? (
        <>
          <div className="k-focus-actions">
            {s.paused ? (
              <Btn kind="fill" icon={<Play size={17} />} onClick={resumeFocus}>
                {t("k.focus.resume")}
              </Btn>
            ) : (
              <Btn kind="soft" icon={<Pause size={17} />} onClick={pauseFocus}>
                {t("k.focus.pause")}
              </Btn>
            )}
            <Btn kind="ghost" icon={<Square size={15} />} onClick={() => void stopFocus()}>
              {t("k.focus.stop")}
            </Btn>
          </div>
          <div className="k-focus-hint">
            <Note>{t("k.focus.stopHint")}</Note>
          </div>
        </>
      ) : (
        <>
          <div className="k-focus-presets">
            {PRESETS.map((p) => (
              <button key={p} className={preset === p ? "on" : ""} onClick={() => setPreset(p)}>
                {p === "custom" ? t("k.focus.custom") : t("k.dur.min", { n: Number(p) })}
              </button>
            ))}
          </div>
          <div className="k-card flush">
            {preset === "custom" && (
              <Field label={t("k.focus.minutes")}>
                <input type="number" inputMode="numeric" min={1} max={MAX_MINUTES} value={custom} onChange={(e) => setCustom(e.target.value)} />
              </Field>
            )}
            <Field label={t("k.focus.what")}>
              <input value={label} placeholder={t("k.focus.whatPh")} onChange={(e) => setLabel(e.target.value)} />
            </Field>
            {projects.length > 0 && (
              <Field label={t("k.focus.project")}>
                <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  <option value="">{t("k.focus.noProject")}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          <div className="k-focus-go">
            <Btn kind="fill" wide icon={<Play size={18} />} disabled={!minutes} onClick={start}>
              {t("k.focus.start")}
            </Btn>
          </div>
        </>
      )}

      <Sec title={todays.length ? `${t("k.focus.today")} · ${dur(t, minutesToday(sessions))}` : t("k.focus.today")}>
        {todays.length ? (
          <List>
            {todays.slice(0, 8).map((x) => (
              <Item key={x.id ?? x.start} title={x.label || t("focus.word")} sub={`${hm(new Date(x.start))}–${hm(endOf(x))}`} value={dur(t, x.minutes)} />
            ))}
          </List>
        ) : (
          <Card tone="plain">
            <span className="k-mute">{t("k.focus.noneToday")}</span>
          </Card>
        )}
      </Sec>

      <Sec title={weekTotal ? `${t("k.focus.week")} · ${dur(t, weekTotal)}` : t("k.focus.week")}>
        <Card>
          <div className="k-focus-bars">
            {days.map((d) => (
              <div key={d.key} className={`k-focus-bar${d.key === today ? " today" : ""}`}>
                <small>{d.min || ""}</small>
                <div className="k-focus-bar-track">
                  <i style={{ height: `${Math.round((d.min / most) * 100)}%` }} />
                </div>
                <span>{fmt.weekdayShort(d.date)}</span>
              </div>
            ))}
          </div>
        </Card>
        {weekTotal > 0 && <Note>{t("k.focus.weekHint")}</Note>}
      </Sec>
    </Page>
  );
}

/** On Today: the countdown while it runs; otherwise today's minutes and a one-tap start. */
function FocusTile() {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const s = useTimer();
  const { data: sessions } = useWeek();
  const open = () => nav.push(() => <FocusPage />);
  if (s.running) return <Stat label={s.paused ? t("k.focus.paused") : t("k.focus.running")} value={mmss(remainingMs(s))} sub={s.label || undefined} onClick={open} />;
  return (
    <div className="k-card k-stat">
      <button className="k-focus-tilehead" onClick={open}>
        <div className="k-stat-label">{t("k.focus.tile")}</div>
        <div className="k-stat-value">{dur(t, minutesToday(sessions))}</div>
      </button>
      <Btn small kind="soft" icon={<Play size={14} />} onClick={() => startFocus(25, "", "", focusCalTarget(m.data.calendars))}>
        {t("k.focus.start25")}
      </Btn>
    </div>
  );
}

function FocusInfo() {
  const { t } = useI18n();
  const s = useTimer();
  const { data: sessions } = useWeek();
  if (s.running) return <>{mmss(remainingMs(s))}</>;
  const n = minutesToday(sessions);
  return <>{n ? t("k.focus.todayN", { t: dur(t, n) }) : t("k.focus.noneShort")}</>;
}

export const focusModule: HubModule = {
  id: "focus",
  icon: Timer,
  title: "k.mod.focus",
  open: (nav) => nav.push(() => <FocusPage />),
  Info: FocusInfo,
  Tile: FocusTile,
};
