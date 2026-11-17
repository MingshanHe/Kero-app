// Messages between pets: a comment in the receiver's home issue. People browsing GitHub see one
// line saying it's a sealed Kero message; the content is sealed with the receiver's public key, so
// only they can read it. Who wrote the comment is GitHub's to say; the sealed content names its
// sender too, and the two must agree (with the key on the sender's own card).
import { giftOk, type Gift } from "../pet/engine";
import { BIO_MAX } from "./card";

export type Payload =
  | { t: "req"; text?: string }
  | { t: "accept" }
  | { t: "bye" }
  | { t: "note"; text: string }
  | { t: "gift"; gift: Gift; treat?: boolean }
  | { t: "visit"; until: string }
  | { t: "focus"; minutes: number };

export type Envelope = Payload & { v: 1; from: string; to: string; at: string };

export const NOTE_MAX = 140;

const RE = /<!-- kero-msg (kero1:[A-Za-z0-9+/=]{20,}:[A-Za-z0-9+/=]{20,}) -->/;

export function commentBody(sealed: string): string {
  return `🐾 Kero 留言（已加密）· A sealed Kero message\n\n<!-- kero-msg ${sealed} -->\n`;
}

export function sealedOf(body: string): string | null {
  return RE.exec(body)?.[1] ?? null;
}

/** The key that sealed a message (before opening it). */
export const senderKeyOf = (sealed: string) => sealed.split(":")[1] ?? "";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** A message's content, checked (it may come from anyone). */
export function parseEnvelope(json: string): Envelope | null {
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(json);
  } catch {
    return null;
  }
  if (!r || typeof r !== "object" || r.v !== 1 || typeof r.from !== "string" || typeof r.to !== "string" || typeof r.at !== "string") return null;
  const base = { v: 1 as const, from: r.from, to: r.to, at: r.at };
  switch (r.t) {
    case "req":
      return { ...base, t: "req", ...(text(r.text, BIO_MAX) ? { text: text(r.text, BIO_MAX) } : {}) };
    case "accept":
      return { ...base, t: "accept" };
    case "bye":
      return { ...base, t: "bye" };
    case "note": {
      const n = text(r.text, NOTE_MAX);
      return n ? { ...base, t: "note", text: n } : null;
    }
    case "gift": {
      const g = r.gift as Gift | undefined;
      if (!g || typeof g !== "object") return null;
      const gift: Gift = { ...(typeof g.item === "string" ? { item: g.item, n: Number(g.n ?? 1) } : {}), ...(typeof g.coins === "number" ? { coins: g.coins } : {}) };
      return giftOk(gift) ? { ...base, t: "gift", gift, ...(r.treat === true ? { treat: true } : {}) } : null;
    }
    case "focus":
      return typeof r.minutes === "number" && Number.isInteger(r.minutes) && r.minutes >= 5 && r.minutes <= 120 ? { ...base, t: "focus", minutes: r.minutes } : null;
    case "visit":
      return typeof r.until === "string" && !Number.isNaN(Date.parse(r.until)) ? { ...base, t: "visit", until: r.until } : null;
    default:
      return null;
  }
}
