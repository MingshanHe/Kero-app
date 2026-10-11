import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowUpRight, Check, Cloud, CloudOff, GripVertical, Loader2, Maximize2, Pencil, Plus, RefreshCw, RotateCcw, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { api, errorText, isTauri } from "../lib/api";
import type { AppInfo, BriefData, NavigateTarget, SyncStatus } from "../lib/types";
import { I18nProvider, useI18n } from "../i18n";
import { readPrefs, useApplyAppearance } from "../lib/prefs";
import { ymd } from "../lib/dates";
import {
  boxOf,
  compact,
  COLS,
  DEFAULT_LAYOUT,
  DEFAULT_SIZE,
  GAP,
  layoutRows,
  loadLayout,
  MIN_SIZE,
  PANEL_TYPES,
  ROW_H,
  type Item,
  type PanelType,
} from "./grid";
import { PANEL_META, PanelBody, panelSummary, type PanelCtx } from "./panels";

export function WidgetApp() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const load = useCallback(() => {
    api.getAppInfo().then(setInfo).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    let un: (() => void) | undefined;
    let alive = true;
    api.onWidgetConfig(load).then((u) => (alive ? (un = u) : u()));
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
      <Overview info={info} />
    </I18nProvider>
  );
}

type Drag = { id: string; mode: "move" | "resize"; dx: number; dy: number; start: Item };

