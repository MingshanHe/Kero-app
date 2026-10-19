// Your own focus sounds: files copied into focus/sounds/ and audio / stream / playlist links,
// listed in focus/sounds.json (synced).
import { api } from "./api";
import { setSoundsDir, type CustomSound } from "./sounds";

const FILE = "focus/sounds.json";
let list: CustomSound[] = [];
const subs = new Set<(l: CustomSound[]) => void>();

export const customSounds = () => list;
export function onCustomSounds(cb: (l: CustomSound[]) => void): () => void {
  subs.add(cb);
  return () => void subs.delete(cb);
}

export async function loadCustomSounds(): Promise<CustomSound[]> {
  try {
    const raw = await api.dataRead(FILE);
    const v = raw.trim() ? (JSON.parse(raw) as { sounds?: CustomSound[] }) : {};
    list = Array.isArray(v.sounds) ? v.sounds.filter((s) => s && s.id && s.src) : [];
  } catch {
    list = [];
  }
  for (const f of subs) f(list);
  return list;
}

export async function saveCustomSounds(next: CustomSound[]) {
  list = next;
  for (const f of subs) f(list);
  await api.dataWrite(FILE, JSON.stringify({ version: 1, sounds: next }, null, 1));
}

const newId = () => Math.random().toString(36).slice(2, 9);

export async function addSoundFile(path: string): Promise<CustomSound> {
  const file = await api.focusSoundImport(path);
  const name = (path.split(/[\\/]/).pop() ?? file).replace(/\.[^.]+$/, "");
  const s: CustomSound = { id: newId(), name, kind: "file", src: file };
  await saveCustomSounds([...list, s]);
  return s;
}

/** A link: an audio file / stream plays in Kero; anything else (a playlist page) opens in the browser. */
export async function addSoundLink(url: string, name: string): Promise<CustomSound> {
  const direct = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)(\?|#|$)/i.test(url) || /(stream|icecast|shoutcast|radio)/i.test(url);
  let label = name.trim();
  if (!label) {
    try {
      label = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      label = url;
    }
  }
  const s: CustomSound = { id: newId(), name: label, kind: direct ? "url" : "playlist", src: url };
  await saveCustomSounds([...list, s]);
  return s;
}

export async function removeCustomSound(id: string) {
  await saveCustomSounds(list.filter((s) => s.id !== id));
}

/** Where the files are, and the list (call once the data folder is known). */
export async function initCustomSounds() {
  try {
    setSoundsDir(await api.focusSoundsDir());
  } catch {
    /* no data folder yet */
  }
  await loadCustomSounds();
}
