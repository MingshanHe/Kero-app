// Notes in their own windows, and what the windows tell each other: which notes are open elsewhere
// (the main window shows those read-only), what the main window is showing (a note window can
// insert a link to it), links to open in the main window, "take this note back".
// In the desktop app messages go through Tauri events; in a browser (the UI preview) through a
// BroadcastChannel between tabs.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { isTauri } from "./api";

export type NoteMsg =
  | { type: "note-open"; page: string; project: string }
  | { type: "note-close"; page: string }
  | { type: "note-ping" }
  | { type: "note-recall"; page: string }
  | { type: "main-location"; href: string; title: string }
  | { type: "main-location-ask" }
  | { type: "open-link"; href: string };

const EVENT = "kero-note-msg";
let channel: BroadcastChannel | null = null;
const ch = () => (channel ??= typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(EVENT) : null);

export function sendNoteMsg(msg: NoteMsg) {
  if (isTauri) void emit(EVENT, msg).catch(() => {});
  else ch()?.postMessage(msg);
}

export function onNoteMsg(cb: (msg: NoteMsg) => void): () => void {
  if (isTauri) {
    let un: (() => void) | undefined;
    let alive = true;
    void listen<NoteMsg>(EVENT, (e) => cb(e.payload)).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }
  const c = ch();
  if (!c) return () => {};
  const on = (e: MessageEvent<NoteMsg>) => cb(e.data);
  c.addEventListener("message", on);
  return () => c.removeEventListener("message", on);
}

/** This window, when it is a note window: which note it shows. */
export function noteWindowTarget(): { project: string; page: string } | null {
  const w = window as unknown as { __KERO_NOTE__?: { project: string; page: string } };
  if (w.__KERO_NOTE__) return w.__KERO_NOTE__;
  const q = new URLSearchParams(location.search);
  return q.get("p") && q.get("id") ? { project: q.get("p")!, page: q.get("id")! } : null;
}

type Geo = { x?: number; y?: number; width?: number; height?: number };
const geoKey = (kind: string) => `kero.noteWin.${kind}`;

export function saveNoteGeometry(kind: string, g: Geo) {
  try {
    localStorage.setItem(geoKey(kind), JSON.stringify(g));
  } catch {
    /* storage unavailable */
  }
}

/** Open a note in its own window (or bring that window forward). A second click while the window is
 *  still being made does nothing. */
const opening = new Set<string>();
export async function openNoteWindow(project: string, page: string, title: string, kind: string) {
  if (opening.has(page)) return;
  opening.add(page);
  try {
    await openWindow(project, page, title, kind);
  } finally {
    window.setTimeout(() => opening.delete(page), 800);
  }
}

async function openWindow(project: string, page: string, title: string, kind: string) {
  let g: Geo = {};
  try {
    g = JSON.parse(localStorage.getItem(geoKey(kind)) || "{}") as Geo;
  } catch {
    /* none saved */
  }
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  if (isTauri) {
    await invoke("open_note_window", { project, page, title, x: num(g.x), y: num(g.y), width: num(g.width), height: num(g.height) });
  } else {
    window.open(`note.html?p=${encodeURIComponent(project)}&id=${encodeURIComponent(page)}`, `note-${page}`, `width=${g.width ?? 520},height=${g.height ?? 720}`);
  }
}

export async function pinNoteWindow(on: boolean) {
  if (isTauri) await invoke("note_window_pin", { on });
}

/** The main window reports what it is showing (for "insert what the main window shows"). */
let lastLocation: { href: string; title: string } | null = null;
export function setMainLocation(href: string, title: string) {
  lastLocation = { href, title };
  sendNoteMsg({ type: "main-location", href, title });
}
export function mainLocation() {
  return lastLocation;
}

// ---------------------------------------------------------------- main window: notes open elsewhere

const elsewhere = new Map<string, string>();
const subs = new Set<(s: Set<string>) => void>();
let started = false;
const snapshot = () => new Set(elsewhere.keys());

function startTracking() {
  if (started) return;
  started = true;
  onNoteMsg((m) => {
    if (m.type === "note-open") elsewhere.set(m.page, m.project);
    else if (m.type === "note-close") elsewhere.delete(m.page);
    else if (m.type === "main-location-ask" && lastLocation) sendNoteMsg({ type: "main-location", ...lastLocation });
    else return;
    const s = snapshot();
    for (const f of subs) f(s);
  });
  // Windows already open (the main window was reloaded): they answer with note-open.
  sendNoteMsg({ type: "note-ping" });
}

/** Pages that are open in their own window right now (main window). */
export function useOpenElsewhere(): Set<string> {
  const [s, setS] = useState<Set<string>>(snapshot);
  useEffect(() => {
    startTracking();
    subs.add(setS);
    setS(snapshot());
    return () => {
      subs.delete(setS);
    };
  }, []);
  return s;
}

/** Main window: links clicked in a note window open here; answer "what are you showing". */
export function useNoteWindowHost() {
  useEffect(() => {
    startTracking();
    return onNoteMsg((m) => {
      if (m.type === "open-link") window.dispatchEvent(new CustomEvent("kero-open", { detail: m.href }));
    });
  }, []);
}
