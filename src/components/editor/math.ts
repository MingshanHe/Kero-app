// LaTeX math in notes: inline `$…$` and display `$$…$$` (the usual Markdown math syntax, as in
// Typora / Obsidian / Overleaf), rendered with the vendored KaTeX. Pasted `\(…\)` / `\[…\]` are
// recognised too and saved in the `$` form.
import { InputRule, Node, type Editor } from "@tiptap/react";
import type { Node as PMNode } from "@tiptap/pm/model";
import katex from "../../vendor/katex/katex.mjs";
import "../../vendor/katex/katex.min.css";

// ---------------------------------------------------------------- user macros

let macros: Record<string, string> = {};

/** "\R = \mathbb{R}" lines (or "\R \mathbb{R}") → KaTeX macros. */
export function parseMacros(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = /^\s*(\\[A-Za-z]+)\s*(?:=|:|\s)\s*(.+?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

export function setMathMacros(text: string) {
  macros = parseMacros(text);
}

/** Render to a string (for read-only places outside the editor). */
export function renderMath(tex: string, display: boolean): string {
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: false, macros: { ...macros } });
  } catch {
    return tex;
  }
}

function draw(target: HTMLElement, tex: string, display: boolean, placeholder: string) {
  target.classList.remove("math-error");
  target.removeAttribute("title");
  if (!tex.trim()) {
    target.innerHTML = "";
    const ph = document.createElement("span");
    ph.className = "math-empty";
    ph.textContent = placeholder;
    target.appendChild(ph);
    return;
  }
  try {
    katex.render(tex, target, { displayMode: display, throwOnError: true, macros: { ...macros } });
  } catch (e) {
    target.textContent = tex;
    target.classList.add("math-error");
    target.title = e instanceof Error ? e.message : String(e);
  }
}

// ---------------------------------------------------------------- markdown-it

/* Minimal shapes of the markdown-it objects the rules touch. */
interface MdToken {
  content: string;
  markup: string;
  block: boolean;
  map: [number, number] | null;
}
interface InlineState {
  src: string;
  pos: number;
  posMax: number;
  push(type: string, tag: string, nesting: number): MdToken;
}
interface BlockState {
  src: string;
  bMarks: number[];
  eMarks: number[];
  tShift: number[];
  sCount: number[];
  blkIndent: number;
  line: number;
  push(type: string, tag: string, nesting: number): MdToken;
}
interface MarkdownIt {
  inline: { ruler: { before(name: string, rule: string, fn: (s: InlineState, silent: boolean) => boolean): void } };
  block: { ruler: { before(name: string, rule: string, fn: (s: BlockState, start: number, end: number, silent: boolean) => boolean, opts?: { alt: string[] }): void } };
  renderer: { rules: Record<string, (tokens: MdToken[], idx: number) => string> };
  utils: { escapeHtml(s: string): string };
}

const isSpace = (c: number) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;

function inlineDollar(state: InlineState, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  if (src.charCodeAt(start) !== 0x24 /* $ */) return false;
  const double = src.charCodeAt(start + 1) === 0x24;
  const open = double ? 2 : 1;
  const first = src.charCodeAt(start + open);
  if (Number.isNaN(first) || isSpace(first) || first === 0x24) return false;
  let end = start + open;
  for (;;) {
    end = src.indexOf(double ? "$$" : "$", end);
    if (end < 0 || end >= state.posMax) return false;
    if (src.charCodeAt(end - 1) === 0x5c /* \ */) {
      end++;
      continue;
    }
    break;
  }
  if (isSpace(src.charCodeAt(end - 1))) return false;
  const after = src.charCodeAt(end + open);
  // "$5 and $10": a closing $ followed by a digit isn't math.
  if (!double && after >= 0x30 && after <= 0x39) return false;
  const content = src.slice(start + open, end);
  if (!content.trim()) return false;
  if (!silent) {
    const tok = state.push("math_inline", "math", 0);
    tok.content = content;
    tok.markup = double ? "$$" : "$";
  }
  state.pos = end + open;
  return true;
}

/** `\( … \)` (as copied from ChatGPT or a paper). Runs before markdown's backslash escapes. */
function inlineParen(state: InlineState, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  if (src.charCodeAt(start) !== 0x5c || src.charCodeAt(start + 1) !== 0x28 /* ( */) return false;
  const end = src.indexOf("\\)", start + 2);
  if (end < 0 || end >= state.posMax) return false;
  const content = src.slice(start + 2, end).trim();
  if (!content) return false;
  if (!silent) {
    const tok = state.push("math_inline", "math", 0);
    tok.content = content;
    tok.markup = "$";
  }
  state.pos = end + 2;
  return true;
}

