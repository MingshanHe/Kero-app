// The phone's own layout: which modules the hub shows and in what order.
// Kept in the synced ui/mobile.json, so a new phone looks like the old one.
import { useCallback } from "react";
import { api } from "../lib/api";
import { shownIn, useStoredLayout } from "../lib/modules";
import { MODULES, type HubModule } from "./modules";
import { useLoad } from "./store";

export interface PhoneLayout {
  /** Module ids in the hub's order; ones not listed come after, in the default order. */
  order: string[];
  /** Modules taken off the hub and off Today. */
  hidden: string[];
}

const FILE = "ui/mobile.json";
const EMPTY: PhoneLayout = { order: [], hidden: [] };
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

async function read(): Promise<PhoneLayout> {
  try {
    const raw = await api.dataRead(FILE);
    if (!raw.trim()) return EMPTY;
    const j = JSON.parse(raw) as Partial<PhoneLayout>;
    return { order: strings(j.order), hidden: strings(j.hidden) };
  } catch {
    return EMPTY;
  }
}

export function usePhoneLayout() {
  const { data, set } = useLoad("ui.mobile", read);
  const layout = data ?? EMPTY;
  const save = useCallback(
    (next: PhoneLayout) => {
      set(next);
      void api.dataWrite(FILE, JSON.stringify(next, null, 2)).catch(() => {});
    },
    [set],
  );
  return { layout, save };
}

/** The modules in the phone's order; `all` keeps the hidden ones (for the edit list). */
export function useModules(all = false): HubModule[] {
  const desktop = useStoredLayout();
  const { layout } = usePhoneLayout();
  const rank = (id: string) => {
    const i = layout.order.indexOf(id);
    return i < 0 ? 1000 + MODULES.findIndex((m) => m.id === id) : i;
  };
  return MODULES.filter((m) => !m.desktop || shownIn(desktop, m.desktop))
    .filter((m) => all || !layout.hidden.includes(m.id))
    .sort((a, b) => rank(a.id) - rank(b.id));
}
