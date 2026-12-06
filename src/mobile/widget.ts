// The home-screen widgets' data: what's left today and what's due soon, the pet
// (widgets/pet.ts) and the research board (widgets/board.ts), already worked out and
// in the app's language. The Swift widgets only draw it. Taps made on the widgets'
// buttons while Kero was closed are done first (widgets/actions.ts), so the picture
// sent is always what the app itself says — never what a widget guessed.
import { addDays, startOfDay } from "date-fns";
import { api, isTauri } from "../lib/api";
import type { Fmt, TFn } from "../i18n";
import { setTestHatch } from "../lib/pet/engine";
import { dayEntries, dueInDays, type MobileData } from "./data";
import { petOff } from "./pet/shared";
import { applyWidgetActions } from "./widgets/actions";
import { boardPart, type BoardPart } from "./widgets/board";
import { petPart } from "./widgets/pet";

const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export function dueLabel(t: TFn, n: number | null): string {
  if (n === null) return "";
  if (n < 0) return t("m.due.daysAgo", { n: -n });
  if (n === 0) return t("m.due.today");
  if (n === 1) return t("m.due.tomorrow");
  return t("m.due.inDays", { n });
}

/** Today's schedule and what is due (the first widget; the pet and the board are added by `pushWidget`). */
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
      return {
        title: d.title,
        time: dueLabel(t, n),
        sub: d.sub || undefined,
        color: d.color,
        kind: "due",
        overdue: (n ?? 0) < 0,
        // With its key it can be ticked off on the widget (a submission has no done state).
        key: d.kind === "submission" ? undefined : d.key,
      };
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

export interface WidgetOpts {
  /** The app's version: beta builds hatch eggs sooner, and the pet shown must agree. */
  version?: string;
  /** Load the app's data again (after items were ticked off on a widget). */
  reload?: () => void | Promise<void>;
}

// The board's numbers are read from several files: once per load of the app's data is enough.
let boardAt = -1;
let boardKept: BoardPart | undefined;

async function boardFor(data: MobileData, t: TFn): Promise<BoardPart | undefined> {
  if (boardAt !== data.loadedAt || !boardKept) {
    boardKept = await boardPart(data, t).catch(() => undefined);
    boardAt = data.loadedAt;
  }
  return boardKept;
}

async function push(data: MobileData, t: TFn, fmt: Fmt, opts: WidgetOpts) {
  if (opts.version) setTestHatch(opts.version);
  const applied = await applyWidgetActions(data).catch(() => ({ done: [] as string[], pet: false }));
  const [pet, board] = await Promise.all([petPart(t).catch(() => undefined), boardFor(data, t)]);
  const base = buildWidget(data, t, fmt);
  const snapshot = {
    ...base,
    // Ticked on a widget a moment ago: gone, although `data` has not been loaded again yet.
    due: base.due.filter((d) => !d.key || !applied.done.includes(d.key)),
    pet,
    petNone: petOff() ? t("k.wg.pet.off") : t("k.wg.pet.none"),
    board,
  };
  await api.mobileWidget(JSON.stringify(snapshot));
  if (applied.done.length) void opts.reload?.();
}

let queue: Promise<void> = Promise.resolve();

/**
 * Do what was tapped on the widgets, then send them a fresh picture. One at a time, in the
 * order asked. Does nothing outside the app (the browser preview has no widgets).
 */
export function pushWidget(data: MobileData, t: TFn, fmt: Fmt, opts: WidgetOpts = {}): Promise<void> {
  if (!isTauri) return Promise.resolve();
  queue = queue
    .then(() => push(data, t, fmt, opts))
    .catch(() => {
      /* not on iPhone / widget missing */
    });
  return queue;
}

/**
 * While the app runs: taps made on the widgets come in when Kero comes to the front, and
 * the widgets get a fresh picture when it is left or the pet changes. Returns how to stop.
 */
export function watchWidgets(run: () => void): () => void {
  if (!isTauri) return () => {};
  let timer: number | undefined;
  const soon = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(run, 800);
  };
  document.addEventListener("visibilitychange", run);
  let un: (() => void) | undefined;
  let alive = true;
  void api
    .onPetChanged(soon)
    .then((u) => (alive ? (un = u) : u()))
    .catch(() => {});
  return () => {
    alive = false;
    document.removeEventListener("visibilitychange", run);
    window.clearTimeout(timer);
    un?.();
  };
}