function blockMath(state: BlockState, startLine: number, endLine: number, silent: boolean): boolean {
  const lineText = (n: number) => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const first = lineText(startLine);
  let open: string;
  let close: string;
  if (first.startsWith("$$")) [open, close] = ["$$", "$$"];
  else if (first.startsWith("\\[")) [open, close] = ["\\[", "\\]"];
  else return false;
  const rest = first.slice(open.length);
  let content: string;
  let last = startLine;
  const trimmed = rest.trim();
  if (trimmed.length >= close.length && trimmed.endsWith(close)) {
    // "$$ x^2 $$" on one line
    content = trimmed.slice(0, -close.length);
  } else {
    const lines: string[] = rest.trim() ? [rest] : [];
    let found = false;
    for (let n = startLine + 1; n < endLine; n++) {
      const t = lineText(n);
      if (t.trim().endsWith(close)) {
        const before = t.trim().slice(0, -close.length);
        if (before.trim()) lines.push(before);
        last = n;
        found = true;
        break;
      }
      lines.push(state.src.slice(state.bMarks[n], state.eMarks[n]));
    }
    if (!found) return false;
    content = lines.join("\n");
  }
  if (silent) return true;
  const tok = state.push("math_block", "math", 0);
  tok.block = true;
  tok.content = content.replace(/^\n+|\s+$/g, "");
  tok.markup = "$$";
  tok.map = [startLine, last + 1];
  state.line = last + 1;
  return true;
}

const configured = new WeakSet<object>();

export function mathPlugin(md: MarkdownIt) {
  if (configured.has(md)) return;
  configured.add(md);
  md.inline.ruler.before("escape", "math_paren", inlineParen);
  md.inline.ruler.before("escape", "math_inline", inlineDollar);
  md.block.ruler.before("fence", "math_block", blockMath, { alt: ["paragraph", "reference", "blockquote", "list"] });
  const esc = md.utils.escapeHtml;
  md.renderer.rules.math_inline = (tokens, idx) =>
    `<span data-type="inline-math" data-latex="${esc(tokens[idx].content)}" data-display="${tokens[idx].markup === "$$"}"></span>`;
  md.renderer.rules.math_block = (tokens, idx) => `<div data-type="block-math" data-latex="${esc(tokens[idx].content)}"></div>\n`;
}

// ---------------------------------------------------------------- node views

interface ViewProps {
  node: PMNode;
  editor: Editor;
  getPos: (() => number | undefined) | boolean;
}

function mathView(display: boolean) {
  return ({ node, editor, getPos }: ViewProps) => {
    let current = node;
    const dom = document.createElement(display ? "div" : "span");
    dom.className = display ? "math-block" : "math-inline";
    dom.contentEditable = "false";
    const out = document.createElement(display ? "div" : "span");
    out.className = "math-render";
    dom.appendChild(out);
    const isDisplay = () => display || !!current.attrs.display;
    const placeholder = display ? "$$ … $$" : "$ … $";
    draw(out, String(current.attrs.latex ?? ""), isDisplay(), placeholder);

    let field: HTMLTextAreaElement | HTMLInputElement | null = null;
    let preview: HTMLElement | null = null;
    let done = false;

    const pos = () => (typeof getPos === "function" ? getPos() : undefined);

    const stopEdit = (save: boolean) => {
      if (!field || done) return;
      done = true;
      const value = field.value;
      field.remove();
      preview?.remove();
      field = null;
      preview = null;
      dom.classList.remove("editing");
      const p = pos();
      if (p === undefined) return;
      if (save && !value.trim()) {
        editor.chain().focus().deleteRange({ from: p, to: p + current.nodeSize }).run();
        return;
      }
      if (save && value !== current.attrs.latex) {
        editor.view.dispatch(editor.state.tr.setNodeMarkup(p, undefined, { ...current.attrs, latex: value }));
      } else draw(out, String(current.attrs.latex ?? ""), isDisplay(), placeholder);
      const after = (pos() ?? p) + current.nodeSize;
      editor.chain().focus().setTextSelection(Math.min(after, editor.state.doc.content.size)).run();
    };

    const startEdit = () => {
      if (!editor.isEditable || field) return;
      done = false;
      dom.classList.add("editing");
      const latex = String(current.attrs.latex ?? "");
      if (display) {
        const ta = document.createElement("textarea");
        ta.className = "math-source";
        ta.value = latex;
        ta.rows = Math.max(2, latex.split("\n").length);
        ta.spellcheck = false;
        ta.placeholder = "\\int_0^1 x^2\\,dx";
        field = ta;
        dom.appendChild(ta);
      } else {
        const input = document.createElement("input");
        input.className = "math-source";
        input.value = latex;
        input.spellcheck = false;
        input.placeholder = "x^2";
        input.size = Math.max(4, latex.length + 1);
        field = input;
        preview = document.createElement("span");
        preview.className = "math-preview";
        dom.appendChild(input);
        dom.appendChild(preview);
        draw(preview, latex, isDisplay(), placeholder);
      }
      const f = field;
      f.addEventListener("input", () => {
        if (f instanceof HTMLTextAreaElement) f.rows = Math.max(2, f.value.split("\n").length);
        else f.size = Math.max(4, f.value.length + 1);
        draw(display ? out : preview ?? out, f.value, isDisplay(), placeholder);
      });
      f.addEventListener("keydown", (e) => {
        const ke = e as KeyboardEvent;
        if (ke.key === "Escape" || (ke.key === "Enter" && (!display || ke.metaKey || ke.ctrlKey))) {
          ke.preventDefault();
          stopEdit(true);
        }
      });
      f.addEventListener("blur", () => stopEdit(true));
      window.setTimeout(() => {
        f.focus();
        const n = f.value.length;
        f.setSelectionRange(n, n);
      }, 0);
    };

    dom.addEventListener("mousedown", (e) => {
      if (!editor.isEditable || field) return;
      e.preventDefault();
      startEdit();
    });
    // A new, empty display formula opens right away.
    if (display && !String(node.attrs.latex ?? "").trim() && editor.isEditable) window.setTimeout(startEdit, 0);

    return {
      dom,
      update(n: PMNode) {
        if (n.type !== current.type) return false;
        current = n;
        if (!field) draw(out, String(n.attrs.latex ?? ""), isDisplay(), placeholder);
        return true;
      },
      selectNode() {
        dom.classList.add("selected");
      },
      deselectNode() {
        dom.classList.remove("selected");
      },
      stopEvent(e: Event) {
        return !!field && field.contains(e.target as globalThis.Node);
      },
      ignoreMutation() {
        return true;
      },
    };
  };
}

