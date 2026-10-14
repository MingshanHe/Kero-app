// A drag handle between a side panel and the content next to it: drag to change the panel's width,
// double-click to reset it, and (for left panels) a button to collapse / expand it. Placed as the
// panel's sibling in the flex row; the width and collapsed state are remembered per panel.
import { useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "../i18n";

interface Saved {
  w?: number;
  c?: boolean;
}

const load = (key: string): Saved => {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}") as Saved;
  } catch {
    return {};
  }
};
const save = (key: string, s: Saved) => {
  try {
    localStorage.setItem(key, JSON.stringify(s));
  } catch {
    /* private mode etc. */
  }
};

interface Props {
  /** Remembered under this name. */
  id: string;
  /** The panel is before the handle ("prev": a left sidebar) or after it ("next": a right panel). */
  target?: "prev" | "next";
  min?: number;
  max?: number;
  collapsible?: boolean;
}

export function PaneResizer({ id, target = "prev", min = 150, max = 640, collapsible = target === "prev" }: Props) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const key = `kero.pane.${id}`;
  const state = useRef<Saved>(load(key));
  const [collapsed, setCollapsed] = useState(!!state.current.c && collapsible);

  const pane = () => {
    const el = ref.current;
    return (target === "prev" ? el?.previousElementSibling : el?.nextElementSibling) as HTMLElement | null;
  };

  const applyWidth = (el: HTMLElement, w?: number) => {
    if (w) {
      el.style.width = `${w}px`;
      el.style.minWidth = "0";
      el.style.maxWidth = "none";
      el.style.flexBasis = "auto";
    } else {
      el.style.width = "";
      el.style.minWidth = "";
      el.style.maxWidth = "";
      el.style.flexBasis = "";
    }
  };

  // Every render: the panel element may have been re-created.
  useLayoutEffect(() => {
    const el = pane();
    if (!el) return;
    if (state.current.w && el.style.width !== `${state.current.w}px`) applyWidth(el, state.current.w);
    el.classList.toggle("pane-collapsed", collapsed);
    // Side panels disappear in focus mode.
    el.classList.add("pane-side");
  });

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    state.current = { ...state.current, c: next };
    save(key, state.current);
  };

  const onMouseDown = (e: ReactMouseEvent) => {
    if (collapsed || e.button !== 0) return;
    const el = pane();
    if (!el) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = el.getBoundingClientRect().width;
    document.body.classList.add("pane-dragging");
    const move = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const w = Math.min(max, Math.max(min, target === "prev" ? startW + dx : startW - dx));
      applyWidth(el, Math.round(w));
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("pane-dragging");
      state.current = { ...state.current, w: Math.round(el.getBoundingClientRect().width) };
      save(key, state.current);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const reset = () => {
    const el = pane();
    if (el) applyWidth(el);
    state.current = { c: state.current.c };
    save(key, state.current);
  };

  return (
    <div ref={ref} className={`pane-split ${target} ${collapsed ? "collapsed" : ""}`}>
      {!collapsed && <div className="pane-grip" onMouseDown={onMouseDown} onDoubleClick={reset} title={t("pane.resizeHint")} />}
      {collapsible && (
        <button className="pane-toggle" onClick={toggle} title={collapsed ? t("pane.expand") : t("pane.collapse")}>
          {collapsed ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
        </button>
      )}
    </div>
  );
}
