import { ArrowDownCircle, BookOpen, Briefcase, CalendarDays, ChevronLeft, ChevronRight, Cloud, CloudOff, GraduationCap, KanbanSquare, KeyRound, Lightbulb, Loader2, Mail, Maximize, MessageSquarePlus, NotebookPen, Receipt, Search, Send, Settings, Sparkles, Sun } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import type { LatestRelease, LicenseStatus, SyncStatus, ViewId } from "../lib/types";
import { isMac } from "../lib/api";
import { useI18n, type TKey } from "../i18n";
import { FocusTimer } from "./FocusTimer";

interface Props {
  view: ViewId;
  onChange: (v: ViewId) => void;
  onSearch: () => void;
  onAssistant: () => void;
  assistantOpen: boolean;
  sync: SyncStatus | null;
  onSync: () => void;
  license: LicenseStatus;
  onLicense: () => void;
  update: LatestRelease | null;
  onUpdate: () => void;
  onFeedback: () => void;
  /** New mail since you last opened 邮件. */
  mailBadge?: number;
  /** Hide everything but the page being written. */
  onFocusMode?: () => void;
  /** Icons only. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** Labs features that are turned on. */
  labs?: { jobs?: boolean };
}

const NAV: { id: ViewId; label: TKey; icon: typeof NotebookPen; badge?: string }[] = [
  { id: "today", label: "nav.today", icon: Sun },
  { id: "journal", label: "nav.journal", icon: NotebookPen },
  { id: "calendar", label: "nav.calendar", icon: CalendarDays },
  { id: "library", label: "nav.library", icon: BookOpen },
  { id: "mail", label: "nav.mail", icon: Mail },
  { id: "projects", label: "nav.projects", icon: KanbanSquare },
  { id: "courses", label: "nav.courses", icon: GraduationCap },
  { id: "ideas", label: "nav.ideas", icon: Lightbulb },
  { id: "submissions", label: "nav.submissions", icon: Send },
  { id: "expenses", label: "nav.expenses", icon: Receipt },
];
const JOBS_NAV = { id: "jobs" as ViewId, label: "nav.jobs" as TKey, icon: Briefcase, badge: undefined as string | undefined };

export function Sidebar({ view, onChange, onSearch, onAssistant, assistantOpen, sync, onSync, license, onLicense, update, onUpdate, onFeedback, mailBadge, onFocusMode, collapsed, onToggleCollapsed, labs }: Props) {
  const { t, locale } = useI18n();
  const syncLabel = !sync
    ? ""
    : sync.state === "syncing"
      ? t("sync.state.syncing")
      : sync.state === "error"
        ? t("sync.state.error")
        : sync.lastSync
          ? t("sync.short", { time: formatDistanceToNow(new Date(sync.lastSync), { addSuffix: true, locale }) })
          : t("sync.state.never");
  return (
    <aside className={`sidebar ${collapsed ? "collapsed" : ""}`}>
      <div className="sidebar-drag" data-tauri-drag-region />
      <div className="brand" data-tauri-drag-region>
        <img src="/kero.svg" alt="" width={26} height={26} />
        <span>Kero</span>
        {license.beta && <em className="beta-badge">Beta</em>}
        {onFocusMode && (
          <button className="icon-btn brand-focus" onClick={onFocusMode} title={`${t("focusMode.enter")} — ${t("focusMode.enterHint")}`}>
            <Maximize size={15} />
          </button>
        )}
      </div>
      <button className="search-trigger" onClick={onSearch} title={collapsed ? t("search.button") : undefined}>
        <Search size={15} />
        <span>{t("search.button")}</span>
        <kbd>{isMac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      <nav className="nav">
        {(labs?.jobs ? [...NAV, JOBS_NAV] : NAV).map(({ id, label, icon: Icon, badge }) => {
          const b = id === "mail" && mailBadge ? (mailBadge > 99 ? "99+" : String(mailBadge)) : badge;
          return (
            <button key={id} className={`nav-item ${view === id ? "active" : ""}`} onClick={() => onChange(id)} title={collapsed ? t(label) : undefined}>
              <Icon size={17} />
              <span>{t(label)}</span>
              {b && <em className={`badge ${id === "mail" ? "mail-badge" : ""}`}>{b}</em>}
            </button>
          );
        })}
      </nav>
      <div className="sidebar-foot">
        <FocusTimer />
        {update && (
          <button className="nav-item update-item" onClick={onUpdate}>
            <ArrowDownCircle size={17} />
            <span>{t("upd.sideItem", { v: update.version })}</span>
          </button>
        )}
        {(license.state === "trial" || license.state === "expired" || license.state === "offline") && (
          <button className={`nav-item license-item ${license.state}`} onClick={onLicense}>
            <KeyRound size={17} />
            <span>
              {license.state === "trial"
                ? t("lic.sideTrial", { n: license.trialDaysLeft })
                : license.state === "expired"
                  ? t("lic.sideExpired")
                  : t("lic.sideOffline")}
            </span>
          </button>
        )}
        {sync && sync.state !== "off" && (
          <button
            className={`nav-item sync-item ${sync.state}`}
            onClick={onSync}
            title={sync.state === "error" ? sync.error ?? "" : sync.state === "idle" ? t("sync.now") : ""}
          >
            {sync.state === "syncing" ? <Loader2 size={17} className="spin" /> : sync.state === "error" ? <CloudOff size={17} /> : <Cloud size={17} />}
            <span>{syncLabel}</span>
          </button>
        )}
        <button className={`nav-item ${assistantOpen ? "active" : ""}`} onClick={onAssistant} title={collapsed ? t("ai.assistant") : undefined}>
          <Sparkles size={17} />
          <span>{t("ai.assistant")}</span>
          <kbd className="nav-kbd">{isMac ? "⌘J" : "Ctrl J"}</kbd>
        </button>
        <button className="nav-item" onClick={onFeedback} title={collapsed ? t("fb.sidebar") : undefined}>
          <MessageSquarePlus size={17} />
          <span>{t("fb.sidebar")}</span>
        </button>
        <button className={`nav-item ${view === "settings" ? "active" : ""}`} onClick={() => onChange("settings")} title={collapsed ? t("nav.settings") : undefined}>
          <Settings size={17} />
          <span>{t("nav.settings")}</span>
        </button>
      </div>
      {onToggleCollapsed && (
        <button className="sidebar-handle" onClick={onToggleCollapsed} title={collapsed ? t("pane.expandNav") : t("pane.collapseNav")} aria-label={collapsed ? t("pane.expandNav") : t("pane.collapseNav")}>
          {collapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
        </button>
      )}
    </aside>
  );
}