// ---------------------------------------------------------------- nodes

const markdownParse = {
  setup(md: unknown) {
    mathPlugin(md as MarkdownIt);
  },
};

export const InlineMath = Node.create({
  name: "inlineMath",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      latex: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-latex") ?? "" },
      display: { default: false, parseHTML: (el: HTMLElement) => el.getAttribute("data-display") === "true" },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-type="inline-math"]' }];
  },
  renderHTML({ node }) {
    return ["span", { "data-type": "inline-math", "data-latex": node.attrs.latex }];
  },
  addStorage() {
    return {
      markdown: {
        serialize(state: { write(s: string): void }, node: PMNode) {
          const m = node.attrs.display ? "$$" : "$";
          state.write(`${m}${node.attrs.latex}${m}`);
        },
        parse: markdownParse,
      },
    };
  },
  addNodeView() {
    return mathView(false) as never;
  },
  addInputRules() {
    return [
      new InputRule({
        // "$x^2$": typing the closing $ turns it into a formula (not "$5 and $").
        find: /(?:^|[^\\$\w])(\$([^\s$](?:[^$]*?[^\s$])?)\$)$/,
        handler: ({ state, range, match }) => {
          const full = match[1];
          const latex = match[2];
          if (!full || !latex) return null;
          const from = range.to - (full.length - 1);
          state.tr.replaceWith(from, range.to, this.type.create({ latex }));
        },
      }),
    ];
  },
});

export const BlockMath = Node.create({
  name: "blockMath",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      latex: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-latex") ?? "" },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="block-math"]' }];
  },
  renderHTML({ node }) {
    return ["div", { "data-type": "block-math", "data-latex": node.attrs.latex }];
  },
  addStorage() {
    return {
      markdown: {
        serialize(state: { write(s: string): void; closeBlock(n: PMNode): void; ensureNewLine(): void }, node: PMNode) {
          state.write(`$$\n${String(node.attrs.latex).replace(/\s+$/, "")}\n$$`);
          state.closeBlock(node);
        },
        parse: markdownParse,
      },
    };
  },
  addNodeView() {
    return mathView(true) as never;
  },
  addKeyboardShortcuts() {
    return {
      // "$$" + Enter on an empty line starts a display formula.
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parent.type.name !== "paragraph" || $from.parent.textContent !== "$$") return false;
        return editor
          .chain()
          .insertContentAt({ from: $from.before(), to: $from.after() }, { type: this.name, attrs: { latex: "" } })
          .run();
      },
    };
  },
});

/** Insert a formula at the cursor (toolbar / "/" menu). */
export function insertMath(editor: Editor, display: boolean) {
  if (display) editor.chain().focus().insertContent({ type: "blockMath", attrs: { latex: "" } }).run();
  else {
    const { from, to } = editor.state.selection;
    const selected = editor.state.doc.textBetween(from, to, " ");
    editor.chain().focus().insertContent({ type: "inlineMath", attrs: { latex: selected || "x" } }).run();
  }
}
