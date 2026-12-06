import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Sidebar } from "./components/Sidebar";
import { SearchPalette } from "./components/SearchPalette";
import { api, errorText, isMac, isTauri } from "./lib/api";
import type { AppInfo, CrashReport, JumpTarget, LatestRelease, SearchHit, SyncStatus, ViewId } from "./lib/types";
import { PrefsProvider, usePrefs } from "./lib/prefs";
import { FocusModeProvider, useFocusMode } from "./components/FocusMode";
import { I18nProvider, useI18n } from "./i18n";
import { deviceOf, radarAiReady, startScheduler } from "./lib/radar/run";
import { JournalView } from "./views/JournalView";
import { CalendarView } from "./views/CalendarView";
import { SettingsView, type Section } from "./views/SettingsView";
import { WelcomeView } from "./views/WelcomeView";
import { LibraryView } from "./views/library/LibraryView";
import { MailView } from "./views/mail/MailView";
import { ProjectsView } from "./views/projects/ProjectsView";
import { SubmissionsView } from "./views/submissions/SubmissionsView";
import { JobsView } from "./views/jobs/JobsView";
import { PetHouse } from "./views/pet/PetHouse";
import { TodayView } from "./views/TodayView";
import { AssistantPanel } from "./components/AssistantPanel";
import { UpdateDialog, UpdateToast } from "./components/UpdateDialog";
import { showToast, ToastHost } from "./components/Toast";
import { identifyPaper } from "./lib/identify";
import { useNoteWindowHost } from "./lib/noteWindows";
import { FeedbackModal } from "./components/FeedbackModal";
import { CrashNotice } from "./components/CrashNotice";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { BetaGate } from "./components/BetaGate";
import { IdeasView } from "./views/ideas/IdeasView";
import { ExpensesView } from "./views/expenses/ExpensesView";
import { CoursesView } from "./views/courses/CoursesView";
import { QuickCapture } from "./components/QuickCapture";
import { PaneResizer } from "./components/PaneResizer";
import { parseKeroLink, type KeroLink } from "./lib/notebook";
import { firstShown, isModuleId, LayoutProvider, MODULES, moduleOfHit, useLayout } from "./lib/modules";
import { ModuleOff } from "./components/ModuleOff";
import { BoardView } from "./views/board/BoardView";
import { emitPluginEvent, PluginProvider, usePlugins } from "./lib/plugins/host";
import { SocialProvider } from "./lib/social/SocialProvider";
import { PluginView } from "./components/PluginFrame";
import { text as ptext } from "./lib/plugins/manifest";
import type { PaletteCommand } from "./components/SearchPalette";
import { Lightbulb, Maximize, PanelLeft, Pencil, Puzzle, Settings as SettingsIcon, Sparkles } from "lucide-react";

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    api.getAppInfo().then(setInfo).catch((e) => setBootError(errorText(e)));
    // Background license checks (e.g. a beta key revoked by the developer).
    let un: (() => void) | undefined;
    let alive = true;
    api.onLicenseChanged((i) => setInfo(i)).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, []);

  if (bootError) return <div className="boot-error">Kero: {bootError}</div>;
  if (!info) return <div className="boot" />;

  return (
    <PrefsProvider info={info} onInfo={setInfo}>
      {(prefs) => (
        <I18nProvider lang={prefs.lang}>
          {info.license.locked ? (
            <BetaGate info={info} onInfo={setInfo} />
          ) : (
            <FocusModeProvider>
              <LayoutProvider hasData={!!info.dataDir}>
                <PluginProvider version={info.version} hasData={!!info.dataDir}>
                  <Social hasData={!!info.dataDir}>
                    <Shell info={info} onInfo={setInfo} startView={prefs.startView} />
                  </Social>
                </PluginProvider>
              </LayoutProvider>
            </FocusModeProvider>
          )}
        </I18nProvider>
      )}
    </PrefsProvider>
  );
}

