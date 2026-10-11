// Focus sounds generated with Web Audio (no downloads, works offline), plus local music files.
import { api } from "./api";

export type SoundId = "white" | "pink" | "brown" | "rain" | "waves" | "cafe";
export const SOUNDS: SoundId[] = ["white", "pink", "brown", "rain", "waves", "cafe"];

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let nodes: AudioNode[] = [];
let timers: number[] = [];
let current: SoundId | null = null;
let music: HTMLAudioElement | null = null;
let playlist: string[] = [];
let trackIndex = 0;
let volume = 0.5;
const cache = new Map<string, AudioBuffer>();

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

function noiseBuffer(kind: "white" | "pink" | "brown"): AudioBuffer {
  const hit = cache.get(kind);
  if (hit) return hit;
  const c = audio();
  const len = c.sampleRate * 6;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === "white") d[i] = w * 0.35;
      else if (kind === "pink") {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
        b6 = w * 0.115926;
      } else {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.2;
      }
    }
    // Cross-fade the loop point so it doesn't click.
    const fade = Math.floor(c.sampleRate * 0.05);
    for (let i = 0; i < fade; i++) {
      const a = i / fade;
      d[i] = d[i] * a + d[len - fade + i] * (1 - a);
    }
  }
  cache.set(kind, buf);
  return buf;
}

function loop(kind: "white" | "pink" | "brown"): AudioBufferSourceNode {
  const c = audio();
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(kind);
  src.loop = true;
  src.start(0, Math.random() * 5);
  nodes.push(src);
  return src;
}

function stopNodes() {
  for (const t of timers) window.clearInterval(t);
  timers = [];
  for (const n of nodes) {
    try {
      if (n instanceof AudioScheduledSourceNode) n.stop();
      n.disconnect();
    } catch {
      /* already stopped */
    }
  }
  nodes = [];
}

export function playSound(id: SoundId) {
  stopMusic();
  if (current === id && nodes.length) return;
  stopNodes();
  current = id;
  const c = audio();
  const out = master!;
  if (id === "white" || id === "pink" || id === "brown") {
    loop(id).connect(out);
    return;
  }
  if (id === "rain") {
    // Steady hiss (filtered pink) + soft rumble + randomly flickering drops.
    const hiss = loop("pink");
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 900;
    const g = c.createGain();
    g.gain.value = 0.55;
    hiss.connect(hp).connect(g).connect(out);
    const rumble = loop("brown");
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 400;
    const g2 = c.createGain();
    g2.gain.value = 0.35;
    rumble.connect(lp).connect(g2).connect(out);
    const drops = loop("white");
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 3000;
    bp.Q.value = 0.8;
    const dg = c.createGain();
    dg.gain.value = 0;
    drops.connect(bp).connect(dg).connect(out);
    nodes.push(hp, g, lp, g2, bp, dg);
    timers.push(
      window.setInterval(() => {
        const now = c.currentTime;
        dg.gain.cancelScheduledValues(now);
        dg.gain.setValueAtTime(0.05 + Math.random() * 0.25, now);
        dg.gain.exponentialRampToValueAtTime(0.01, now + 0.05 + Math.random() * 0.1);
      }, 70),
    );
    return;
  }
  if (id === "waves") {
    const src = loop("brown");
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 700;
    const g = c.createGain();
    g.gain.value = 0.4;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.085;
    const depth = c.createGain();
    depth.gain.value = 0.35;
    lfo.connect(depth).connect(g.gain);
    const lfo2 = c.createOscillator();
    lfo2.frequency.value = 0.085;
    const fdepth = c.createGain();
    fdepth.gain.value = 450;
    lfo2.connect(fdepth).connect(lp.frequency);
    lfo.start();
    lfo2.start();
    src.connect(lp).connect(g).connect(out);
    nodes.push(lp, g, lfo, depth, lfo2, fdepth);
    return;
  }
  // Café: murmur band of pink noise with slow swells + occasional cup clinks.
  const src = loop("pink");
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 600;
  bp.Q.value = 0.6;
  const g = c.createGain();
  g.gain.value = 0.9;
  src.connect(bp).connect(g).connect(out);
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.21;
  const depth = c.createGain();
  depth.gain.value = 0.25;
  lfo.connect(depth).connect(g.gain);
  lfo.start();
  nodes.push(bp, g, lfo, depth);
  timers.push(
    window.setInterval(() => {
      if (Math.random() > 0.18) return;
      const now = c.currentTime;
      const o = c.createOscillator();
      o.type = "sine";
      o.frequency.value = 2200 + Math.random() * 2400;
      const og = c.createGain();
      og.gain.setValueAtTime(0.0001, now);
      og.gain.exponentialRampToValueAtTime(0.05 + Math.random() * 0.05, now + 0.005);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
      o.connect(og).connect(out);
      o.start(now);
      o.stop(now + 0.4);
    }, 900),
  );
}

export function stopSound() {
  stopNodes();
  current = null;
  stopMusic();
}

export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
  if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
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
  stopNodes();
  current = null;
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
  return !!music || nodes.length > 0;
}

/** Short chime when a session ends. */
export function chime() {
  try {
    const c = audio();
    const now = c.currentTime;
    [880, 1318.5].forEach((f, i) => {
      const o = c.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, now + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 1.2);
      o.connect(g).connect(c.destination);
      o.start(now + i * 0.18);
      o.stop(now + i * 0.18 + 1.3);
    });
  } catch {
    /* no audio */
  }
}
