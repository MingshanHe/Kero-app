// Focus sounds. The built-in ones are recordings-like soundscapes rendered offline (rain, storm,
// waves, stream, fire, wind, summer night, brown / pink / white noise) and shipped with the app as
// seamless loops; several can play at once, each at its own level. Plus your own sound files (in
// the data folder's focus/sounds/), audio / radio stream URLs, a local music folder, and the chime
// at the end of a session.
import { api } from "./api";

export const BUILTIN = ["rain", "storm", "waves", "stream", "fire", "wind", "night", "brown", "pink", "white"] as const;
export type BuiltinId = (typeof BUILTIN)[number];
/** Legacy single-sound ids (before 0.16). */
export type SoundId = BuiltinId | "cafe";
export const SOUND_ICON: Record<BuiltinId, string> = {
  rain: "🌧️",
  storm: "⛈️",
  waves: "🌊",
  stream: "🏞️",
  fire: "🔥",
  wind: "🍃",
  night: "🦗",
  brown: "🟤",
  pink: "🌸",
  white: "〰️",
};

export interface CustomSound {
  id: string;
  name: string;
  /** file: in focus/sounds/; url: an audio file or stream; playlist: a page opened in the browser. */
  kind: "file" | "url" | "playlist";
  /** File name (file) or address (url / playlist). */
  src: string;
}

/** Loop region of the built-in files: they carry `pad` seconds of overlap at each end. */
const MANIFEST = { pad: 0.25, loop: 60 };
const isBuiltin = (k: string): k is BuiltinId => (BUILTIN as readonly string[]).includes(k);

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let volume = 0.5;
const buffers = new Map<string, Promise<AudioBuffer>>();
type Voice = { gain: GainNode; src?: AudioBufferSourceNode; el?: HTMLAudioElement; level: number };
const voices = new Map<string, Voice>();
let music: HTMLAudioElement | null = null;
let playlist: string[] = [];
let trackIndex = 0;
let soundsDir = "";

function audio(): AudioContext {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Absolute folder of the custom sound files (set once the data folder is known). */
export function setSoundsDir(dir: string) {
  soundsDir = dir;
}

/** Built-in sounds live on Kero's website (the installer has to stay small): the app downloads
 *  each once into its cache; the browser preview plays them from the site. */
const SITE_SOUNDS = "https://kero-agent.github.io/Kero-app/sounds/";
async function builtinUrl(key: BuiltinId): Promise<string> {
  const local = await api.focusSoundCached(key).catch(() => "");
  return local ? api.fileUrl(local) : `${SITE_SOUNDS}${key}.m4a`;
}

async function fileUrlFor(key: string, custom: CustomSound[]): Promise<string | null> {
  if (isBuiltin(key)) return builtinUrl(key);
  const c = custom.find((x) => `c:${x.id}` === key);
  if (!c) return null;
  if (c.kind === "file") {
    if (!soundsDir) return null;
    const sep = soundsDir.includes("\\") ? "\\" : "/";
    return api.fileUrl(`${soundsDir}${sep}${c.src}`);
  }
  return c.kind === "url" ? c.src : null;
}

function load(url: string): Promise<AudioBuffer> {
  let p = buffers.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((b) => audio().decodeAudioData(b));
    p.catch(() => buffers.delete(url));
    buffers.set(url, p);
  }
  return p;
}

const FADE = 0.8;

async function startVoice(key: string, level: number, custom: CustomSound[]) {
  const c = audio();
  const gain = c.createGain();
  gain.gain.value = 0;
  gain.connect(master!);
  const voice: Voice = { gain, level };
  voices.set(key, voice);
  const url = await fileUrlFor(key, custom);
  if (!url || voices.get(key) !== voice) {
    if (voices.get(key) === voice) voices.delete(key);
    gain.disconnect();
    return;
  }
  const cs = custom.find((x) => `c:${x.id}` === key);
  if (cs?.kind === "url") {
    // A stream from another site: played by the element itself (its audio can't go through Web Audio).
    const el = new Audio(url);
    el.loop = true;
    el.volume = level * volume;
    voice.el = el;
    void el.play().catch(() => {});
    return;
  }
  try {
    const buf = await load(url);
    if (voices.get(key) !== voice) return; // stopped meanwhile
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    if (isBuiltin(key) && buf.duration > MANIFEST.loop) {
      src.loopStart = MANIFEST.pad;
      src.loopEnd = MANIFEST.pad + MANIFEST.loop;
      src.start(0, MANIFEST.pad + Math.random() * (MANIFEST.loop - 1));
    } else src.start(0, Math.random() * Math.max(0, buf.duration - 1));
    src.connect(gain);
    voice.src = src;
    gain.gain.setTargetAtTime(level, c.currentTime, FADE / 3);
  } catch {
    voices.delete(key);
    gain.disconnect();
  }
}

function stopVoice(key: string) {
  const v = voices.get(key);
  if (!v) return;
  voices.delete(key);
  if (v.el) {
    v.el.pause();
    v.el.src = "";
  }
  const c = ctx;
  if (c && v.src) {
    v.gain.gain.setTargetAtTime(0, c.currentTime, FADE / 4);
    const src = v.src;
    window.setTimeout(() => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      v.gain.disconnect();
    }, FADE * 1500);
  } else v.gain.disconnect();
}

