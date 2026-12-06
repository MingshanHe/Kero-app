// Kero for iPhone: today, calendar, quick capture, to-dos and settings, with
// local reminders and a home-screen widget. Shares the data folder (synced with
// the computer) and the Rust backend with the desktop app.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, CircleCheckBig, Plus, Sun, User } from "lucide-react";
import { api, errorText, isTauri, realApi, setSampleBackend } from "../lib/api";
import type { AppInfo, CalEvent, SyncStatus } from "../lib/types";
import { I18nProvider, useI18n } from "../i18n";
import { Ctx, type CaptureKind, type MeScreenId, type MobileCtx, type TabId } from "./context";
import { EMPTY_DATA, loadAll, setDueDone, type DueItem, type MobileData } from "./data";
import { readMobilePrefs, sampleWanted, saveMobilePrefs, setSampleWanted, useAppearance, type MobilePrefs } from "./prefs";
import { buildReminders } from "./reminders";
import { pushWidget } from "./widget";
import { ToastHost, toast } from "./ui";
import { TodayScreen } from "./Today";
import { CalendarScreen } from "./Calendar";
import { TodoScreen } from "./Todo";
import { MeScreen } from "./Me";
import { CaptureSheet } from "./Capture";
import { EventSheet } from "./EventSheet";
import { Onboarding, needsOnboarding } from "./Onboarding";

export function MobileApp() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      if (isTauri && (await realApi.mobileLaunchSample().catch(() => false))) {
        setSampleWanted(true);
        showLayoutProbe();
      }
      setSampleBackend(sampleWanted());
      setInfo(await realApi.getAppInfo());
    })().catch((e) => setError(errorText(e)));
  }, []);
  const prefs = useMemo(() => readMobilePrefs(info), [info]);
  if (!info) return <div className="m-boot">{error ?? ""}</div>;
  return (
    <I18nProvider lang={prefs.lang}>
      <Shell info={info} setInfo={setInfo} prefs={prefs} />
    </I18nProvider>
  );
}

