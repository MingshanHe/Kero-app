import { BookOpen, CalendarDays, KanbanSquare, Mail, NotebookPen, Search, Send, Settings } from "lucide-react";
import type { ViewId } from "../lib/types";
import { isMac } from "../lib/api";

interface Props {
  view: ViewId;
  onChange: (v: ViewId) => void;
  onSearch: () => void;
}

const NAV: { id: ViewId; label: string; icon: typeof NotebookPen; badge?: string }[] = [
  { id: "journal", label: "日报", icon: NotebookPen },
  { id: "calendar", label: "日历", icon: CalendarDays },
  { id: "library", label: "文献", icon: BookOpen, badge: "v0.2" },
  { id: "mail", label: "邮件", icon: Mail, badge: "v0.3" },
  { id: "projects", label: "项目", icon: KanbanSquare, badge: "v0.3" },
  { id: "submissions", label: "投稿", icon: Send, badge: "v0.3" },
];

export function Sidebar({ view, onChange, onSearch }: Props) {
  return (
    <aside className="sidebar">
      <div className="sidebar-drag" data-tauri-drag-region />
      <div className="brand" data-tauri-drag-region>
        <img src="/kero.png" alt="" width={26} height={26} />
        <span>Kero</span>
      </div>
      <button className="search-trigger" onClick={onSearch}>
        <Search size={15} />
        <span>搜索</span>
        <kbd>{isMac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      <nav className="nav">
        {NAV.map(({ id, label, icon: Icon, badge }) => (
          <button key={id} className={`nav-item ${view === id ? "active" : ""}`} onClick={() => onChange(id)}>
            <Icon size={17} />
            <span>{label}</span>
            {badge && <em className="badge">{badge}</em>}
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <button className={`nav-item ${view === "settings" ? "active" : ""}`} onClick={() => onChange("settings")}>
          <Settings size={17} />
          <span>设置</span>
        </button>
      </div>
    </aside>
  );
}
