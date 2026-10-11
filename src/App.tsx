import { useCallback, useEffect, useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { SearchPalette } from "./components/SearchPalette";
import { api, errorText, isMac, isTauri } from "./lib/api";
import type { AppInfo, CrashReport, JumpTarget, LatestRelease, SearchHit, SyncStatus, ViewId } from "./lib/types";
import { PrefsProvider } from "./lib/prefs";
import { I18nProvider } from "./i18n";
import { JournalView } from "./views/JournalView";
import { CalendarView } from "./views/CalendarView";
import { SettingsView, type Section } from "./views/SettingsView";
import { WelcomeView } from "./views/WelcomeView";
import { LibraryView } from "./views/library/LibraryView";
import { MailView } from "./views/mail/MailView";
import { ProjectsView } from "./views/projects/ProjectsView";
import { SubmissionsView } from "./views/submissions/SubmissionsView";
import { TodayView } from "./views/TodayView";
import { AssistantPanel } from "./components/AssistantPanel";
import { UpdateDialog, UpdateToast } from "./components/UpdateDialog";
import { FeedbackModal } from "./components/FeedbackModal";
import { CrashNotice } from "./components/CrashNotice";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { BetaGate } from "./components/BetaGate";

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
            <Shell info={info} onInfo={setInfo} startView={prefs.startView} />
          )}
        </I18nProvider>
      )}
    </PrefsProvider>
  );
}

function Shell({ info, onInfo, startView }: { info: AppInfo; onInfo: (i: AppInfo) => void; startView: ViewId }) {
  const [view, setView] = useState<ViewId>(startView);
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
    } else {
      setView("journal");
      setJump({ kind: hit.kind === "weekly" ? "weekly" : "journal", key: hit.key, nonce });
    }
  }, []);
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
        onLicense={() => {
          setSettingsJump({ section: "license", n: Date.now() });
          setView("settings");
        }}
      />
      <main className="main">
        <ErrorBoundary name={`view:${view}`} key={view}>
        {view === "today" && <TodayView info={info} onNavigate={setView} onOpenSettings={openSettings} />}
        {view === "journal" && <JournalView info={info} jump={jump} onOpenSettings={openSettings} />}
        {view === "calendar" && <CalendarView info={info} onInfo={onInfo} onOpenSettings={openSettings} />}
        {view === "library" && <LibraryView jump={jump} aiReady={info.ai.hasKey} onOpenSettings={openSettings} />}
        {view === "settings" && (
          <SettingsView info={info} onInfo={onInfo} sync={sync} jump={settingsJump} onUpdate={showUpdate} onFeedback={openFeedback} />
        )}
        {view === "mail" && <MailView info={info} onInfo={onInfo} onOpenSettings={openSettings} />}
        {view === "projects" && <ProjectsView info={info} jump={jump} onOpenHit={openHit} onOpenSettings={openSettings} />}
        {view === "submissions" && <SubmissionsView info={info} jump={jump} />}
        </ErrorBoundary>
      </main>
      {assistant && (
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
      {searchOpen && (
        <SearchPalette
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
