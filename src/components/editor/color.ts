// Text colour and highlight in notes. Markdown has no colour syntax, so they are kept as the two
// small HTML tags other Markdown apps (Obsidian, Typora, VS Code's preview) show too:
//   <span style="color: #D44C47">text</span>   <mark style="background: #FBF3DB">text</mark>
// Only these two tags are read back — other HTML in a note stays plain text, as before. Colours of
// Kero's palette are shown in a variant that reads well in the dark themes; other colours as they are.
import { Mark } from "@tiptap/react";
import type { Mark as PMMark } from "@tiptap/pm/model";

export interface Swatch {
  id: string;
  /** Stored in the file (light theme). */
  hex: string;
}

/** Text colours (the file keeps the hex; the dark themes show --tc-<id>). */
export const TEXT_COLORS: Swatch[] = [
  { id: "gray", hex: "#787774" },
  { id: "brown", hex: "#9F6B53" },
  { id: "orange", hex: "#D9730D" },
  { id: "yellow", hex: "#CB912F" },
  { id: "green", hex: "#448361" },
  { id: "blue", hex: "#337EA9" },
  { id: "purple", hex: "#9065B0" },
  { id: "pink", hex: "#C14C8A" },
  { id: "red", hex: "#D44C47" },
];

/** Highlight (background) colours. */
export const HIGHLIGHTS: Swatch[] = [
  { id: "gray", hex: "#F1F1EF" },
  { id: "brown", hex: "#F4EEEE" },
  { id: "orange", hex: "#FBECDD" },
  { id: "yellow", hex: "#FBF3DB" },
  { id: "green", hex: "#EDF3EC" },
  { id: "blue", hex: "#E7F3F8" },
  { id: "purple", hex: "#F6F3F9" },
  { id: "pink", hex: "#FAF1F5" },
  { id: "red", hex: "#FDEBEC" },
];

export const DEFAULT_HIGHLIGHT = "#FBF3DB";

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** "#abc" / "#AABBCC" → "#AABBCC"; anything else → null. */
export function normHex(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  if (!HEX.test(s)) return null;
  const h = s.length === 4 ? `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}` : s;
  return h.toUpperCase();
}

const idOf = (list: Swatch[], hex: string) => list.find((c) => c.hex.toUpperCase() === hex.toUpperCase())?.id;

// ---------------------------------------------------------------- markdown-it

interface MdToken {
  content: string;
}
interface InlineState {
  src: string;
  pos: number;
  posMax: number;
  push(type: string, tag: string, nesting: number): MdToken;
}
interface MarkdownIt {
  inline: { ruler: { before(name: string, rule: string, fn: (s: InlineState, silent: boolean) => boolean): void } };
}

