// Navigation of the iPhone app: pages pushed over the tabs, one on top of the
// other, each with a back button and a swipe from the left edge.
//
//   const nav = useNav();
//   nav.push(() => <ExpenseDetail id={id} />);   // open a page
//   nav.pop();                                    // go back
//
// A pushed page is an ordinary component that renders <Page title="…">: inside
// the stack, Page shows the back button by itself.
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode, type TouchEvent } from "react";

interface Layer {
  key: number;
  render: () => ReactNode;
}

export interface Nav {
  /** Open a page over the current one. */
  push: (render: () => ReactNode) => void;
  /** Close the top page. */
  pop: () => void;
  /** Close every pushed page (back to the tabs). */
  reset: () => void;
  depth: number;
}

const NavCtx = createContext<Nav | null>(null);
/** True inside a pushed page (Page shows its back button then). */
const InStackCtx = createContext(false);

export function useNav(): Nav {
  const n = useContext(NavCtx);
  if (!n) throw new Error("nav missing");
  return n;
}
export const useInStack = () => useContext(InStackCtx);

/** `over` is drawn above the pushed pages (sheets, toasts) and can use the nav too. */
export function NavHost({ children, over }: { children: ReactNode; over?: ReactNode }) {
  const [layers, setLayers] = useState<Layer[]>([]);
  const seq = useRef(0);
  const push = useCallback((render: () => ReactNode) => setLayers((l) => [...l, { key: ++seq.current, render }]), []);
  const pop = useCallback(() => setLayers((l) => l.slice(0, -1)), []);
  const reset = useCallback(() => setLayers([]), []);
  const nav = useMemo<Nav>(() => ({ push, pop, reset, depth: layers.length }), [push, pop, reset, layers.length]);

  // A swipe that starts at the left edge goes back.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    swipe.current = t.clientX < 28 ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    if (t.clientX - s.x > 70 && Math.abs(t.clientY - s.y) < 60) pop();
  };

  return (
    <NavCtx.Provider value={nav}>
      <div className={`k-root${layers.length ? " covered" : ""}`}>{children}</div>
      {layers.map((l, i) => (
        <div key={l.key} className={`k-layer${i < layers.length - 1 ? " under" : ""}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          <InStackCtx.Provider value={true}>{l.render()}</InStackCtx.Provider>
        </div>
      ))}
      {over}
    </NavCtx.Provider>
  );
}
