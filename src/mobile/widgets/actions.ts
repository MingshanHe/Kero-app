// What was tapped on the home-screen widgets while Kero was closed. A widget cannot run the
// app's rules, so it only writes a tap down; here each one is done for real: the pet's
// through its engine (the same calls as the pet's page), a ticked item through the code
// behind the check marks on Today. A tap that is not allowed any more (nothing left in the
// bag, the pet went to work, the item is gone) is dropped. What the widget drew in the
// meantime is never read back.
import { api, type WidgetAction } from "../../lib/api";
import { advance } from "../../lib/pet/engine";
import { loadProfile, loadState, saveState } from "../../lib/pet/store";
import { setDueDone, type MobileData } from "../data";
import { petOff } from "../pet/shared";
import { careAction, isCareKind } from "./pet";

/** localStorage: the taps already done (their ids), in case the same list is handed over twice. */
const SEEN_KEY = "kero.m.wg.seen";
const SEEN_MAX = 120;

function seenIds(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function remember(ids: string[]) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seenIds(), ...ids].slice(-SEEN_MAX)));
  } catch {
    /* private mode */
  }
}

export interface Applied {
  /** Keys of the due items ticked off. */
  done: string[];
  /** The pet's file was changed. */
  pet: boolean;
}

/** Take the waiting taps (this empties the widgets' list) and do them. */
export async function applyWidgetActions(data: MobileData): Promise<Applied> {
  const out: Applied = { done: [], pet: false };
  const seen = new Set(seenIds());
  const taps = (await api.mobileWidgetActions()).filter((a: WidgetAction) => !a.id || !seen.has(a.id));
  if (!taps.length) return out;
  remember(taps.map((a) => a.id).filter(Boolean));
  const now = new Date();

  // The pet: brought up to now, then each tap in the order (and at the time) it was made.
  const care = taps.filter((a) => isCareKind(a.kind));
  if (care.length && !petOff()) {
    try {
      const [p, saved] = await Promise.all([loadProfile(), loadState()]);
      if (p && saved) {
        const start = advance(saved, now, p).state;
        let cur = start;
        for (const a of care) {
          if (!isCareKind(a.kind)) continue;
          const at = Number.isFinite(a.at) && a.at > 0 ? new Date(Math.min(a.at, now.getTime())) : now;
          const r = careAction(cur, a.kind, at);
          if (r.ok) cur = r.state;
        }
        if (cur !== start) {
          await saveState(cur);
          out.pet = true;
        }
      }
    } catch {
      /* the pet stays as it was */
    }
  }

  // Due items: ticked the way the check mark on Today does it. Submissions have no done state.
  for (const a of taps) {
    if (a.kind !== "done" || !a.key || out.done.includes(a.key)) continue;
    const item = data.due.find((d) => d.key === a.key);
    if (!item || item.kind === "submission") continue;
    try {
      await setDueDone(item, true);
      out.done.push(item.key);
    } catch {
      /* it stays open, and shows again */
    }
  }
  return out;
}