/** Pet friends run while the pet module is on (and there is a data folder). */
function Social({ hasData, children }: { hasData: boolean; children: ReactNode }) {
  const { isOff } = useLayout();
  return <SocialProvider enabled={hasData && !isOff("pet")}>{children}</SocialProvider>;
}

function Shell({ info, onInfo, startView }: { info: AppInfo; onInfo: (i: AppInfo) => void; startView: ViewId }) {
  const { t } = useI18n();
  const nav = useLayout();
  const plugins = usePlugins();
  // The start page is hidden or turned off: the first module in the sidebar instead.
  const [view, setView] = useState<ViewId>(() => (!isModuleId(startView) || nav.isShown(startView) ? startView : firstShown(nav.layout)));
  const [searchOpen, setSearchOpen] = useState(false);
  const [jump, setJump] = useState<JumpTarget | null>(null);
  const [assistant, setAssistant] = useState(false);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [settingsJump, setSettingsJump] = useState<{ section: Section; n: number } | null>(null);
  const [update, setUpdate] = useState<LatestRelease | null>(null);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [updateToast, setUpdateToast] = useState(false);
  const [feedback, setFeedback] = useState<{ kind?: "bug" | "feature" | "other"; title?: string; body?: () => Promise<string> } | null>(null);
  const openFeedback = useCallback(() => setFeedback({}), []);
  const [crash, setCrash] = useState<CrashReport | null>(null);
  const [capture, setCapture] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [mailNew, setMailNew] = useState(0);
  const { focus, toggle: toggleFocus } = useFocusMode();
  const { prefs, setPrefs } = usePrefs();
  const viewRef = useRef(view);
  viewRef.current = view;

  // New mail found by the background check: a badge on 邮件 until you look.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    api
      .onMailNew((e) => {
        if (viewRef.current !== "mail" && e.notify > 0) setMailNew((n) => n + e.notify);
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, []);
  useEffect(() => {
    if (view === "mail") setMailNew(0);
  }, [view]);

  // The paper radar looks for new papers by itself while Kero is open (with the library on).
  const radarCtx = useRef({ info, lang: prefs.lang as string, off: nav.isOff("library") });
  radarCtx.current = { info, lang: prefs.lang, off: nav.isOff("library") };
  useEffect(() => {
    if (!info.dataDir) return;
    return startScheduler(async () => {
      const c = radarCtx.current;
      return { on: !c.off, lang: c.lang, device: deviceOf(c.info), aiReady: radarAiReady(c.info) };
    });
  }, [info.dataDir]);

  const go = useCallback((v: ViewId, j?: { kind: JumpTarget["kind"]; key: string }) => {
    setView(v);
    if (j) setJump({ ...j, nonce: Date.now() });
  }, []);

  /** Open a kero:// link (papers, notebook pages, journal days, cards, ideas). */
  const openKero = useCallback(
    (link: KeroLink) => {
      if (link.kind === "paper") {
        const frag = [link.page ? `page=${link.page}` : "", link.highlight ? `h=${link.highlight}` : ""].filter(Boolean).join("&");
        go("library", { kind: "paper", key: frag ? `${link.key}#${frag}` : link.key });
      } else if (link.kind === "page") go("projects", { kind: "page", key: link.key });
      else if (link.kind === "card") go("projects", { kind: "card", key: link.key });
      else if (link.kind === "project") go("projects", { kind: "project", key: link.key });
      else if (link.kind === "journal") go("journal", { kind: "journal", key: link.key });
      else if (link.kind === "weekly") go("journal", { kind: "weekly", key: link.key });
      else if (link.kind === "review") go("journal", { kind: "review", key: link.key });
      else if (link.kind === "idea") go("ideas", { kind: "idea", key: link.key });
      else if (link.kind === "submission") go("submissions", { kind: "submission", key: link.key });
      else if (link.kind === "graph") go("library", { kind: "graph", key: link.key });
      else if (link.kind === "expense") go("expenses", { kind: "expense", key: link.key });
      else if (link.kind === "course") go("courses", { kind: "course", key: link.page ? `${link.key}#page=${link.page}` : link.key });
      else if (link.kind === "manuscript") {
        const frag = [link.version ? `v=${link.version}` : "", link.page ? `page=${link.page}` : "", link.question ? `q=${link.question}` : ""].filter(Boolean).join("&");
        go("projects", { kind: "manuscript", key: frag ? `${link.key}#${frag}` : link.key });
      }
    },
    [go],
  );

  // Note windows: their links open here; they ask what this window shows.
  useNoteWindowHost();

  // Links clicked in places without an onOpenLink prop (paper details, etc.).
  useEffect(() => {
    const onOpen = (e: Event) => {
      const href = (e as CustomEvent<string>).detail;
      if (typeof href !== "string") return;
      const link = parseKeroLink(href);
      if (link) openKero(link);
      else if (/^(https?:|mailto:)/i.test(href)) void api.openUrl(href).catch(() => {});
    };
    window.addEventListener("kero-open", onOpen);
    return () => window.removeEventListener("kero-open", onOpen);
  }, [openKero]);

  // A paper saved from the browser extension: say so (and find the details of a bare PDF).
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    void api
      .onConnectorImported((e) => {
        if (e.identify) void identifyPaper(e.id).catch(() => {});
        emitPluginEvent("paper.added", { id: e.id, title: e.title });
        showToast({
          text: e.pdf ? t("conn.toastPdf", { title: e.title }) : t("conn.toast", { title: e.title }),
          actions: [{ label: t("common.open"), onClick: () => go("library", { kind: "paper", key: e.id }) }],
        });
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [go, t]);

  // Global idea capture (⌘⇧I / Ctrl+Shift+I, tray menu).
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    api.onQuickCapture(() => setCapture(true)).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Did Kero end unexpectedly last time? Offer a pre-filled bug report.
  useEffect(() => {
    api.diagPendingCrash().then((c) => c && setCrash(c)).catch(() => {});
  }, []);

  // Free updates: the backend checks the website and emits `update-available`.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    api
      .updateStatus()
      .then((s) => alive && s.available && !s.skipped && s.latest && setUpdate(s.latest))
      .catch(() => {});
    api
      .onUpdateAvailable((l) => {
        setUpdate(l);
        setUpdateToast(true);
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, []);

  const showUpdate = useCallback((l: LatestRelease) => {
    setUpdate(l);
    setUpdateToast(false);
    setUpdateOpen(true);
  }, []);
  const skipUpdate = useCallback(() => {
    if (update) api.updatePrefs({ autoCheck: info.update.autoCheck, skipVersion: update.version }).then(onInfo).catch(() => {});
    setUpdate(null);
    setUpdateOpen(false);
    setUpdateToast(false);
  }, [update, info.update.autoCheck, onInfo]);

  // The desktop overview asks the main window to show something.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    api
      .onNavigate((target) => {
        setView(target.view);
        if (target.jump) setJump({ ...target.jump, nonce: Date.now() });
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, []);

  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    api.syncStatus().then((s) => alive && setSync(s)).catch(() => {});
    api.onSyncStatus((s) => setSync(s)).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setAssistant((a) => !a);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openSettings = useCallback(() => setView("settings"), []);
  const onSyncClick = useCallback(() => {
    if (sync?.state === "idle") {
      api.syncNow().catch(() => {});
    } else {
      setSettingsJump({ section: "sync", n: Date.now() });
      setView("settings");
    }
  }, [sync?.state]);
  const openHit = useCallback((hit: SearchHit) => {
    const nonce = Date.now();
    if (hit.kind.startsWith("paper")) {
      setView("library");
      setJump({ kind: "paper", key: hit.key, nonce });
    } else if (hit.kind === "card" || hit.kind === "project") {
      setView("projects");
      setJump({ kind: hit.kind, key: hit.key, nonce });
    } else if (hit.kind === "submission") {
      setView("submissions");
      setJump({ kind: "submission", key: hit.key, nonce });
    } else if (hit.kind === "page") {
      setView("projects");
      setJump({ kind: "page", key: hit.key, nonce });
    } else if (hit.kind === "manuscript") {
      setView("projects");
      setJump({ kind: "manuscript", key: hit.key, nonce });
    } else if (hit.kind === "idea") {
      setView("ideas");
      setJump({ kind: "idea", key: hit.key, nonce });
    } else if (hit.kind === "review") {
      setView("journal");
      setJump({ kind: "review", key: hit.key, nonce });
    } else {
      setView("journal");
      setJump({ kind: hit.kind === "weekly" ? "weekly" : "journal", key: hit.key, nonce });
    }
  }, []);
  useEffect(() => plugins?.setNavigator(setView), [plugins]);
  const openPluginSettings = useCallback(() => {
    setSettingsJump({ section: "plugins", n: Date.now() });
    setView("settings");
  }, []);
  const openSidebarSettings = useCallback(() => {
    setSettingsJump({ section: "sidebar", n: Date.now() });
    setView("settings");
  }, []);
  const commands: PaletteCommand[] = [
    ...MODULES.filter((m) => !nav.isOff(m.id)).map((m) => ({ id: `open.${m.id}`, title: t("cmd.open", { name: t(m.label) }), icon: m.icon, keywords: m.id, run: () => setView(m.id) })),
    { id: "sidebar.edit", title: t("side.edit"), icon: Pencil, keywords: "sidebar", run: () => nav.setEditing(true) },
    { id: "sidebar.settings", title: t("settings.nav.sidebar"), icon: PanelLeft, keywords: "modules sidebar", run: openSidebarSettings },
    { id: "assistant", title: t("ai.assistant"), icon: Sparkles, keywords: "ai", run: () => setAssistant((a) => !a) },
    ...(nav.isOff("ideas") ? [] : [{ id: "idea.capture", title: t("cmd.captureIdea"), icon: Lightbulb, keywords: "idea", run: () => setCapture(true) }]),
    { id: "focus.mode", title: t("focusMode.enter"), icon: Maximize, keywords: "focus", run: toggleFocus },
    { id: "settings", title: t("nav.settings"), icon: SettingsIcon, keywords: "settings preferences", run: () => setView("settings") },
    { id: "plugins", title: t("settings.nav.plugins"), icon: Puzzle, keywords: "plugins extensions", run: openPluginSettings },
    ...(plugins?.commands ?? []).map((c) => ({
      id: `plugin.${c.id}`,
      title: c.title,
      icon: Puzzle,
      keywords: c.pluginId,
      run: () => void plugins!.runCommand(c.pluginId, c.command).catch((e) => showToast({ text: errorText(e) })),
    })),
    ...(plugins?.entries ?? []).flatMap((e) =>
      e.manifest && !e.blocked
        ? e.manifest.contributes.views.map((v) => ({ id: `plugin.view.${e.info.id}.${v.id}`, title: t("cmd.open", { name: ptext(v.title, prefs.lang) }), icon: Puzzle, keywords: e.info.id, run: () => setView(`plugin:${e.info.id}/${v.id}`) }))
        : [],
    ),
  ];
  const platformClass = isMac && isTauri ? "mac-overlay" : "";

  if (!info.dataDir)
    return (
      <div className={platformClass}>
        <WelcomeView onDone={onInfo} />
      </div>
    );

  return (
    <div className={`app ${platformClass}`}>
      <Sidebar
        view={view}
        onChange={setView}
        onSearch={() => setSearchOpen(true)}
        onAssistant={() => setAssistant((a) => !a)}
        assistantOpen={assistant}
        sync={sync}
        onSync={onSyncClick}
        license={info.license}
        update={update}
        onUpdate={() => update && showUpdate(update)}
        onFeedback={openFeedback}
        mailBadge={mailNew}
        onFocusMode={toggleFocus}
        collapsed={prefs.navCollapsed}
        onToggleCollapsed={() => setPrefs({ navCollapsed: !prefs.navCollapsed })}
        onGo={go}
        onSidebarSettings={openSidebarSettings}
        onLicense={() => {
          setSettingsJump({ section: "license", n: Date.now() });
          setView("settings");
        }}
      />
      <main className="main">
        <ErrorBoundary name={`view:${view}`} key={view}>
        {isModuleId(view) && nav.isOff(view) ? (
          <ModuleOff id={view} />
        ) : (
        <>
        {view === "today" && <TodayView info={info} onNavigate={setView} onOpenSettings={openSettings} onGo={go} />}
        {view === "journal" && <JournalView info={info} jump={jump} onOpenSettings={openSettings} />}
        {view === "calendar" && <CalendarView info={info} onInfo={onInfo} onOpenSettings={openSettings} />}
        {view === "library" && <LibraryView jump={jump} aiReady={info.ai.hasKey} onOpenSettings={openSettings} dataDir={info.dataDir ?? undefined} />}
        {view === "settings" && (
          <SettingsView info={info} onInfo={onInfo} sync={sync} jump={settingsJump} onUpdate={showUpdate} onFeedback={openFeedback} />
        )}
        {view === "mail" && <MailView info={info} onInfo={onInfo} onOpenSettings={openSettings} />}
        {view === "board" && <BoardView onGo={go} />}
        {view.startsWith("plugin:") && <PluginView view={view} onSettings={openPluginSettings} />}
        {view === "projects" && <ProjectsView info={info} onInfo={onInfo} jump={jump} onOpenHit={openHit} onOpenSettings={openSettings} onOpenLink={openKero} />}
        {view === "ideas" && <IdeasView info={info} jump={jump} onOpenLink={openKero} onOpenSettings={openSettings} onCapture={() => setCapture(true)} />}
        {view === "submissions" && <SubmissionsView info={info} jump={jump} />}
        {view === "expenses" && <ExpensesView info={info} jump={jump} />}
        {view === "courses" && <CoursesView info={info} jump={jump} />}
        {view === "jobs" && <JobsView info={info} />}
        {view === "pet" && <PetHouse info={info} onInfo={onInfo} />}
        </>
        )}
        </ErrorBoundary>
      </main>
      {assistant && !focus && <PaneResizer id="assistant" target="next" min={300} max={900} />}
      {assistant && !focus && (
        <ErrorBoundary name="assistant">
          <AssistantPanel info={info} onClose={() => setAssistant(false)} onOpenSettings={openSettings} />
        </ErrorBoundary>
      )}
      {update && updateToast && !updateOpen && (
        <UpdateToast latest={update} onView={() => showUpdate(update)} onDismiss={() => setUpdateToast(false)} />
      )}
      {update && updateOpen && (
        <UpdateDialog latest={update} current={info.version} onClose={() => setUpdateOpen(false)} onSkip={skipUpdate} />
      )}
      {feedback && (
        <FeedbackModal
          info={info}
          initialKind={feedback.kind}
          initialTitle={feedback.title}
          initialBody={feedback.body}
          onClose={() => setFeedback(null)}
        />
      )}
      {crash && (
        <CrashNotice
          crash={crash}
          onClose={() => setCrash(null)}
          onReport={() => {
            const id = crash.id;
            setCrash(null);
            setFeedback({ kind: "bug", title: `Crash ${id}`, body: () => api.diagReport(id) });
          }}
        />
      )}
      {capture && (
        <QuickCapture
          onClose={() => setCapture(false)}
          onSaved={(idea) => {
            setCapture(false);
            setToast(t("idea.captured", { title: idea.title.slice(0, 40) }));
            if (view === "ideas") setJump({ kind: "idea", key: idea.id, nonce: Date.now() });
          }}
        />
      )}
      <ToastHost />
      {toast && (
        <div className="toast" onClick={() => go("ideas")}>
          {toast}
        </div>
      )}
      {searchOpen && (
        <SearchPalette
          commands={commands}
          hideHit={(h) => nav.isOff(moduleOfHit(h.kind))}
          onClose={() => setSearchOpen(false)}
          onPick={(hit) => {
            setSearchOpen(false);
            openHit(hit);
          }}
        />
      )}
    </div>
  );
}
