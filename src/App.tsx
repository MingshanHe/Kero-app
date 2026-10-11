import { useCallback, useEffect, useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { SearchPalette } from "./components/SearchPalette";
import { api, errorText, isMac, isTauri } from "./lib/api";
import type { AppInfo, JumpTarget, ViewId } from "./lib/types";
import { PrefsProvider } from "./lib/prefs";
import { I18nProvider } from "./i18n";
import { JournalView } from "./views/JournalView";
import { CalendarView } from "./views/CalendarView";
import { SettingsView } from "./views/SettingsView";
import { WelcomeView } from "./views/WelcomeView";
import { PlaceholderView } from "./views/PlaceholderView";
import { LibraryView } from "./views/library/LibraryView";

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    api.getAppInfo().then(setInfo).catch((e) => setBootError(errorText(e)));
  }, []);

  if (bootError) return <div className="boot-error">Kero: {bootError}</div>;
  if (!info) return <div className="boot" />;

  return (
    <PrefsProvider info={info} onInfo={setInfo}>
      {(prefs) => (
        <I18nProvider lang={prefs.lang}>
          <Shell info={info} onInfo={setInfo} startView={prefs.startView} />
        </I18nProvider>
      )}
    </PrefsProvider>
  );
}

function Shell({ info, onInfo, startView }: { info: AppInfo; onInfo: (i: AppInfo) => void; startView: ViewId }) {
  const [view, setView] = useState<ViewId>(startView);
  const [searchOpen, setSearchOpen] = useState(false);
  const [jump, setJump] = useState<JumpTarget | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openSettings = useCallback(() => setView("settings"), []);
  const platformClass = isMac && isTauri ? "mac-overlay" : "";

  if (!info.dataDir)
    return (
      <div className={platformClass}>
        <WelcomeView onDone={onInfo} />
      </div>
    );

  return (
    <div className={`app ${platformClass}`}>
      <Sidebar view={view} onChange={setView} onSearch={() => setSearchOpen(true)} />
      <main className="main">
        {view === "journal" && <JournalView info={info} jump={jump} onOpenSettings={openSettings} />}
        {view === "calendar" && <CalendarView info={info} onInfo={onInfo} onOpenSettings={openSettings} />}
        {view === "library" && <LibraryView jump={jump} />}
        {view === "settings" && <SettingsView info={info} onInfo={onInfo} />}
        {(view === "mail" || view === "projects" || view === "submissions") && <PlaceholderView view={view} />}
      </main>
      {searchOpen && (
        <SearchPalette
          onClose={() => setSearchOpen(false)}
          onPick={(hit) => {
            setSearchOpen(false);
            const isPaper = hit.kind.startsWith("paper");
            setView(isPaper ? "library" : "journal");
            setJump({ kind: isPaper ? "paper" : hit.kind === "weekly" ? "weekly" : "journal", key: hit.key, nonce: Date.now() });
          }}
        />
      )}
    </div>
  );
}
