// Focus mode for writing: hides the sidebar and every side panel so only the page being written
// stays, with a small bar to go full screen or come back. Toggle: ⌘\ / Ctrl+\, or ⌘⇧F / Ctrl+Shift+F.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize, Minimize2, Shrink } from "lucide-react";
import { isTauri } from "../lib/api";
import { useI18n } from "../i18n";

interface FocusCtx {
  focus: boolean;
  setFocus: (on: boolean) => void;
  toggle: () => void;
  /** Focus mode and the window in full screen at once (the command center's wall view). */
  wall: () => void;
}

const Ctx = createContext<FocusCtx>({ focus: false, setFocus: () => {}, toggle: () => {}, wall: () => {} });
export const useFocusMode = () => useContext(Ctx);

export async function windowFullscreen(on?: boolean): Promise<boolean> {
  try {
    if (isTauri) {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      const now = await w.isFullscreen();
      const next = on ?? !now;
      if (next !== now) await w.setFullscreen(next);
      return next;
    }
    const now = !!document.fullscreenElement;
    const next = on ?? !now;
    if (next && !now) await document.documentElement.requestFullscreen();
    if (!next && now) await document.exitFullscreen();
    return next;
  } catch {
    return false;
  }
}

export function FocusModeProvider({ children }: { children: ReactNode }) {
  const [focus, setFocusState] = useState(false);
  const [full, setFull] = useState(false);
  const fullRef = useRef(false);
  fullRef.current = full;
  const { t } = useI18n();

  const setFocus = useCallback((on: boolean) => {
    setFocusState(on);
    // Leaving focus mode also leaves the full screen it may have entered.
    if (!on && fullRef.current) void windowFullscreen(false).then(setFull);
  }, []);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const toggle = useCallback(() => setFocus(!focusRef.current), [setFocus]);
  const wall = useCallback(() => {
    setFocusState(true);
    void windowFullscreen(true).then(setFull);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("focus-mode", focus);
  }, [focus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if ((mod && e.key === "\\") || (mod && e.shiftKey && e.key.toLowerCase() === "f")) {
        e.preventDefault();
        toggle();
      } else if (e.key === "Escape" && document.body.classList.contains("focus-mode")) {
        // Esc leaves focus mode unless it is closing something else (menus, dialogs, formulas…).
        const el = document.activeElement as HTMLElement | null;
        const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
        if (!typing && !document.querySelector(".overlay, .menu")) setFocus(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, setFocus]);

  return (
    <Ctx.Provider value={{ focus, setFocus, toggle, wall }}>
      {children}
      {focus && (
        <div className="focus-bar">
          <button onClick={() => void windowFullscreen().then(setFull)} title={full ? t("focusMode.exitFull") : t("focusMode.full")}>
            {full ? <Shrink size={14} /> : <Maximize size={14} />}
            <span>{full ? t("focusMode.exitFull") : t("focusMode.full")}</span>
          </button>
          <button onClick={() => setFocus(false)} title={t("focusMode.exitHint")}>
            <Minimize2 size={14} />
            <span>{t("focusMode.exit")}</span>
          </button>
        </div>
      )}
    </Ctx.Provider>
  );
}

/** The button placed in page headers (journal, notebook, course notes). */
export function FocusButton({ className = "icon-btn" }: { className?: string }) {
  const { focus, toggle } = useFocusMode();
  const { t } = useI18n();
  return (
    <button className={`${className} focus-toggle ${focus ? "on" : ""}`} onClick={toggle} title={focus ? t("focusMode.exitHint") : t("focusMode.enterHint")}>
      {focus ? <Minimize2 size={15} /> : <Maximize size={15} />}
    </button>
  );
}
