// The home-screen widget's data: what's left today and what's due soon,
// already formatted in the app's language. The Swift widget only draws it.
import { addDays, startOfDay } from "date-fns";
import { api } from "../lib/api";
import type { Fmt, TFn } from "../i18n";
import { dayEntries, dueInDays, type MobileData } from "./data";

const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export function dueLabel(t: TFn, n: number | null): string {
  if (n === null) return "";
  if (n < 0) return t("m.due.daysAgo", { n: -n });
  if (n === 0) return t("m.due.today");
  if (n === 1) return t("m.due.tomorrow");
  return t("m.due.inDays", { n });
}

export function buildWidget(data: MobileData, t: TFn, fmt: Fmt, now = new Date()) {
  const items = dayEntries(data, now)
    .filter((e) => e.allDay || e.end.getTime() > now.getTime())
    .slice(0, 8)
    .map((e) => ({
      title: e.title,
      time: e.allDay ? t("m.allDay") : e.span && e.span.n > 1 ? `→${hm(e.end)}` : hm(e.start),
      sub: [e.span ? t("cal.dayOf", { n: e.span.n, total: e.span.total }) : "", e.sub].filter(Boolean).join(" · ") || undefined,
      color: e.color,
      kind: e.kind,
      startMs: e.allDay ? undefined : e.start.getTime(),
      endMs: e.allDay ? startOfDay(addDays(now, 1)).getTime() : Math.min(e.end.getTime(), startOfDay(addDays(now, 1)).getTime()),
    }));
  const due = data.due
    .filter((d) => d.due && (dueInDays(d, now) ?? 99) <= 7)
    .slice(0, 6)
    .map((d) => {
      const n = dueInDays(d, now);
      return { title: d.title, time: dueLabel(t, n), sub: d.sub || undefined, color: d.color, kind: "due", overdue: (n ?? 0) < 0 };
    });
  return {
    updatedAt: Date.now(),
    heading: `${fmt.monthDay(now)} ${fmt.weekdayShort(now)}`,
    todayLabel: t("m.tab.today"),
    dueLabel: t("m.due.title"),
    emptyText: t("m.widget.empty"),
    allDoneText: t("m.widget.allDone"),
    items,
    due,
  };
}

export async function pushWidget(data: MobileData, t: TFn, fmt: Fmt) {
  try {
    await api.mobileWidget(JSON.stringify(buildWidget(data, t, fmt)));
  } catch {
    /* not on iPhone / widget missing */
  }
}