function Shell({ info, setInfo, prefs }: { info: AppInfo; setInfo: (i: AppInfo) => void; prefs: MobilePrefs }) {
  const { t, fmt } = useI18n();
  const dark = useAppearance(prefs.theme);
  const [tab, setTab] = useState<TabId>("today");
  const [meScreen, setMeScreen] = useState<MeScreenId | null>(null);
  const [sample, setSampleState] = useState(sampleWanted);
  const [data, setData] = useState<MobileData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [doneKeys, setDoneKeys] = useState<Record<string, boolean>>({});
  const [capture, setCapture] = useState<CaptureKind | null>(null);
  const [event, setEvent] = useState<CalEvent | null>(null);
  const [permission, setPermission] = useState("prompt");
  const [scheduled, setScheduled] = useState(0);
  const [expiryMs, setExpiryMs] = useState(0);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  // The first-run steps (Google, GitHub, notifications); they stay up until they are finished.
  const [onboarding, setOnboarding] = useState(() => needsOnboarding(info, prefs));
  const loadGen = useRef(0);

  // The info the screens use: the sample backend has its own (demo accounts etc.).
  const [viewInfo, setViewInfo] = useState<AppInfo>(info);
  useEffect(() => {
    if (!sample) setViewInfo(info);
    else void api.getAppInfo().then(setViewInfo);
  }, [info, sample]);

  const reload = useCallback(async () => {
    const gen = ++loadGen.current;
    setLoading(true);
    try {
      const i = sample ? await api.getAppInfo() : await realApi.getAppInfo();
      if (!sample) setInfo(i);
      const d = await loadAll(i);
      if (gen !== loadGen.current) return;
      setData(d);
      setDoneKeys({});
    } catch (e) {
      toast(errorText(e));
    } finally {
      if (gen === loadGen.current) setLoading(false);
    }
  }, [sample, setInfo]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Back in the foreground (or a new day): fresh data and reminders.
  useEffect(() => {
    let last = Date.now();
    const on = () => {
      if (document.visibilityState === "visible" && Date.now() - last > 60_000) {
        last = Date.now();
        void reload();
      }
    };
    document.addEventListener("visibilitychange", on);
    const timer = window.setInterval(on, 5 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", on);
      window.clearInterval(timer);
    };
  }, [reload]);

  // Sync status; reload after a sync brought something in.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    api.syncStatus().then(setSync).catch(() => {});
    api
      .onSyncStatus((s) => {
        setSync((prev) => {
          if (prev?.state === "syncing" && s.state === "idle" && (s.report?.downloaded ?? 0) > 0) void reload();
          return s;
        });
      })
      .then((u) => (alive ? (un = u) : u()));
    // Files written by the backend (sync, other screens).
    let timer: number | undefined;
    let unVault: (() => void) | undefined;
    api
      .onVaultChanged(() => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void reload(), 1500);
      })
      .then((u) => (alive ? (unVault = u) : u()));
    return () => {
      alive = false;
      un?.();
      unVault?.();
      window.clearTimeout(timer);
    };
  }, [reload, sample]);

  // Install expiry (free Apple ID: 7 days) and notification permission.
  useEffect(() => {
    if (!isTauri) return;
    realApi
      .mobileInstallExpiry()
      .then((ms) => setExpiryMs(typeof ms === "number" ? ms : 0))
      .catch(() => {});
  }, []);
  useEffect(() => {
    realApi.mobileNotifyPermission(false).then(setPermission).catch(() => {});
  }, []);

  // Reminders + widget whenever the data or the settings change.
  useEffect(() => {
    if (!data.loadedAt || sample) return;
    const items = buildReminders(data, prefs.reminders, t, expiryMs);
    realApi
      .mobileSchedule(items)
      .then((r) => {
        setScheduled(r.scheduled);
        setPermission(r.permission);
      })
      .catch(() => {});
    void pushWidget(data, t, fmt);
  }, [data, prefs.reminders, expiryMs, sample, t, fmt]);

  const requestPermission = useCallback(async () => {
    try {
      setPermission(await realApi.mobileNotifyPermission(true));
    } catch (e) {
      toast(errorText(e));
    }
  }, []);

  const savePrefs = useCallback(
    async (p: MobilePrefs) => {
      try {
        setInfo(await saveMobilePrefs(info, p));
      } catch (e) {
        toast(errorText(e));
      }
    },
    [info, setInfo],
  );

  const toggleDone = useCallback(
    async (item: DueItem) => {
      const next = !doneKeys[item.key];
      setDoneKeys((d) => ({ ...d, [item.key]: next }));
      try {
        await setDueDone(item, next);
        if (next) toast(t("m.todo.completed"));
      } catch (e) {
        setDoneKeys((d) => ({ ...d, [item.key]: !next }));
        toast(errorText(e));
      }
    },
    [doneKeys, t],
  );

  const setSample = useCallback((on: boolean) => {
    setSampleWanted(on);
    setSampleBackend(on);
    setSampleState(on);
    setData(EMPTY_DATA);
  }, []);

  const runSync = useCallback(async () => {
    try {
      setSync(await api.syncNow());
    } catch (e) {
      toast(errorText(e));
    }
  }, []);

  const ctx: MobileCtx = {
    info: viewInfo,
    setInfo,
    prefs,
    savePrefs,
    data,
    loading,
    reload,
    doneKeys,
    toggleDone,
    openEvent: setEvent,
    openCapture: (k) => setCapture(k ?? "idea"),
    goTab: (tb, screen) => {
      setTab(tb);
      setMeScreen(screen ?? null);
    },
    meScreen,
    setMeScreen,
    sample,
    setSample,
    permission,
    requestPermission,
    scheduled,
    expiryMs,
    sync,
    runSync,
    dark,
  };

  if (!sample && (info.license.locked || onboarding)) {
    return (
      <Ctx.Provider value={ctx}>
        <Onboarding onDone={() => setOnboarding(false)} />
        <ToastHost />
      </Ctx.Provider>
    );
  }

  const tabs: { id: TabId; icon: typeof Sun; label: string }[] = [
    { id: "today", icon: Sun, label: t("m.tab.today") },
    { id: "calendar", icon: CalendarDays, label: t("m.tab.calendar") },
    { id: "todo", icon: CircleCheckBig, label: t("m.tab.todo") },
    { id: "me", icon: User, label: t("m.tab.me") },
  ];

  return (
    <Ctx.Provider value={ctx}>
      <div className="m-app">
        <main className="m-main">
          {tab === "today" && <TodayScreen />}
          {tab === "calendar" && <CalendarScreen />}
          {tab === "todo" && <TodoScreen />}
          {tab === "me" && <MeScreen />}
        </main>
        <nav className="m-tabbar">
          {tabs.slice(0, 2).map((x) => (
            <TabButton key={x.id} {...x} active={tab === x.id} onClick={() => setTab(x.id)} />
          ))}
          <button className="m-tab-add" aria-label={t("m.tab.add")} onClick={() => setCapture("idea")}>
            <span>
              <Plus size={26} strokeWidth={2.6} />
            </span>
          </button>
          {tabs.slice(2).map((x) => (
            <TabButton
              key={x.id}
              {...x}
              active={tab === x.id}
              onClick={() => {
                if (x.id === "me" && tab === "me") setMeScreen(null);
                setTab(x.id);
              }}
            />
          ))}
        </nav>
        {capture && <CaptureSheet initial={capture} onClose={() => setCapture(null)} />}
        {event && <EventSheet event={event} onClose={() => setEvent(null)} />}
        <ToastHost />
      </div>
    </Ctx.Provider>
  );
}

/** Simulator screenshots in CI: the web view's viewport numbers in a corner. */
function showLayoutProbe() {
  window.setTimeout(() => {
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;left:0;top:0;width:0;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom);visibility:hidden";
    document.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    const vv = window.visualViewport;
    const box = document.createElement("div");
    box.textContent = `inner ${window.innerWidth}×${window.innerHeight} · vv ${vv ? Math.round(vv.height) : "-"} · screen ${screen.height} · doc ${document.documentElement.clientHeight} · safe ${cs.paddingTop}/${cs.paddingBottom}`;
    box.style.cssText = "position:fixed;left:6px;top:calc(env(safe-area-inset-top) + 2px);z-index:99;font:10px ui-monospace,monospace;background:rgba(255,0,0,.75);color:#fff;padding:2px 5px;border-radius:4px";
    document.body.appendChild(box);
  }, 2500);
}

function TabButton({ icon: Icon, label, active, onClick }: { icon: typeof Sun; label: string; active: boolean; onClick: () => void }) {
  return (
    <button className={`m-tab${active ? " on" : ""}`} onClick={onClick} aria-current={active ? "page" : undefined}>
      <Icon size={24} strokeWidth={active ? 2.3 : 1.9} />
      <span>{label}</span>
    </button>
  );
}
