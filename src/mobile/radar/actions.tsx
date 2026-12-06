// What the radar's pages do with a paper (mark it, keep it for later, add it to the library),
// and asking a computer for an update.
import { useState } from "react";
import { errorText } from "../../lib/api";
import { addToLibrary } from "../../lib/research";
import type { Direction, Mark, Marks, RadarPaper } from "../../lib/radar/model";
import { useI18n } from "../../i18n";
import { useM } from "../context";
import { useNav } from "../nav";
import { invalidate } from "../store";
import { toast } from "../ui";
import { LIB_KEY } from "../library/data";
import { PaperPage as LibraryPaperPage } from "../library/PaperPage";
import { bestDir, markAllRead, markPaper, RADAR_KEY, requestUpdate, useMarks, type UpdateState } from "./data";

export interface PaperActions {
  marks: Marks;
  /** The marks are loaded (before that, "no mark" means nothing). */
  ready: boolean;
  /** Key of the paper being added to the library. */
  adding: string | null;
  add: (p: RadarPaper) => void;
  openInLibrary: (id: string) => void;
  /** Looked at: "read", unless it has a mark already. */
  seen: (p: RadarPaper) => void;
  toggleRead: (p: RadarPaper) => void;
  toggleLater: (p: RadarPaper) => void;
  toggleUp: (p: RadarPaper) => void;
  toggleDown: (p: RadarPaper) => void;
  allRead: (list: RadarPaper[]) => void;
}

export function usePaperActions(dirs: Direction[]): PaperActions {
  const { t } = useI18n();
  const nav = useNav();
  const { marks, ready, mark } = useMarks();
  const [adding, setAdding] = useState<string | null>(null);

  /** The direction a mark is filed under (what the computer learns from). */
  const inDir = (p: RadarPaper): Partial<Mark> => {
    const d = bestDir(p, dirs);
    return d ? { dir: d.id } : {};
  };

  const add = async (p: RadarPaper) => {
    if (adding) return;
    setAdding(p.key);
    try {
      const d = bestDir(p, dirs);
      // Details only: the PDF stays for the computer (the phone's sync leaves PDFs out).
      const meta = await addToLibrary(p, d ? [d.name] : []);
      invalidate(LIB_KEY);
      await markPaper(p, { state: "added", paperId: meta.id, ...inDir(p) });
      toast(t("k.radar.added"));
    } catch (e) {
      toast(errorText(e));
    } finally {
      setAdding(null);
    }
  };

  return {
    marks,
    ready,
    adding,
    add: (p) => void add(p),
    openInLibrary: (id) => nav.push(() => <LibraryPaperPage id={id} />),
    seen: (p) => {
      if (ready && !marks[p.key]) void mark(p, { state: "read", ...inDir(p) });
    },
    toggleRead: (p) => void mark(p, marks[p.key]?.state === "read" ? { state: undefined } : { state: "read", ...inDir(p) }),
    toggleLater: (p) => void mark(p, marks[p.key]?.state === "later" ? { state: undefined } : { state: "later", ...inDir(p) }),
    toggleUp: (p) => void mark(p, marks[p.key]?.vote === "up" ? { vote: undefined } : { vote: "up", ...inDir(p) }),
    toggleDown: (p) => void mark(p, marks[p.key]?.vote === "down" ? { vote: undefined, why: undefined } : { vote: "down", ...inDir(p) }),
    allRead: (list) => void markAllRead(list).catch((e) => toast(errorText(e))),
  };
}

/** Ask a computer to update the radar. `state` is what the files say; asking makes it "asked" at once. */
export function useAsk(state: UpdateState): { state: UpdateState; asking: boolean; ask: () => void } {
  const { t } = useI18n();
  const m = useM();
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(false);

  const ask = async () => {
    if (asking) return;
    setAsking(true);
    try {
      await requestUpdate();
      setAsked(true);
      invalidate(RADAR_KEY);
      // The request travels with the sync: send it now rather than at the next one.
      const syncing = !!m.sync && m.sync.state !== "off";
      toast(t(syncing ? "k.radar.asked" : "k.radar.askedNoSync"));
      if (syncing) void m.runSync();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setAsking(false);
    }
  };

  return { state: state === "running" ? state : asked ? "asked" : state, asking, ask: () => void ask() };
}