/** Play this mix (sound key → level 0–1), fading sounds in and out as it changes. */
export function playMix(mix: Record<string, number>, custom: CustomSound[]) {
  stopMusic();
  for (const key of [...voices.keys()]) if (!(mix[key] > 0)) stopVoice(key);
  for (const [key, level] of Object.entries(mix)) {
    if (!(level > 0)) continue;
    const v = voices.get(key);
    if (!v) void startVoice(key, level, custom);
    else if (v.level !== level) {
      v.level = level;
      if (v.el) v.el.volume = level * volume;
      else if (ctx) v.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.08);
    }
  }
}

let previewTimer: number | undefined;
/** A few seconds of a sound (picking sounds while no session is running). */
export function previewSound(key: string, level: number, custom: CustomSound[]) {
  window.clearTimeout(previewTimer);
  for (const k of [...voices.keys()]) if (k !== key) stopVoice(k);
  if (!voices.has(key)) void startVoice(key, level, custom);
  previewTimer = window.setTimeout(() => stopVoice(key), 5000);
}

export function stopSound() {
  window.clearTimeout(previewTimer);
  for (const key of [...voices.keys()]) stopVoice(key);
  stopMusic();
}

export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
  if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
  for (const voice of voices.values()) if (voice.el) voice.el.volume = voice.level * volume;
  if (music) music.volume = volume;
}

// ---------------------------------------------------------------- local music

function stopMusic() {
  if (music) {
    music.pause();
    music.src = "";
    music = null;
  }
}

export async function listMusic(dir: string): Promise<{ name: string; path: string }[]> {
  return dir ? api.audioList(dir) : [];
}

export function playMusic(paths: string[], start = 0, shuffle = false) {
  for (const key of [...voices.keys()]) stopVoice(key);
  stopMusic();
  if (!paths.length) return;
  playlist = shuffle ? [...paths].sort(() => Math.random() - 0.5) : paths;
  trackIndex = Math.max(0, Math.min(start, playlist.length - 1));
  music = new Audio();
  music.volume = volume;
  const next = () => {
    if (!music) return;
    trackIndex = (trackIndex + 1) % playlist.length;
    music.src = api.fileUrl(playlist[trackIndex]);
    void music.play().catch(() => {});
  };
  music.addEventListener("ended", next);
  music.addEventListener("error", () => setTimeout(next, 500));
  music.src = api.fileUrl(playlist[trackIndex]);
  void music.play().catch(() => {});
}

export function skipTrack() {
  if (!music || !playlist.length) return;
  trackIndex = (trackIndex + 1) % playlist.length;
  music.src = api.fileUrl(playlist[trackIndex]);
  void music.play().catch(() => {});
}

export function nowPlaying(): string {
  if (music && playlist.length) return playlist[trackIndex].split(/[\\/]/).pop() ?? "";
  return "";
}

export function isPlaying(): boolean {
  return !!music || voices.size > 0;
}

// ---------------------------------------------------------------- end of a session

export type ChimeId = "bell" | "wood" | "birds" | "none";
export const CHIMES: ChimeId[] = ["bell", "wood", "birds", "none"];

/** The sound at the end of a session, at the focus volume (a little above it, so it's heard). */
export function chime(kind: ChimeId = "bell") {
  if (kind === "none") return;
  try {
    const c = audio();
    const out = c.createGain();
    out.gain.value = Math.min(1, 0.35 + volume * 0.9);
    out.connect(c.destination);
    const now = c.currentTime + 0.02;
    const tone = (f: number, at: number, dur: number, peak: number, type: OscillatorType = "sine", attack = 0.005) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(peak, at + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + dur + 0.05);
      return o;
    };
    if (kind === "bell") {
      // A soft bell: a few inharmonic partials decaying at different rates, struck twice.
      for (const [i, t0] of [0, 0.9].entries()) {
        const base = i === 0 ? 659.3 : 523.3;
        [1, 2.01, 2.76, 4.07, 5.43].forEach((r, k) => tone(base * r, now + t0, 2.6 / (1 + k * 0.6), 0.22 / (1 + k * 1.4), "sine", 0.004));
      }
    } else if (kind === "wood") {
      // Two knocks on a wooden block.
      [0, 0.32].forEach((t0, i) => {
        const f = i === 0 ? 880 : 740;
        tone(f, now + t0, 0.18, 0.45, "sine", 0.002);
        tone(f * 2.3, now + t0, 0.06, 0.12, "sine", 0.001);
        tone(f * 0.5, now + t0, 0.12, 0.2, "triangle", 0.002);
      });
    } else {
      // A little bird phrase: quick upward chirps.
      [0, 0.16, 0.32, 0.62, 0.74].forEach((t0, i) => {
        const o = c.createOscillator();
        o.type = "sine";
        const f0 = 2600 + (i % 2) * 500;
        o.frequency.setValueAtTime(f0, now + t0);
        o.frequency.exponentialRampToValueAtTime(f0 * 1.6, now + t0 + 0.07);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, now + t0);
        g.gain.exponentialRampToValueAtTime(0.18, now + t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + t0 + 0.09);
        o.connect(g).connect(out);
        o.start(now + t0);
        o.stop(now + t0 + 0.12);
      });
    }
    window.setTimeout(() => out.disconnect(), 4000);
  } catch {
    /* no audio */
  }
}
