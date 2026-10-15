// Works out the iPhone's local notifications from the data: Google events (at
// their own alert times), classes, deadlines, the morning overview, the evening
// check-in and anniversaries. iOS keeps at most 64 pending notifications, so the
// soonest win; weekly class alerts take one slot each.
import { addDays, startOfDay } from "date-fns";
import type { MobileReminder } from "../lib/api";
import { calendarKey } from "../lib/timeStats";
import { parseEventTime, ymd } from "../lib/dates";
import type { TFn } from "../i18n";
import { dayEntries, type MobileData } from "./data";
import type { ReminderPrefs } from "./prefs";

const MAX = 64;
const HORIZON_DAYS = 14;

const atTime = (day: Date, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  const d = startOfDay(day);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
};

const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** "10 分钟" / "2 小时" / "1 天" */
export function leadText(t: TFn, min: number): string {
  if (min < 60) return t("m.lead.min", { n: min });
  if (min < 1440 && min % 60 === 0) return t("m.lead.hour", { n: min / 60 });
  if (min < 1440) return t("m.lead.min", { n: min });
  return t("m.lead.day", { n: Math.round(min / 1440) });
}

export function buildReminders(data: MobileData, prefs: ReminderPrefs, t: TFn, installExpiryMs = 0, now = new Date()): MobileReminder[] {
  const nowMs = now.getTime();
  const horizon = addDays(startOfDay(now), HORIZON_DAYS).getTime();
  const once: Omit<MobileReminder, "id">[] = [];
  const weekly: Omit<MobileReminder, "id">[] = [];
  const add = (at: Date, title: string, body: string) => {
    const ms = at.getTime();
    if (ms > nowMs + 30_000 && ms < horizon) once.push({ title, body, atMs: ms });
  };

  // The install expires (free Apple ID: 7 days) — always first.
  if (installExpiryMs > nowMs) {
    add(new Date(installExpiryMs - 24 * 3600_000), t("m.n.expiryTitle"), t("m.n.expiryBody"));
    add(new Date(installExpiryMs - 2 * 3600_000), t("m.n.expiryTitle"), t("m.n.expiryBody"));
  }

  if (prefs.events) {
    const off = new Set(prefs.offCalendars);
    for (const ev of data.events) {
      if (off.has(calendarKey(ev))) continue;
      const start = parseEventTime(ev.start);
      const time = ev.allDay ? t("m.allDay") : `${hm(start)}–${hm(parseEventTime(ev.end))}`;
      for (const min of ev.reminders ?? []) {
        const lead = min === 0 ? t("m.n.startsNow") : t("m.n.startsIn", { lead: leadText(t, min) });
        add(new Date(start.getTime() - min * 60_000), ev.title, [lead, time, ev.location].filter(Boolean).join(" · "));
      }
    }
  }

  if (prefs.classes) {
    const lead = prefs.classLead;
    const today = ymd(now);
    for (const c of data.courses) {
      if (!c.slots.length || !c.startDate || !c.endDate || c.endDate < today) continue;
      const weekLeft = c.startDate <= today && c.endDate >= ymd(addDays(now, 7));
      if (weekLeft) {
        // Mid-term: one repeating alert per weekly slot.
        for (const s of c.slots) {
          if (!s.start) continue;
          const [h, m] = s.start.split(":").map(Number);
          let mins = (h || 0) * 60 + (m || 0) - lead;
          let iso = s.day;
          if (mins < 0) {
            mins += 1440;
            iso = iso === 1 ? 7 : iso - 1;
          }
          weekly.push({
            title: c.name,
            body: [t("m.n.classIn", { min: lead }), s.room].filter(Boolean).join(" · "),
            weekly: { weekday: (iso % 7) + 1, hour: Math.floor(mins / 60), minute: mins % 60 },
          });
        }
      } else {
        for (const cl of data.classes.filter((x) => x.courseId === c.id)) {
          const start = new Date(`${cl.date}T${cl.start}`);
          add(new Date(start.getTime() - lead * 60_000), cl.name, [t("m.n.classIn", { min: lead }), cl.room].filter(Boolean).join(" · "));
        }
      }
    }
  }

  for (const item of data.due) {
    if (!item.due) continue;
    const day = new Date(`${item.due}T00:00`);
    if (item.kind === "submission") {
      if (!prefs.submissions) continue;
      add(atTime(addDays(day, -7), "09:00"), item.title, t("m.n.dueIn", { n: 7 }));
      add(atTime(addDays(day, -1), "09:00"), item.title, t("m.n.dueTomorrow"));
      add(atTime(day, "09:00"), item.title, t("m.n.dueToday"));
    } else {
      if (!prefs.tasks) continue;
      const sub = item.sub ? ` · ${item.sub}` : "";
      add(atTime(addDays(day, -1), "20:00"), item.title, t("m.n.dueTomorrow") + sub);
      add(atTime(day, "09:00"), item.title, (item.time ? `${t("m.n.dueToday")} ${item.time}` : t("m.n.dueToday")) + sub);
    }
  }

  for (let i = 0; i < 3; i++) {
    const day = addDays(startOfDay(now), i);
    if (prefs.morning) {
      const entries = dayEntries(data, day);
      const timed = entries.filter((e) => !e.allDay);
      const dueN = data.due.filter((d) => d.due === ymd(day)).length;
      const first = timed[0];
      const body = entries.length || dueN
        ? [t("m.n.morningBody", { events: entries.length, due: dueN }), first ? t("m.n.first", { time: hm(first.start), title: first.title }) : ""].filter(Boolean).join(" ")
        : t("m.n.morningEmpty");
      add(atTime(day, prefs.morningAt), t("m.n.morningTitle"), body);
    }
    if (prefs.evening) add(atTime(day, prefs.eveningAt), t("m.n.eveningTitle"), t("m.n.eveningBody"));
  }

  if (prefs.anniversaries) {
    for (const a of data.anniversaries) {
      add(atTime(addDays(startOfDay(now), a.inDays), "09:00"), `${a.mark.emoji} ${a.mark.label}`.trim(), t("m.n.anniv", { n: a.years }));
    }
  }

  once.sort((a, b) => (a.atMs ?? 0) - (b.atMs ?? 0));
  const all = [...weekly.slice(0, MAX), ...once].slice(0, MAX);
  return all.map((r, i) => ({ ...r, id: i + 1 }));
}
