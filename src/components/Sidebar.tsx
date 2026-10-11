import { BookOpen, CalendarDays, KanbanSquare, Mail, NotebookPen, Search, Send, Settings } from "lucide-react";
import type { ViewId } from "../lib/types";
import { isMac } from "../lib/api";
import { useI18n, type TKey } from "../i18n";

interface Props {
  view: ViewId;
  onChange: (v: ViewId) => void;
  onSearch: () => void;
}

const NAV: { id: ViewId; label: TKey; icon: typeof NotebookPen; badge?: string }[] = [
  { id: "journal", label: "nav.journal", icon: NotebookPen },
  { id: "calendar", label: "nav.calendar", icon: CalendarDays },
  { id: "library", label: "nav.library", icon: BookOpen },
  { id: "mail", label: "nav.mail", icon: Mail, badge: "v0.3" },
  { id: "projects", label: "nav.projects", icon: KanbanSquare, badge: "v0.3" },
  { id: "submissions", label: "nav.submissions", icon: Send, badge: "v0.3" },
];

export function Sidebar({ view, onChange, onSearch }: Props) {
  const { t } = useI18n();
  return (
    <aside className="sidebar">
      <div className="sidebar-drag" data-tauri-drag-region />
      <div className="brand" data-tauri-drag-region>
        <img src="/kero.png" alt="" width={26} height={26} />
        <span>Kero</span>
      </div>
      <button className="search-trigger" onClick={onSearch}>
        <Search size={15} />
        <span>{t("search.button")}</span>
        <kbd>{isMac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      <nav className="nav">
        {NAV.map(({ id, label, icon: Icon, badge }) => (
          <button key={id} className={`nav-item ${view === id ? "active" : ""}`} onClick={() => onChange(id)}>
            <Icon size={17} />
            <span>{t(label)}</span>
            {badge && <em className="badge">{badge}</em>}
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <button className={`nav-item ${view === "settings" ? "active" : ""}`} onClick={() => onChange("settings")}>
          <Settings size={17} />
          <span>{t("nav.settings")}</span>
        </button>
      </div>
    </aside>
  );
}
