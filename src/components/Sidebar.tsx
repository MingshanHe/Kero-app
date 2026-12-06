import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowDownCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  KanbanSquare,
  GripVertical,
  KeyRound,
  Link2,
  Loader2,
  Maximize,
  MessageSquarePlus,
  Minus,
  Pencil,
  Plus,
  Puzzle,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import type { JumpTarget, LatestRelease, LicenseStatus, Project, SyncStatus, ViewId } from "../lib/types";
import { api, isMac } from "../lib/api";
import { useI18n } from "../i18n";
import { FocusTimer } from "./FocusTimer";
import { itemKey, moduleDef, moveItem, newKey, useLayout, visibleItems, type NavItem } from "../lib/modules";
import { usePlugins } from "../lib/plugins/host";
import { text as ptext } from "../lib/plugins/manifest";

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
  /** Open something inside a module (pinned projects). */
  onGo?: (v: ViewId, jump?: { kind: JumpTarget["kind"]; key: string }) => void;
  /** Settings → sidebar and modules. */
  onSidebarSettings?: () => void;
}

export function Sidebar({ view, onChange, onSearch, onAssistant, assistantOpen, sync, onSync, license, onLicense, update, onUpdate, onFeedback, mailBadge, onFocusMode, collapsed: collapsedPref, onToggleCollapsed, onGo, onSidebarSettings }: Props) {
  const { t, locale, lang } = useI18n();
  const nav = useLayout();
  const plugins = usePlugins();
  const { layout, setLayout, editing } = nav;
  /** A plugin page's title, or null when the plugin isn't running (then it's not shown). */
  const pluginTitle = (it: Extract<NavItem, { kind: "plugin" }>) => {
    const e = plugins?.entries.find((x) => x.info.id === it.plugin);
    const v = e?.manifest?.contributes.views.find((x) => x.id === it.view);
    return e && v && !e.blocked ? ptext(v.title, lang) : null;
  };
  // Editing needs the labels.
  const collapsed = collapsedPref && !editing;
  const syncLabel = !sync
    ? ""
    : sync.state === "syncing"
      ? t("sync.state.syncing")
      : sync.state === "error"
        ? t("sync.state.error")
        : sync.waiting
          ? t("gsync.paused.short")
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
      {editing ? (
        <NavEditor onDone={() => nav.setEditing(false)} onSettings={onSidebarSettings} />
      ) : (
        <nav
          className="nav"
          onContextMenu={(e) => {
            e.preventDefault();
            nav.setEditing(true);
          }}
        >
          {visibleItems(layout).map((it) => {
            if (it.kind === "sep") return <div key={it.key} className="nav-sep" />;
            if (it.kind === "group")
              return (
                <button
                  key={it.key}
                  className="nav-group"
                  onClick={() => setLayout({ ...layout, items: layout.items.map((x) => (x.kind === "group" && x.key === it.key ? { ...x, collapsed: !x.collapsed } : x)) })}
                  title={collapsed ? it.title : undefined}
                >
                  {it.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <span>{it.title || t("side.group")}</span>
                </button>
              );
            if (it.kind === "project")
              return (
                <button key={it.key} className="nav-item" onClick={() => onGo?.("projects", { kind: "project", key: it.projectId })} title={collapsed ? it.title : undefined}>
                  <KanbanSquare size={17} style={it.color ? { color: it.color } : undefined} />
                  <span>{it.title}</span>
                </button>
              );
            if (it.kind === "plugin") {
              const title = pluginTitle(it);
              if (!title) return null;
              const id = `plugin:${it.plugin}/${it.view}` as ViewId;
              return (
                <button key={it.key} className={`nav-item ${view === id ? "active" : ""}`} onClick={() => onChange(id)} title={collapsed ? title : undefined}>
                  <Puzzle size={17} />
                  <span>{title}</span>
                </button>
              );
            }
            if (it.kind === "link")
              return (
                <button key={it.key} className="nav-item" onClick={() => openLink(it.url)} title={collapsed ? it.title : it.url}>
                  <Link2 size={17} />
                  <span>{it.title || it.url}</span>
                </button>
              );
            const def = moduleDef(it.id);
            const Icon = def.icon;
            const b = it.id === "mail" && mailBadge ? (mailBadge > 99 ? "99+" : String(mailBadge)) : undefined;
            return (
              <button key={it.id} className={`nav-item ${view === it.id ? "active" : ""}`} onClick={() => onChange(it.id)} title={collapsed ? t(def.label) : undefined}>
                <Icon size={17} />
                <span>{t(def.label)}</span>
                {b && <em className="badge mail-badge">{b}</em>}
              </button>
            );
          })}
          {!collapsed && (
            <button className="nav-edit-btn" onClick={() => nav.setEditing(true)} title={t("side.editHint")}>
              <Pencil size={12} /> {t("side.edit")}
            </button>
          )}
        </nav>
      )}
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

function openLink(url: string) {
  if (/^kero:/i.test(url)) window.dispatchEvent(new CustomEvent("kero-open", { detail: url }));
  else void api.openUrl(url).catch(() => {});
}

/** The sidebar in edit mode: drag to reorder, hide modules, add groups, separators, projects, links. */
function NavEditor({ onDone, onSettings }: { onDone: () => void; onSettings?: () => void }) {
  const { t } = useI18n();
  const { layout, setLayout, reset } = useLayout();
  const [drag, setDrag] = useState<{ key: string; over: string | null; after: boolean } | null>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [adding, setAdding] = useState<"" | "project" | "link">("");
  const [link, setLink] = useState({ title: "", url: "" });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !(e.target as HTMLElement | null)?.closest("input") && onDone();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  useEffect(() => {
    if (adding === "project" && !projects) void api.projectsList().then(setProjects, () => setProjects([]));
  }, [adding, projects]);

  const items = layout.items.filter((it) => it.kind !== "module" || !layout.off.includes(it.id));
  const patch = (key: string, p: Partial<NavItem>) => setLayout({ ...layout, items: layout.items.map((it) => (itemKey(it) === key ? ({ ...it, ...p } as NavItem) : it)) });
  const remove = (key: string) => setLayout({ ...layout, items: layout.items.filter((it) => itemKey(it) !== key) });
  const add = (it: NavItem) => setLayout({ ...layout, items: [...layout.items, it] });

  const startDrag = (e: ReactPointerEvent, key: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    let over: string | null = null;
    let after = false;
    setDrag({ key, over: null, after: false });
    const move = (ev: PointerEvent) => {
      const row = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-nav-key]");
      over = row?.dataset.navKey ?? null;
      if (row) {
        const r = row.getBoundingClientRect();
        after = ev.clientY > r.top + r.height / 2;
      }
      setDrag({ key, over, after });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      if (over && over !== key) setLayout(moveItem(layout, key, over, after));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const pinned = new Set(layout.items.flatMap((it) => (it.kind === "project" ? [it.projectId] : [])));
  const linkOk = /^(https?:\/\/|kero:\/\/)\S+$/i.test(link.url.trim());
  const addLink = () => {
    if (!linkOk) return;
    add({ kind: "link", key: newKey("l"), title: link.title.trim() || link.url.trim(), url: link.url.trim() });
    setLink({ title: "", url: "" });
    setAdding("");
  };

  return (
    <div className="nav nav-editing">
      <div className="nav-edit-list">
        {items.map((it) => {
          const key = itemKey(it);
          const mark = drag?.over === key && drag.key !== key ? (drag.after ? "drop-after" : "drop-before") : "";
          const hidden = it.kind === "module" && it.hidden;
          return (
            <div key={key} data-nav-key={key} className={`nav-edit-row ${it.kind} ${hidden ? "is-hidden" : ""} ${drag?.key === key ? "dragging" : ""} ${mark}`}>
              <span className="nav-grip" onPointerDown={(e) => startDrag(e, key)} title={t("side.drag")}>
                <GripVertical size={13} />
              </span>
              {it.kind === "module" ? (
                <>
                  {(() => {
                    const Icon = moduleDef(it.id).icon;
                    return <Icon size={15} />;
                  })()}
                  <span className="grow">{t(moduleDef(it.id).label)}</span>
                  <button className="icon-btn tiny" onClick={() => patch(key, { hidden: !it.hidden } as Partial<NavItem>)} title={it.hidden ? t("side.show") : t("side.hide")}>
                    {it.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </>
              ) : it.kind === "sep" ? (
                <>
                  <span className="nav-sep grow" />
                  <button className="icon-btn tiny" onClick={() => remove(key)} title={t("common.delete")}>
                    <X size={13} />
                  </button>
                </>
              ) : (
                <>
                  {it.kind === "project" ? <KanbanSquare size={15} style={it.color ? { color: it.color } : undefined} /> : it.kind === "link" ? <Link2 size={15} /> : it.kind === "plugin" ? <Puzzle size={15} /> : null}
                  {it.kind === "plugin" ? (
                    <span className="grow">{it.title || it.view}</span>
                  ) : (
                  <input
                    className="grow"
                    value={it.title}
                    placeholder={it.kind === "group" ? t("side.group") : ""}
                    onChange={(e) => patch(key, { title: e.target.value } as Partial<NavItem>)}
                  />
                  )}
                  <button className="icon-btn tiny" onClick={() => remove(key)} title={it.kind === "group" ? t("side.removeGroup") : t("side.unpin")}>
                    <X size={13} />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      {adding === "project" && (
        <div className="nav-edit-add">
          {!projects ? (
            <Loader2 size={14} className="spin" />
          ) : projects.filter((p) => !p.archived && !pinned.has(p.id)).length === 0 ? (
            <span className="muted small">{t("side.noProjects")}</span>
          ) : (
            projects
              .filter((p) => !p.archived && !pinned.has(p.id))
              .map((p) => (
                <button
                  key={p.id}
                  className="nav-item"
                  onClick={() => {
                    add({ kind: "project", key: newKey("p"), projectId: p.id, title: p.name, color: p.color });
                    setAdding("");
                  }}
                >
                  <KanbanSquare size={15} style={{ color: p.color }} />
                  <span>{p.name}</span>
                </button>
              ))
          )}
        </div>
      )}
      {adding === "link" && (
        <div className="nav-edit-add">
          <input autoFocus value={link.title} placeholder={t("side.linkTitle")} onChange={(e) => setLink({ ...link, title: e.target.value })} />
          <input value={link.url} placeholder="https://…" onChange={(e) => setLink({ ...link, url: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addLink()} />
          <button className="btn tiny primary" disabled={!linkOk} onClick={addLink}>
            {t("common.add")}
          </button>
        </div>
      )}
      <div className="nav-edit-tools">
        <button className="chip" onClick={() => add({ kind: "group", key: newKey("g"), title: "" })}>
          <Plus size={12} /> {t("side.addGroup")}
        </button>
        <button className="chip" onClick={() => add({ kind: "sep", key: newKey("s") })}>
          <Minus size={12} /> {t("side.addSep")}
        </button>
        <button className={`chip ${adding === "project" ? "on" : ""}`} onClick={() => setAdding(adding === "project" ? "" : "project")}>
          <KanbanSquare size={12} /> {t("side.addProject")}
        </button>
        <button className={`chip ${adding === "link" ? "on" : ""}`} onClick={() => setAdding(adding === "link" ? "" : "link")}>
          <Link2 size={12} /> {t("side.addLink")}
        </button>
      </div>
      <div className="nav-edit-foot">
        <button className="icon-btn" onClick={reset} title={t("side.reset")}>
          <RotateCcw size={14} />
        </button>
        {onSettings && (
          <button className="icon-btn" onClick={onSettings} title={t("side.more")}>
            <SlidersHorizontal size={14} />
          </button>
        )}
        <span className="grow" />
        <button className="btn small primary" onClick={onDone}>
          <Check size={13} /> {t("side.done")}
        </button>
      </div>
    </div>
  );
}
