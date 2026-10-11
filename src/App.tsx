import { useEffect, useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { SearchPalette } from "./components/SearchPalette";
import { api, errorText, isMac, isTauri } from "./lib/api";
import type { AppInfo, JumpTarget, ViewId } from "./lib/types";
import { JournalView } from "./views/JournalView";
import { CalendarView } from "./views/CalendarView";
import { SettingsView } from "./views/SettingsView";
import { WelcomeView } from "./views/WelcomeView";
import { PlaceholderView } from "./views/PlaceholderView";

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [view, setView] = useState<ViewId>("journal");
  const [searchOpen, setSearchOpen] = useState(false);
  const [jump, setJump] = useState<JumpTarget | null>(null);

  useEffect(() => {
    api.getAppInfo().then(setInfo).catch((e) => setBootError(errorText(e)));
  }, []);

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

  const platformClass = `${isMac && isTauri ? "mac-overlay" : ""}`;

  if (bootError) return <div className="boot-error">启动失败：{bootError}</div>;
  if (!info) return <div className="boot" />;
  if (!info.dataDir)
    return (
      <div className={platformClass}>
        <WelcomeView onDone={setInfo} />
      </div>
    );

  return (
    <div className={`app ${platformClass}`}>
      <Sidebar view={view} onChange={setView} onSearch={() => setSearchOpen(true)} />
      <main className="main">
        {view === "journal" && <JournalView info={info} jump={jump} onOpenSettings={() => setView("settings")} />}
        {view === "calendar" && <CalendarView info={info} onInfo={setInfo} onOpenSettings={() => setView("settings")} />}
        {view === "settings" && <SettingsView info={info} onInfo={setInfo} />}
        {(view === "library" || view === "mail" || view === "projects" || view === "submissions") && <PlaceholderView view={view} />}
      </main>
      {searchOpen && (
        <SearchPalette
          onClose={() => setSearchOpen(false)}
          onPick={(hit) => {
            setSearchOpen(false);
            setView("journal");
            setJump({ kind: hit.kind, key: hit.key, nonce: Date.now() });
          }}
        />
      )}
    </div>
  );
}
