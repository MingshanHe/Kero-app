// The desktop pet window: the pet standing on the desktop, its bubbles (reminders, rewards,
// what it needs) and its menu (feed, bathe, play, medicine, sleep, chat…). The window is
// transparent and lets clicks through except on the pet and what's open next to it.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { currentMonitor, getCurrentWindow, LogicalPosition } from "@tauri-apps/api/window";
import { api, isTauri } from "../lib/api";
import type { AppInfo, CalEvent, OverviewRecord } from "../lib/types";
import { I18nProvider, useI18n, type TKey } from "../i18n";
import { readPrefs, useApplyAppearance } from "../lib/prefs";
import { PetSprite, type Act } from "../components/pet/PetSprite";
import { CHATTY_KEY, usePet, usePetSvg } from "../lib/pet/store";
import { chatted, eggProgress, HATCH_MS, isTestHatch, isNight, setTestHatch, levelOf, localDate, needsOf, pat, recall, setAsleep, stageOf, applyItem, type Need, type PetEvent, type Reward } from "../lib/pet/engine";
import { writeDiaryIfDue } from "../lib/pet/diary";
import { ITEMS, jobById, lessonById, nameOf, type ItemKind } from "../lib/pet/catalog";
import { hatchingSvg } from "../lib/pet/pixel";
import { PetChat } from "./PetChat";
import { useGuest } from "./useGuest";
import { cardSvg, cleanCard, type PetCard } from "../lib/social/card";
import { petsTalk } from "../lib/social/talk";

export function PetApp() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const load = useCallback(() => void api.getAppInfo().then(setInfo).catch(() => {}), []);
  useEffect(() => {
    load();
    let un: (() => void) | undefined;
    let alive = true;
    void api.onPetConfig(load).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [load]);
  if (!info) return null;
  return <Themed info={info} />;
}

function Themed({ info }: { info: AppInfo }) {
  const prefs = useMemo(() => readPrefs(info), [info]);
  useApplyAppearance(prefs);
  return (
    <I18nProvider lang={prefs.lang}>
      <Stage info={info} />
    </I18nProvider>
  );
}

interface Bubble {
  id: string;
  text: string;
  /** What clicking it does. */
  action?: { label: string; run: () => void };
  /** ms on screen. */
  ttl?: number;
}

type Menu = null | "main" | "feed" | "bath" | "meds" | "play" | "status" | "chat" | "guest";

/** Something the pet remembers from a friend's place (the same visit always gives the same one). */
const SOUVENIRS = 6;
const souvenirOf = (id: string, day: string) => {
  let h = 0;
  for (const ch of id + day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % SOUVENIRS) + 1;
};

const FOCUS_KEY = "kero.focus.v1";
const ACTIVITY_KEY = "kero.pet.lastActivity";
const NEED_KEY = "kero.pet.needAt";
const REMIND_KEY = "kero.pet.reminded";
const TALK_KEY = "kero.pet.talk";
const IDLE_LINES = 6;

function chatty(): boolean {
  try {
    return localStorage.getItem(CHATTY_KEY) !== "0";
  } catch {
    return true;
  }
}
function talkLog(): { at: number; morning: string; days: number } {
  try {
    return { at: 0, morning: "", days: 0, ...JSON.parse(localStorage.getItem(TALK_KEY) || "{}") };
  } catch {
    return { at: 0, morning: "", days: 0 };
  }
}
function saveTalk(v: { at: number; morning: string; days: number }) {
  try {
    localStorage.setItem(TALK_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

function focusRunning(): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(FOCUS_KEY) || "null") as { phase?: string; paused?: boolean } | null;
    return !!v && v.phase === "focus" && !v.paused;
  } catch {
    return false;
  }
}