function Overview({ info }: { info: AppInfo }) {
  const { t, fmt, locale } = useI18n();
  const [data, setData] = useState<BriefData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [edit, setEdit] = useState(false);
  const [items, setItems] = useState<Item[]>(() => loadLayout(info.widget.layout));
  const [now, setNow] = useState(() => new Date());
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const lastLoad = useRef(0);
  const layoutJson = useRef(JSON.stringify(info.widget.layout ?? null));

  // A layout reset from the settings page.
  useEffect(() => {
    const j = JSON.stringify(info.widget.layout ?? null);
    if (j !== layoutJson.current) {
      layoutJson.current = j;
      setItems(loadLayout(info.widget.layout));
    }
  }, [info.widget.layout]);

  const refresh = useCallback(async () => {
    lastLoad.current = Date.now();
    setLoading(true);
    try {
      setData(await api.briefData(ymd(new Date())));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 5 * 60_000);
    const onFocus = () => Date.now() - lastLoad.current > 60_000 && void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  // Clock; reload when the day changes.
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow((prev) => {
        const n = new Date();
        if (ymd(n) !== ymd(prev)) void refresh();
        return n;
      });
    }, 20_000);
    return () => window.clearInterval(id);
  }, [refresh]);

  // Data folder changes (edits in the main window, GitHub sync, other computer).
  useEffect(() => {
    let timer: number | undefined;
    const subs: (() => void)[] = [];
    let alive = true;
    const keep = (u: () => void) => (alive ? subs.push(u) : u());
    api
      .onVaultChanged(() => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void refresh(), 1500);
      })
      .then(keep);
    api.syncStatus().then((s) => alive && setSync(s)).catch(() => {});
    api.onSyncStatus(setSync).then(keep);
    api.onWidgetEdit(setEdit).then(keep);
    let boundsTimer: number | undefined;
    api
      .onWindowBounds((b) => {
        window.clearTimeout(boundsTimer);
        boundsTimer = window.setTimeout(() => void api.widgetSaveBounds(b.x, b.y, b.width, b.height), 700);
      })
      .then(keep);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      subs.forEach((u) => u());
    };
  }, [refresh]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const persist = useCallback((next: Item[]) => {
    layoutJson.current = JSON.stringify(next);
    void api.widgetSaveLayout(next);
  }, []);

  const open = useCallback((target: NavigateTarget) => void api.widgetOpenMain(target), []);
  const ctx: PanelCtx = { info, data, now, open, refresh: () => void refresh() };

  const colW = Math.max(12, (width - (COLS - 1) * GAP) / COLS);
  const cell = { x: colW + GAP, y: ROW_H + GAP };

  const startDrag = (e: ReactPointerEvent, id: string, mode: "move" | "resize") => {
    if (!edit || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const start = items.find((i) => i.i === id);
    if (!start) return;
    const base = items;
    const px = e.clientX;
    const py = e.clientY;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - px;
      const dy = ev.clientY - py;
      let next: Item;
      if (mode === "move") {
        next = { ...start, x: Math.round(start.x + dx / cell.x), y: Math.max(0, Math.round(start.y + dy / cell.y)) };
      } else {
        const min = MIN_SIZE[start.type];
        next = {
          ...start,
          collapsed: false,
          w: Math.max(min.w, Math.min(COLS - start.x, Math.round(start.w + dx / cell.x))),
          h: Math.max(min.h, Math.round(start.h + dy / cell.y)),
        };
      }
      setItems(compact(base.map((i) => (i.i === id ? next : i)), id));
      setDrag({ id, mode, dx, dy, start });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      setItems((cur) => {
        const done = compact(cur);
        persist(done);
        return done;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const toggleCollapse = (id: string) =>
    setItems((cur) => {
      const next = compact(cur.map((i) => (i.i === id ? { ...i, collapsed: !i.collapsed } : i)));
      persist(next);
      return next;
    });

  const remove = (id: string) =>
    setItems((cur) => {
      const next = compact(cur.filter((i) => i.i !== id));
      persist(next);
      return next;
    });

  const add = (type: PanelType) => {
    setAddOpen(false);
    setItems((cur) => {
      const size = DEFAULT_SIZE[type];
      const next = compact([...cur, { i: type, type, x: 0, y: layoutRows(cur), ...size }]);
      persist(next);
      return next;
    });
  };

  const reset = () => {
    const next = compact(DEFAULT_LAYOUT);
    setItems(next);
    persist(next);
  };

  const missing = PANEL_TYPES.filter((p) => !items.some((i) => i.type === p));
  const rows = layoutRows(items);
  const style = { "--w-alpha": String(info.widget.opacity ?? 0.72) } as CSSProperties;

  return (
    <div className={`overview ${edit ? "editing" : ""} ${isTauri ? "" : "demo"}`} style={style}>
      <header className="ov-head" data-tauri-drag-region={edit || undefined}>
        <div className="ov-clock" data-tauri-drag-region={edit || undefined}>
          <b>{fmt.time(now)}</b>
          <span>
            {fmt.monthDay(now)} {fmt.weekdayShort(now)}
          </span>
        </div>
        <span className="ov-spacer" data-tauri-drag-region={edit || undefined} />
        {!edit && sync && sync.state !== "off" && (
          <span className={`ov-sync ${sync.state}`} title={sync.error ?? ""}>
            {sync.state === "syncing" ? <Loader2 size={12} className="spin" /> : sync.state === "error" ? <CloudOff size={12} /> : <Cloud size={12} />}
            {sync.state === "idle" && sync.lastSync ? formatDistanceToNow(new Date(sync.lastSync), { addSuffix: true, locale }) : ""}
          </span>
        )}
        {edit ? (
          <>
            {missing.length > 0 && (
              <div className="ov-add">
                <button className="ov-btn" onClick={() => setAddOpen((o) => !o)}>
                  <Plus size={13} /> {t("w.addPanel")}
                </button>
                {addOpen && (
                  <div className="ov-add-menu">
                    {missing.map((p) => {
                      const Icon = PANEL_META[p].icon;
                      return (
                        <button key={p} onClick={() => add(p)}>
                          <Icon size={13} /> {t(PANEL_META[p].title)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            <button className="ov-btn" onClick={reset} title={t("w.resetLayout")}>
              <RotateCcw size={13} />
            </button>
            <button className="ov-btn primary" onClick={() => setEdit(false)}>
              <Check size={13} /> {t("w.done")}
            </button>
          </>
        ) : (
          <div className="ov-tools">
            <button className="ov-icon" title={t("w.refresh")} onClick={() => void refresh()}>
              <RefreshCw size={13} className={loading ? "spin" : ""} />
            </button>
            <button className="ov-icon" title={t("w.editLayout")} onClick={() => setEdit(true)}>
              <Pencil size={13} />
            </button>
            <button className="ov-icon" title={t("w.openKero")} onClick={() => void api.widgetOpenMain(null)}>
              <ArrowUpRight size={14} />
            </button>
          </div>
        )}
      </header>
      {error && !data && <div className="w-error ov-error">{error}</div>}

      <div className="ov-grid-wrap">
        <div className="ov-grid" ref={gridRef} style={{ height: rows * cell.y }}>
          {drag && (
            <div className="ov-placeholder" style={boxOf(items.find((i) => i.i === drag.id) ?? drag.start, colW)} />
          )}
          {items.map((it) => {
            const meta = PANEL_META[it.type];
            const Icon = meta.icon;
            let box = boxOf(it, colW);
            const dragging = drag?.id === it.i;
            if (dragging && drag) {
              const b0 = boxOf(drag.start, colW);
              box =
                drag.mode === "move"
                  ? { ...b0, left: b0.left + drag.dx, top: b0.top + drag.dy }
                  : { ...b0, width: Math.max(80, b0.width + drag.dx), height: Math.max(ROW_H, b0.height + drag.dy) };
            }
            const summary = panelSummary(it.type, ctx, t);
            return (
              <section key={it.i} className={`ov-panel ${it.collapsed ? "collapsed" : ""} ${dragging ? "dragging" : ""}`} style={box}>
                <div
                  className="ov-panel-head"
                  onPointerDown={(e) => startDrag(e, it.i, "move")}
                  onDoubleClick={() => !edit && toggleCollapse(it.i)}
                  title={edit ? "" : t("w.collapseHint")}
                >
                  {edit && <GripVertical size={13} className="ov-grip" />}
                  <Icon size={13} />
                  <span className="ov-panel-title">{t(meta.title)}</span>
                  {summary && <span className="ov-summary">{summary}</span>}
                  {edit && (
                    <button className="ov-x" onPointerDown={(e) => e.stopPropagation()} onClick={() => remove(it.i)} title={t("w.removePanel")}>
                      <X size={12} />
                    </button>
                  )}
                </div>
                {!it.collapsed && (
                  <div className="ov-panel-body">
                    <PanelBody type={it.type} ctx={ctx} />
                  </div>
                )}
                {edit && !it.collapsed && <div className="ov-resize" onPointerDown={(e) => startDrag(e, it.i, "resize")} />}
              </section>
            );
          })}
        </div>
        {items.length === 0 && (
          <div className="w-empty ov-none">
            {t("w.noPanels")}{" "}
            <button className="w-link" onClick={() => setEdit(true)}>
              {t("w.editLayout")}
            </button>
          </div>
        )}
      </div>
      {edit && (
        <>
          <div className="ov-edit-hint">{t("w.editHint")}</div>
          <button className="ov-win-resize" title={t("w.resizeWindow")} onPointerDown={() => void api.windowStartResize()}>
            <Maximize2 size={12} />
          </button>
        </>
      )}
    </div>
  );
}