// <span style="color: #hex"> / </span> / <mark> / <mark style="background(-color): #hex"> / </mark>
const OPEN_SPAN = /^<span\s+style\s*=\s*["']\s*color\s*:\s*(#[0-9a-fA-F]{3,6})\s*;?\s*["']\s*>/;
const OPEN_MARK = /^<mark(?:\s+style\s*=\s*["']\s*background(?:-color)?\s*:\s*(#[0-9a-fA-F]{3,6})\s*;?\s*["'])?\s*>/;
const CLOSE = /^<\/(span|mark)\s*>/;

const OPEN_SPAN_G = /<span\s+style\s*=\s*["']\s*color\s*:\s*#[0-9a-fA-F]{3,6}\s*;?\s*["']\s*>/g;
const OPEN_MARK_G = /<mark(?:\s+style\s*=\s*["']\s*background(?:-color)?\s*:\s*#[0-9a-fA-F]{3,6}\s*;?\s*["'])?\s*>/g;

/** How many of our <span> / <mark> tags are open at the end of `before`. */
function openBefore(before: string, tag: "span" | "mark"): number {
  const opens = (before.match(tag === "span" ? OPEN_SPAN_G : OPEN_MARK_G) ?? []).length;
  const closes = (before.match(tag === "span" ? /<\/span\s*>/g : /<\/mark\s*>/g) ?? []).length;
  return opens - closes;
}

/** Turns just these tags into HTML for the editor; everything else stays text. */
function colorTags(state: InlineState, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x3c /* < */) return false;
  const rest = state.src.slice(state.pos, state.posMax);
  let html: string | null = null;
  let len = 0;
  let m: RegExpMatchArray | null;
  if ((m = rest.match(OPEN_SPAN))) {
    const hex = normHex(m[1]);
    if (!hex) return false;
    html = `<span data-tc="${hex}">`;
    len = m[0].length;
  } else if ((m = rest.match(OPEN_MARK))) {
    const hex = normHex(m[1]) ?? DEFAULT_HIGHLIGHT;
    html = `<mark data-hl="${hex}">`;
    len = m[0].length;
  } else if ((m = rest.match(CLOSE))) {
    // Only a closing tag of one of ours that is still open: a literal "</span>" stays text.
    if (openBefore(state.src.slice(0, state.pos), m[1] as "span" | "mark") <= 0) return false;
    html = `</${m[1]}>`;
    len = m[0].length;
  }
  if (!html) return false;
  if (!silent) state.push("html_inline", "", 0).content = html;
  state.pos += len;
  return true;
}

const configured = new WeakSet<object>();
function colorPlugin(md: MarkdownIt) {
  if (configured.has(md)) return;
  configured.add(md);
  md.inline.ruler.before("autolink", "kero_color", colorTags);
}

/** For tests: the tag rule on its own. */
export const __colorTags = colorTags;

// ---------------------------------------------------------------- marks

interface SerializerState {
  write?(s: string): void;
}

export const TextColor = Mark.create({
  name: "textColor",
  // Several colours can't overlap: a new one replaces the old.
  excludes: "textColor",
  addAttributes() {
    return {
      color: { default: null, parseHTML: (el: HTMLElement) => normHex(el.getAttribute("data-tc")) },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-tc]", getAttrs: (el) => (normHex((el as HTMLElement).getAttribute("data-tc")) ? null : false) }];
  },
  renderHTML({ mark }) {
    const hex = normHex(mark.attrs.color) ?? "#000000";
    const id = idOf(TEXT_COLORS, hex);
    return ["span", { "data-tc": hex, class: id ? `tc tc-${id}` : "tc", style: id ? undefined : `color: ${hex}` }, 0];
  },
  addStorage() {
    return {
      markdown: {
        serialize: {
          open: (_s: SerializerState, mark: PMMark) => `<span style="color: ${normHex(mark.attrs.color) ?? "#000000"}">`,
          close: () => "</span>",
          mixable: true,
        },
        parse: { setup: (md: unknown) => colorPlugin(md as MarkdownIt) },
      },
    };
  },
});

export const Highlight = Mark.create({
  name: "highlight",
  excludes: "highlight",
  addAttributes() {
    return {
      color: { default: DEFAULT_HIGHLIGHT, parseHTML: (el: HTMLElement) => normHex(el.getAttribute("data-hl")) ?? DEFAULT_HIGHLIGHT },
    };
  },
  parseHTML() {
    return [{ tag: "mark" }];
  },
  renderHTML({ mark }) {
    const hex = normHex(mark.attrs.color) ?? DEFAULT_HIGHLIGHT;
    const id = idOf(HIGHLIGHTS, hex);
    return ["mark", { "data-hl": hex, class: id ? `hl hl-${id}` : "hl", style: id ? undefined : `background: ${hex}` }, 0];
  },
  addStorage() {
    return {
      markdown: {
        serialize: {
          open: (_s: SerializerState, mark: PMMark) => `<mark style="background: ${normHex(mark.attrs.color) ?? DEFAULT_HIGHLIGHT}">`,
          close: () => "</mark>",
          mixable: true,
        },
        parse: { setup: (md: unknown) => colorPlugin(md as MarkdownIt) },
      },
    };
  },
  addKeyboardShortcuts() {
    return {
      // ⌘/Ctrl + Shift + H: the last highlight used.
      "Mod-Shift-h": () => this.editor.chain().focus().toggleMark(this.name, { color: lastColor("hl") ?? DEFAULT_HIGHLIGHT }).run(),
    };
  },
});

// ---------------------------------------------------------------- last used

const LAST_KEY = "kero.color.last";
export function lastColor(kind: "tc" | "hl"): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) || "{}") as Record<string, string>;
    return normHex(v[kind]);
  } catch {
    return null;
  }
}
export function setLastColor(kind: "tc" | "hl", hex: string) {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) || "{}") as Record<string, string>;
    v[kind] = hex;
    localStorage.setItem(LAST_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

/** Plain text of a note line: the colour tags removed (search, AI). */
export function stripColorTags(md: string): string {
  return md.replace(/<span\s+style\s*=\s*["']\s*color\s*:[^"']*["']\s*>|<mark(?:\s+style\s*=\s*["'][^"']*["'])?\s*>|<\/(?:span|mark)\s*>/gi, "");
}