function Stage({ info }: { info: AppInfo }) {
  setTestHatch(info.version);
  const { t, lang, fmt } = useI18n();
  const cfg = info.pet;
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const say = useCallback((b: Omit<Bubble, "id"> & { id?: string }) => {
    const id = b.id ?? `b${Date.now()}${Math.random().toString(36).slice(2, 5)}`;
    setBubbles((list) => [...list.filter((x) => x.id !== id), { ...b, id }].slice(-3));
  }, []);
  const [hatching, setHatching] = useState(false);
  const onEvents = useCallback(
    (events: PetEvent[]) => {
      for (const e of events) {
        if (e.type === "hatched") {
          // The shell flies open, then the little one appears.
          setHatching(true);
          window.setTimeout(() => setHatching(false), 2600);
          window.setTimeout(() => say({ text: t("pet.say.hatchedAs", { species: t(`pet.sp.${e.species}` as TKey) }), ttl: 9000 }), 2600);
        }
        else if (e.type === "sick") say({ text: t(e.level === 2 ? "pet.say.sick2" : "pet.say.sick1") });
        else if (e.type === "died") say({ text: t("pet.say.died") });
        else if (e.type === "levelUp") say({ text: t("pet.say.level", { n: e.level }) });
        else if (e.type === "stage") say({ text: t(`pet.say.stage.${e.stage}` as TKey) });
        else if (e.type === "back")
          say({
            text:
              e.kind === "work"
                ? t("pet.say.backWork", { job: nameOf(jobById(e.id)?.name ?? { zh: "", en: "", ja: "", ko: "" }, lang), n: e.coins ?? 0 })
                : e.kind === "school"
                  ? t("pet.say.backSchool", { lesson: nameOf(lessonById(e.id)?.name ?? { zh: "", en: "", ja: "", ko: "" }, lang) })
                  : e.kind === "visit"
                    ? t("pet.say.backVisit", { who: e.id, line: t(`pet.souvenir.${souvenirOf(e.id, localDate(new Date()))}` as TKey) })
                    : t("pet.say.backBoard"),
            ttl: e.kind === "visit" ? 12000 : undefined,
          });
      }
    },
    [say, t, lang],
  );
  const pet = usePet(onEvents);
  const { profile, state } = pet;
  const svg = usePetSvg(profile, state);

  // ---------------------------------------------------------------- a friend's pet came over
  const [guestAct, setGuestAct] = useState<Act>("wave");
  const guestTimer = useRef(0);
  const guestPlay = useCallback((a: Act, ms = 2800) => {
    window.clearTimeout(guestTimer.current);
    setGuestAct(a);
    guestTimer.current = window.setTimeout(() => setGuestAct("idle"), ms);
  }, []);
  const talked = useRef("");
  const { guest, leaving: guestLeaving, treated: guestTreated } = useGuest((g) => {
    const name = g.card.name || g.login || "🐾";
    guestPlay("wave", 4000);
    say({ id: `guest-${g.id}`, text: g.login ? t("social.say.guest", { name, who: g.login }) : t("social.say.guestCard", { name }), action: { label: t("social.treat"), run: () => setMenu("guest") }, ttl: 15000 });
    // Good friends' pets have a little chat (with AI set up; only the two pets' cards are used).
    if (g.source === "visit" && (g.close ?? 0) >= 2 && info.ai.hasKey && talked.current !== g.id) {
      talked.current = g.id;
      window.setTimeout(() => {
        const { profile: p, state: s } = live.current;
        if (!p || !s || s.dead || s.asleep) return;
        void petsTalk(p, s, g.card, lang)
          .then((lines) =>
            lines.forEach((l, i) =>
              window.setTimeout(() => {
                if (l.who === "guest") {
                  guestPlay("talk", 2600);
                  say({ text: `${name}: ${l.text}`, ttl: 7000 });
                } else {
                  play("talk", 2600);
                  say({ text: l.text, ttl: 7000 });
                }
              }, i * 4200),
            ),
          )
          .catch(() => {});
      }, 9000);
    }
  });
  const guestSvg = useMemo(() => (guest ? cardSvg(guest.card) : ""), [guest]);

  // Friends studying at the same time (only while you focus).
  const [buddies, setBuddies] = useState<PetCard[]>([]);
  useEffect(() => {
    let alive = true;
    let un: (() => void) | undefined;
    void api
      .onSocialBuddies((list) => setBuddies(list.map((c) => cleanCard(c, String((c as { login?: unknown })?.login ?? ""))).filter((c): c is PetCard => !!c).slice(0, 2)))
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, []);
  const buddySvgs = useMemo(() => buddies.map((c) => cardSvg(c)), [buddies]);

  // ---------------------------------------------------------------- what it does now
  const [tempAct, setTempAct] = useState<Act | null>(null);
  const actTimer = useRef(0);
  const play = useCallback((a: Act, ms = 2600) => {
    window.clearTimeout(actTimer.current);
    setTempAct(a);
    actTimer.current = window.setTimeout(() => setTempAct(null), ms);
  }, []);
  const [focus, setFocus] = useState(focusRunning);
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key !== FOCUS_KEY) return;
      const was = focus;
      const now = focusRunning();
      setFocus(now);
      if (was && !now && cfg.reminders) say({ text: t("pet.say.focusDone") });
      if (!was && now && chatty()) say({ text: t("pet.talk.focusStart"), ttl: 5000 });
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, [focus, cfg.reminders, say, t]);

  const stage = state ? stageOf(state) : "egg";
  const night = profile ? isNight(new Date(), profile) : false;
  const needs: Need[] = state ? needsOf(state) : [];
  const baseAct: Act = !state
    ? "idle"
    : state.dead
      ? "dead"
      : state.asleep || night
        ? "sleep"
        : state.sick
          ? "sick"
          : needs.includes("hungry")
            ? "hungry"
            : needs.includes("dirty")
              ? "dirty"
              : needs.includes("sad")
                ? "sad"
                : focus
                  ? "read"
                  : "idle";
  const [fidget, setFidget] = useState<Act | null>(null);
  // Now and then, when idle: wave, hop, walk a little.
  useEffect(() => {
    if (baseAct !== "idle") return;
    let t1 = 0;
    const loop = () => {
      t1 = window.setTimeout(
        () => {
          const r = Math.random();
          const a: Act = r < 0.3 ? "wave" : r < 0.55 ? "happy" : cfg.walk && r < 0.85 ? "walk" : "idle";
          if (a === "walk") void walk();
          else {
            setFidget(a);
            window.setTimeout(() => setFidget(null), 2200);
          }
          loop();
        },
        25_000 + Math.random() * 35_000,
      );
    };
    loop();
    return () => window.clearTimeout(t1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseAct, cfg.walk]);
  const [walking, setWalking] = useState<null | "left" | "right">(null);
  const walk = async () => {
    if (!isTauri) return;
    const w = getCurrentWindow();
    const [pos, scale, mon] = await Promise.all([w.outerPosition(), w.scaleFactor(), currentMonitor()]);
    if (!mon) return;
    const x0 = pos.x / scale;
    const y0 = pos.y / scale;
    const left = mon.position.x / mon.scaleFactor;
    const right = left + mon.size.width / mon.scaleFactor - 380;
    let dir = Math.random() < 0.5 ? -1 : 1;
    let dist = 60 + Math.random() * 160;
    if (x0 + dir * dist < left || x0 + dir * dist > right) dir = -dir;
    dist = Math.min(dist, dir < 0 ? x0 - left : right - x0);
    if (dist < 20) return;
    setWalking(dir < 0 ? "left" : "right");
    const start = performance.now();
    const dur = dist * 28;
    await new Promise<void>((done) => {
      const step = (now: number) => {
        const k = Math.min(1, (now - start) / dur);
        void w.setPosition(new LogicalPosition(x0 + dir * dist * k, y0));
        if (k < 1) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });
    setWalking(null);
    void api.petSavePosition(x0 + dir * dist, y0);
  };
  const [dragging, setDragging] = useState(false);
  const act: Act = dragging ? "dragged" : walking ? "walk" : (tempAct ?? (baseAct === "idle" ? (fidget ?? "idle") : baseAct));

  // ---------------------------------------------------------------- rewards for your research
  const checkActivity = useCallback(async () => {
    if (!pet.state) return;
    let since = "";
    try {
      since = localStorage.getItem(ACTIVITY_KEY) || "";
    } catch {
      /* ignore */
    }
    if (!since) since = pet.state.born;
    const started = new Date().toISOString();
    // A failed check (e.g. the data folder isn't ready) leaves the checkpoint where it was.
    const acts = await api.petActivity(since).catch(() => null);
    if (!acts) return;
    const rewards = await pet.reward(acts);
    try {
      localStorage.setItem(ACTIVITY_KEY, new Date(new Date(started).getTime() - 3600e3).toISOString());
    } catch {
      /* ignore */
    }
    rewards
      .slice(0, 3)
      .forEach((r: Reward) => say({ text: r.egg ? t("pet.reward.egg", { label: r.label, n: Math.round(r.egg * 10) / 10 }) : t(`pet.reward.${r.kind}` as TKey, { n: r.coins, label: r.label }), ttl: 7000 }));
    if (rewards.length) play("happy", 2400);
  }, [pet, say, t, play]);
  useEffect(() => {
    if (!pet.loaded || !pet.state) return;
    void checkActivity();
    const id = window.setInterval(() => void checkActivity(), 5 * 60_000);
    let un: (() => void) | undefined;
    let alive = true;
    void api.onVaultChanged((paths) => paths.some((p) => /^(journal|focus|projects|library|submissions)\//.test(p)) && void checkActivity()).then((u) => (alive ? (un = u) : u()));
    return () => {
      window.clearInterval(id);
      alive = false;
      un?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pet.loaded, !!pet.state]);

  // ---------------------------------------------------------------- what it needs, reminders
  useEffect(() => {
    if (!state || state.dead || !needs.length) return;
    let at: Record<string, number> = {};
    try {
      at = JSON.parse(localStorage.getItem(NEED_KEY) || "{}");
    } catch {
      /* ignore */
    }
    const n = needs[0];
    if (Date.now() - (at[n] ?? 0) < 40 * 60_000) return;
    at[n] = Date.now();
    try {
      localStorage.setItem(NEED_KEY, JSON.stringify(at));
    } catch {
      /* ignore */
    }
    const menuFor: Partial<Record<Need, Menu>> = { hungry: "feed", dirty: "bath", sick: "meds", sad: "play" };
    say({ text: t(`pet.need.${n}` as TKey), action: menuFor[n] ? { label: t("pet.help"), run: () => setMenu(menuFor[n]!) } : undefined, ttl: 12000 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needs.join(",")]);

  useEffect(() => {
    if (!cfg.reminders) return;
    const check = async () => {
      const now = new Date();
      const evs: CalEvent[] = await api.calendarEvents(now.toISOString(), new Date(now.getTime() + 16 * 60_000).toISOString()).catch(() => []);
      let done: string[] = [];
      try {
        done = JSON.parse(localStorage.getItem(REMIND_KEY) || "[]");
      } catch {
        /* ignore */
      }
      for (const e of evs) {
        if (e.allDay) continue;
        const start = new Date(e.start).getTime();
        const min = Math.round((start - now.getTime()) / 60_000);
        const key = `${e.id}@${e.start}`;
        if (min < 0 || min > 15 || done.includes(key)) continue;
        done.push(key);
        say({ text: t("pet.say.event", { n: min, title: e.title || t("sum.noTitle") }), ttl: 15000 });
      }
      try {
        localStorage.setItem(REMIND_KEY, JSON.stringify(done.slice(-50)));
      } catch {
        /* ignore */
      }
    };
    void check();
    const id = window.setInterval(() => void check(), 60_000);
    return () => window.clearInterval(id);
  }, [cfg.reminders, say, t]);

  // ---------------------------------------------------------------- it talks first, now and then (no AI)
  const live = useRef({ profile, state, menu: null as Menu, focus });
  useEffect(() => {
    const tick = async () => {
      const { profile: p, state: s, menu: m, focus: f } = live.current;
      if (!p || !s || !s.hatched || s.dead || s.away || s.asleep || isNight(new Date(), p) || m || f || !chatty()) return;
      const log = talkLog();
      const now = new Date();
      if (Date.now() - log.at < 90 * 60_000) return;
      const today = localDate(now);
      const hour = now.getHours();
      if (log.morning !== today && hour < 12) {
        const end = new Date(now);
        end.setHours(23, 59, 59);
        const evs = await api.calendarEvents(now.toISOString(), end.toISOString()).catch(() => [] as CalEvent[]);
        const n = evs.filter((e) => !e.allDay).length;
        // Experiments planned to start today (overview of all projects).
        const starts = (await api.overview().catch(() => [] as OverviewRecord[])).filter((r) => {
          const exp = r.meta.exp as { date?: string; status?: string } | undefined;
          return r.dir === "pages" && exp?.date === today && exp.status === "planned";
        }).length;
        const base = n ? t("pet.talk.morning", { n }) : t("pet.talk.morningFree");
        say({ text: starts ? `${base} ${t("pet.talk.expToday", { n: starts })}` : base, ttl: 9000 });
        saveTalk({ ...log, at: Date.now(), morning: today });
        return;
      }
      const days = Math.floor((now.getTime() - new Date(s.hatched).getTime()) / 86400e3);
      if ([7, 30, 100, 365].includes(days) && log.days !== days) {
        say({ text: t("pet.talk.days", { n: days }), ttl: 9000 });
        play("happy", 2400);
        saveTalk({ ...log, at: Date.now(), days });
        return;
      }
      if (Math.random() < 0.35) {
        say({ text: t(`pet.talk.idle${1 + Math.floor(Math.random() * IDLE_LINES)}` as TKey), ttl: 7000 });
        saveTalk({ ...log, at: Date.now() });
      }
    };
    const first = window.setTimeout(() => void tick(), 20_000);
    const id = window.setInterval(() => void tick(), 5 * 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- news from the academic homepage
  useEffect(() => {
    const check = async () => {
      const raw = await api.dataRead("scholar/news.json").catch(() => "");
      let news: { at?: string; cites?: number } = {};
      try {
        news = JSON.parse(raw || "{}");
      } catch {
        return;
      }
      if (!news.at || !news.cites || !live.current.state?.hatched) return;
      try {
        if (localStorage.getItem("kero.pet.citesTold") === news.at) return;
        localStorage.setItem("kero.pet.citesTold", news.at);
      } catch {
        /* ignore */
      }
      say({ text: t("pet.talk.cites", { n: news.cites }), ttl: 10000 });
      play("happy", 2600);
    };
    void check();
    let un: (() => void) | undefined;
    let alive = true;
    void api.onVaultChanged((paths) => paths.includes("scholar/news.json") && void check()).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
    // Again once it has hatched (news that arrives while it's an egg waits).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!state?.hatched]);

  // A plugin asked the pet to say something (they can only do so now and then).
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    void api
      .onPetSay((text) => {
        const s = live.current.state;
        if (!s?.hatched || s.dead || s.asleep) return;
        say({ text: String(text).slice(0, 140), ttl: 8000 });
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [say]);

  // ---------------------------------------------------------------- yesterday's diary (once a day, with AI)
  const aiReady = info.ai.hasKey && info.license.pro;
  useEffect(() => {
    if (!aiReady) return;
    const run = () => {
      const { profile: p, state: s } = live.current;
      if (!p || !s) return;
      void writeDiaryIfDue(p, s, lang)
        .then((day) => day && say({ text: t("pet.talk.diary"), action: { label: t("pet.talk.read"), run: () => openMain() }, ttl: 12000 }))
        .catch(() => {});
    };
    const first = window.setTimeout(run, 45_000);
    const id = window.setInterval(run, 30 * 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiReady, lang]);

  // Bubbles leave by themselves.
  useEffect(() => {
    if (!bubbles.length) return;
    const b = bubbles[0];
    const id = window.setTimeout(() => setBubbles((l) => l.filter((x) => x.id !== b.id)), b.ttl ?? 6000);
    return () => window.clearTimeout(id);
  }, [bubbles]);

  // ---------------------------------------------------------------- menu and actions
  const [menu, setMenu] = useState<Menu>(null);
  live.current = { profile, state, menu, focus };
  const run = async (fn: Parameters<typeof pet.act>[0], fallbackAct?: Act) => {
    const r = await pet.act(fn);
    if (!r.ok) {
      say({ text: t(`pet.err.${r.error}` as TKey) });
      return false;
    }
    play(r.act === "eat" ? "eat" : r.act === "bath" ? "bath" : r.act === "play" ? "play" : r.act === "medicine" ? "medicine" : r.act === "sleep" ? "sleep" : (fallbackAct ?? "happy"), r.act === "sleep" ? 1500 : 3200);
    return true;
  };
  const openMain = (view: "pet" | "today" = "pet") => void api.widgetOpenMain({ view });

  // ---------------------------------------------------------------- pointer: click, drag, pat
  const press = useRef<{ x: number; y: number; t: number; moved: boolean } | null>(null);
  const patTrail = useRef({ dist: 0, t: 0, last: null as null | { x: number; y: number } });
  const onDown = (e: RPointerEvent) => {
    if (e.button !== 0) return;
    press.current = { x: e.screenX, y: e.screenY, t: Date.now(), moved: false };
  };
  const onMove = (e: RPointerEvent) => {
    const p = press.current;
    if (p && !p.moved && Math.hypot(e.screenX - p.x, e.screenY - p.y) > 5) {
      p.moved = true;
      setMenu(null);
      setDragging(true);
      if (isTauri) void getCurrentWindow().startDragging();
      return;
    }
    if (p || !state) return;
    // Stroking: the mouse moving back and forth over the pet.
    const tr = patTrail.current;
    const now = Date.now();
    if (now - tr.t > 1500) tr.dist = 0;
    if (tr.last) tr.dist += Math.hypot(e.clientX - tr.last.x, e.clientY - tr.last.y);
    tr.last = { x: e.clientX, y: e.clientY };
    tr.t = now;
    if (tr.dist > 380) {
      tr.dist = 0;
      void pet.act((s) => pat(s)).then((r) => {
        if (!r.ok) return;
        if (state.hatched) play("happy", 1800);
        else say({ id: "egg", text: t("pet.say.eggWarm", { n: Math.floor(eggProgress(r.state) * 100) }), ttl: 2500 });
      });
    }
  };
  const onUp = () => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    if (!p.moved && Date.now() - p.t < 500) setMenu((m) => (m ? null : "main"));
  };
  // A drag ends when the window stops moving; remember where.
  useEffect(() => {
    if (!isTauri) return;
    let timer = 0;
    let un: (() => void) | undefined;
    void getCurrentWindow()
      .onMoved(({ payload }) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(async () => {
          setDragging(false);
          const scale = await getCurrentWindow().scaleFactor();
          void api.petSavePosition(payload.x / scale, payload.y / scale);
        }, 500);
      })
      .then((u) => (un = u));
    return () => {
      window.clearTimeout(timer);
      un?.();
    };
  }, []);
  useEffect(() => {
    if (!dragging) return;
    const up = () => window.setTimeout(() => setDragging(false), 400);
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, [dragging]);

  // ---------------------------------------------------------------- the mouse belongs to the pet only here
  const spriteRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const guestRef = useRef<HTMLDivElement>(null);
  const sendRects = useCallback(() => {
    const rects = [spriteRef.current, panelRef.current, bubbleRef.current, guestRef.current]
      .filter((el): el is HTMLDivElement => !!el)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      });
    void api.petHitRects(rects);
  }, []);
  useLayoutEffect(() => sendRects());
  // The chat grows by itself (history loading, a reply streaming in): follow its size too.
  useEffect(() => {
    const els = [panelRef.current, bubbleRef.current].filter((el): el is HTMLDivElement => !!el);
    if (!els.length || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => sendRects());
    els.forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [menu, bubbles.length > 0, sendRects]);

  if (!profile || !state || !svg) {
    return (
      <div className="petwin">
        {pet.loaded && !profile && (
          <div className="pet-adopt" ref={spriteRef} onClick={() => openMain()}>
            🥚 {t("pet.adopt")}
          </div>
        )}
      </div>
    );
  }

  const size = Math.round(150 * (cfg.size || 1));
  const away = state.away && !state.dead;
  const items = (kind: ItemKind) => ITEMS.filter((i) => i.kind === kind && (state.items[i.id] ?? 0) > 0);
  const bar = (k: "hunger" | "clean" | "mood" | "energy" | "health") => (
    <div className="pet-bar" key={k}>
      <span>{t(`pet.stat.${k}` as TKey)}</span>
      <i>
        <b style={{ width: `${state.stats[k]}%` }} className={state.stats[k] < 25 ? "low" : ""} />
      </i>
    </div>
  );

  return (
    <div className="petwin">
      <div className="pet-col" style={{ width: Math.max(size + 40, 300) }}>
        {/* bubbles / panels above the pet */}
        {menu && (
          <div className="pet-panel" ref={panelRef}>
            {menu === "main" && (
              <div className="pet-menu">
                <div className="pet-menu-head">
                  <b>{profile.name || t("pet.noName")}</b>
                  <span className="muted small">
                    {state.dead ? t("pet.dead") : stage === "egg" ? t("pet.stage.egg") : `Lv ${levelOf(state.exp)} · ${t(`pet.stage.${stage}` as TKey)}`} · 🪙 {Math.floor(state.coins)}
                  </span>
                </div>
                {state.dead ? (
                  <button onClick={() => openMain()}>😇 {t("pet.revive")}</button>
                ) : away ? (
                  <>
                    <p className="small muted">{awayText()}</p>
                    <button onClick={() => void run((s) => recall(s))}>↩️ {t("pet.recall")}</button>
                  </>
                ) : stage === "egg" ? (
                  eggNote(eggProgress(state))
                ) : (
                  <div className="pet-grid">
                    <button onClick={() => setMenu("feed")}>🍙 {t("pet.feed")}</button>
                    <button onClick={() => setMenu("bath")}>🛁 {t("pet.bath")}</button>
                    <button onClick={() => setMenu("play")}>⚽ {t("pet.play")}</button>
                    {state.sick ? <button onClick={() => setMenu("meds")}>💊 {t("pet.meds")}</button> : null}
                    <button onClick={() => void run((s) => setAsleep(s, !s.asleep))}>{state.asleep ? `☀️ ${t("pet.wake")}` : `🌙 ${t("pet.sleep")}`}</button>
                    <button onClick={() => setMenu("chat")}>💬 {t("pet.chat")}</button>
                    <button onClick={() => setMenu("status")}>📊 {t("pet.status")}</button>
                  </div>
                )}
                <div className="pet-menu-foot">
                  <button onClick={() => openMain()}>🏠 {t("pet.house")}</button>
                  <button onClick={() => openMain("today")}>📅 {t("pet.today")}</button>
                  <button onClick={() => (setMenu(null), void api.petHideFor(30))}>🙈 {t("pet.hide30")}</button>
                </div>
              </div>
            )}
            {(menu === "feed" || menu === "bath" || menu === "meds" || menu === "play") && (
              <div className="pet-menu">
                <div className="pet-menu-head">
                  <button className="pet-back" onClick={() => setMenu("main")}>
                    ‹
                  </button>
                  <b>{t(`pet.${menu}` as TKey)}</b>
                </div>
                <div className="pet-items">
                  {(menu === "feed" ? items("food") : menu === "bath" ? items("clean") : menu === "meds" ? items("medicine") : items("toy")).map((it) => (
                    <button
                      key={it.id}
                      onClick={async () => {
                        if (await run((s) => applyItem(s, it.id))) setMenu(null);
                      }}
                    >
                      <span className="pet-item-emoji">{it.emoji}</span>
                      <span>{nameOf(it.name, lang)}</span>
                      {it.consumable && <span className="muted small">×{state.items[it.id]}</span>}
                    </button>
                  ))}
                  {menu === "play" && (
                    <button
                      onClick={async () => {
                        if (await run((s) => pat(s), "happy")) setMenu(null);
                      }}
                    >
                      <span className="pet-item-emoji">🤲</span>
                      <span>{t("pet.pat")}</span>
                    </button>
                  )}
                </div>
                {(menu === "feed" ? items("food") : menu === "bath" ? items("clean") : menu === "meds" ? items("medicine") : items("toy")).length === 0 && (
                  <p className="small muted">{t("pet.noItems")}</p>
                )}
                <button className="pet-shop-link" onClick={() => openMain()}>
                  🛒 {t("pet.toShop")}
                </button>
              </div>
            )}
            {menu === "status" && (
              <div className="pet-menu">
                <div className="pet-menu-head">
                  <button className="pet-back" onClick={() => setMenu("main")}>
                    ‹
                  </button>
                  <b>{t("pet.status")}</b>
                  <span className="muted small">{state.sick ? t(state.sick === 2 ? "pet.sick2" : "pet.sick1") : ""}</span>
                </div>
                {bar("hunger")}
                {bar("clean")}
                {bar("mood")}
                {bar("energy")}
                {bar("health")}
                <p className="small muted">
                  🧠 {Math.floor(state.attrs.int)} · 💪 {Math.floor(state.attrs.str)} · ✨ {Math.floor(state.attrs.charm)} · ❤️ {state.affinity}
                </p>
              </div>
            )}
            {menu === "guest" && guest && (
              <div className="pet-menu">
                <div className="pet-menu-head">
                  <b>{guest.card.name || guest.login || "🐾"}</b>
                  <span className="muted small">{guest.login ? `@${guest.login} · Lv ${guest.card.level}` : t("social.guestCard")}</span>
                </div>
                {guest.card.bio && <p className="small muted">“{guest.card.bio}”</p>}
                {guest.treated ? (
                  <p className="small">{t("social.treatedIt")}</p>
                ) : (
                  <>
                    <p className="small">{t("social.treatAsk")}</p>
                    <div className="pet-items">
                      {items("food").map((it) => (
                        <button
                          key={it.id}
                          onClick={() => {
                            void api.socialTreat({ guest: guest.id, item: it.id });
                            guestTreated();
                            guestPlay("eat", 3200);
                            play("happy", 2400);
                            setMenu(null);
                            say({ text: t("social.say.yum", { name: guest.card.name || "🐾" }) });
                          }}
                        >
                          <span className="pet-item-emoji">{it.emoji}</span>
                          <span>{nameOf(it.name, lang)}</span>
                          <span className="muted small">×{state.items[it.id]}</span>
                        </button>
                      ))}
                    </div>
                    {items("food").length === 0 && <p className="small muted">{t("social.noFood")}</p>}
                  </>
                )}
              </div>
            )}
            {menu === "chat" && (
              <PetChat
                profile={profile}
                state={state}
                aiReady={info.ai.hasKey && info.license.pro}
                onClose={() => setMenu(null)}
                onAct={(a) => play(a, 2600)}
                onTalking={(on) => {
                  window.clearTimeout(actTimer.current);
                  setTempAct(on ? "talk" : null);
                }}
                onChatted={() => void pet.act((s) => chatted(s))}
                onOpenSettings={() => void api.widgetOpenMain({ view: "settings" })}
              />
            )}
          </div>
        )}
        {!menu && bubbles.length > 0 && (
          <div className="pet-bubbles" ref={bubbleRef}>
            {bubbles.map((b) => (
              <div key={b.id} className="pet-bubble" onClick={() => (b.action ? b.action.run() : setBubbles((l) => l.filter((x) => x.id !== b.id)))}>
                {b.text}
                {b.action && <button className="link small">{b.action.label}</button>}
              </div>
            ))}
          </div>
        )}
        <div className="pet-spot" style={{ height: size }}>
          {focus &&
            !state.dead &&
            buddies.slice(0, guest ? 1 : 2).map((b, i) => (
              <div className="pet-guest buddy" key={b.login} title={t("social.studyingWith", { who: b.name || b.login })}>
                <PetSprite svg={buddySvgs[i]} act="read" stage={b.stage} outfit={b.outfit} size={Math.round(size * 0.5)} />
                <span className="pet-guest-tag">📚 {b.name || b.login}</span>
              </div>
            ))}
          {guest && guestSvg && !state.dead && (
            <div className={`pet-guest ${guestLeaving ? "leaving" : ""}`} ref={guestRef} onClick={() => setMenu((m) => (m === "guest" ? null : "guest"))}>
              <PetSprite svg={guestSvg} act={guestLeaving ? "walk" : guestAct} stage={guest.card.stage} outfit={guest.card.outfit} size={Math.round(size * 0.62)} flip={guestLeaving} />
              <span className="pet-guest-tag">{guest.card.name || guest.login}</span>
            </div>
          )}
          {away ? (
            <div className="pet-away" ref={spriteRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
              <span className="pet-away-emoji">{state.away!.kind === "board" ? "🏨" : state.away!.kind === "visit" ? "🏡" : state.away!.kind === "work" ? jobById(state.away!.id)?.emoji : lessonById(state.away!.id)?.emoji}</span>
              <span>{awayText()}</span>
            </div>
          ) : (
            <div
              ref={spriteRef}
              className="pet-hit"
              style={{ width: size * 0.78, height: size * 0.92 }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onDoubleClick={() => openMain()}
            >
              <PetSprite
                svg={hatching ? hatchingSvg(state.pattern) : svg}
                act={hatching ? "happy" : act}
                stage={hatching ? "egg" : stage}
                outfit={state.outfit}
                size={size}
                sticker={cfg.sticker}
                className={hatching ? "pet-hatching" : stage === "egg" && eggProgress(state) >= 0.9 ? "pet-egg-hot" : undefined}
                flip={walking === "left"}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );

  function eggNote(progress: number) {
    const left = Math.max(0, ((1 - progress) * HATCH_MS) / 3600e3);
    return (
      <div className="pet-egg-note">
        <div className="pet-bar">
          <span>🥚</span>
          <i>
            <b style={{ width: `${Math.round(progress * 100)}%` }} />
          </i>
        </div>
        <p className="small muted">{eggLeftText(left)}</p>
        <p className="small muted">{isTestHatch() ? t("pet.eggTest") : t("pet.eggHintV1")}</p>
      </div>
    );
  }

  function eggLeftText(hours: number): string {
    if (hours * 60 < 2) return t("pet.eggSoon");
    return hours < 1 ? t("pet.eggLeftMin", { n: Math.ceil(hours * 60) }) : t("pet.eggLeft", { n: Math.ceil(hours) });
  }

  function awayText(): string {
    const a = state!.away!;
    const until = fmt.time(new Date(a.until));
    if (a.kind === "board") return t("pet.awayBoard", { until: fmt.monthDay(new Date(a.until)) });
    if (a.kind === "visit") return t("pet.awayVisit", { who: a.id, until });
    const what = a.kind === "work" ? nameOf(jobById(a.id)?.name ?? { zh: "", en: "", ja: "", ko: "" }, lang) : nameOf(lessonById(a.id)?.name ?? { zh: "", en: "", ja: "", ko: "" }, lang);
    return t(a.kind === "work" ? "pet.awayWork" : "pet.awaySchool", { what, until });
  }
}

