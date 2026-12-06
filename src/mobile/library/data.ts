// The library on the phone: papers and collections, and the small helpers its pages share.
import { api } from "../../lib/api";
import { parseCollections } from "../../lib/collections";
import type { Annotations, Collection, Highlight, PaperMeta, PaperStatus } from "../../lib/types";
import type { TKey } from "../../i18n";

/** useLoad key of the papers and collections; the notes and highlights of a paper start with it too. */
export const LIB_KEY = "library";
export const notesKey = (id: string) => `${LIB_KEY}.notes.${id}`;
export const highlightsKey = (id: string) => `${LIB_KEY}.hl.${id}`;

export interface Library {
  papers: PaperMeta[];
  collections: Collection[];
}

export async function loadLibrary(): Promise<Library> {
  const [papers, cols] = await Promise.all([api.libraryList(), api.collectionsRead().catch(() => "[]")]);
  return { papers, collections: parseCollections(cols || "[]") };
}

export const STATUSES: PaperStatus[] = ["unread", "reading", "read"];
export const STATUS_LABEL: Record<PaperStatus, TKey> = { unread: "lib.status.unread", reading: "lib.status.reading", read: "lib.status.read" };
export const STATUS_TONE: Record<PaperStatus, "tint" | "warn" | "mute"> = { unread: "tint", reading: "warn", read: "mute" };

/** A paper without a status is unread (as on the computer). */
export const statusOf = (p: PaperMeta): PaperStatus => (p.status === "reading" || p.status === "read" ? p.status : "unread");

export const titleOf = (p: PaperMeta) => p.title || p.originalName || p.id;

/** annotations.json → highlights in reading order. */
export async function loadHighlights(id: string): Promise<Highlight[]> {
  try {
    const parsed = JSON.parse(await api.paperAnnotationsRead(id)) as Partial<Annotations>;
    const list = Array.isArray(parsed.highlights) ? parsed.highlights.filter((h) => h && typeof h.page === "number") : [];
    return [...list].sort((a, b) => a.page - b.page || (a.rects?.[0]?.y ?? 0) - (b.rects?.[0]?.y ?? 0));
  } catch {
    return [];
  }
}

/** notes.md ("" when there is none). A failed read is an error, not an empty note: the editor must not open on it. */
export async function loadNotes(id: string): Promise<string> {
  return (await api.paperNotesRead(id)) ?? "";
}

/** The page a paper was last read at on this phone. */
const pageKey = (id: string) => `kero.m.library.page.${id}`;
export function lastPage(id: string): number {
  try {
    const n = Number(localStorage.getItem(pageKey(id)));
    return Number.isInteger(n) && n > 0 ? n : 1;
  } catch {
    return 1;
  }
}
export function rememberPage(id: string, page: number) {
  try {
    localStorage.setItem(pageKey(id), String(page));
  } catch {
    /* private mode: nothing to remember */
  }
}
