// Images and videos side by side, and tables that keep the images / videos in their cells.
//
// Side by side ("并排"): a paragraph that holds nothing but two or more images is a row. In the
// Markdown file it is just those images on one line — `![a](x.png) ![b|40%](y.mp4)` — so other
// Markdown apps still show them; here they share the width (a `|40%` in the name fixes an item's
// share of the row).
//
// Tables: tiptap-markdown only writes the first paragraph's text of each cell, so a cell holding
// an image or a video was saved empty (and a cell with text plus an image turned the whole table
// into "[table]"). KeroTable writes every block of a cell on the cell's line, images as
// `![name](path)` with the `|` of their size escaped.
import { Node, mergeAttributes } from "@tiptap/react";
import Table from "@tiptap/extension-table";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";
import { assetKind } from "../../lib/attachments";
import { joinAlt, splitAlt } from "./image";

export interface MediaLabels {
  split: string;
  equal: string;
  remove: string;
}

type MdState = {
  write(s: string): void;
  esc(s: string, startOfLine?: boolean): string;
  closeBlock(n: PMNode): void;
  ensureNewLine(): void;
  renderInline(n: PMNode): void;
  out: string;
};

/** `![name|50%](assets/x.png)` for an image / row item; in a table cell the pipes are escaped. */
export function mediaMarkdown(state: MdState, attrs: Record<string, unknown>, inTable: boolean): string {
  let alt = state.esc(joinAlt(String(attrs.alt ?? ""), (attrs.width as number | null) ?? null, !!attrs.center));
  let src = String(attrs.src ?? "").replace(/[()]/g, "\\$&");
  if (inTable) {
    alt = alt.replace(/(^|[^\\])\|/g, "$1\\|").replace(/(^|[^\\])\|/g, "$1\\|");
    src = src.replace(/\|/g, "%7C");
  }
  const title = attrs.title ? ` "${String(attrs.title).replace(/"/g, '\\"')}"` : "";
  return `![${alt}](${src}${title})`;
}

/** Escape the pipes in what a cell wrote (a `|` in the text would end the cell). */
const escapePipes = (s: string) => s.replace(/\\\|/g, "\u0000").replace(/\|/g, "\\|").replace(/\u0000/g, "\\|");

function writeCell(state: MdState, cell: PMNode) {
  let first = true;
  cell.forEach((child) => {
    if (child.type.name === "image") {
      if (!first) state.write(" ");
      state.write(mediaMarkdown(state, child.attrs, true));
      first = false;
      return;
    }
    if (child.type.name === "mediaRow") {
      child.forEach((item) => {
        if (!first) state.write(" ");
        state.write(mediaMarkdown(state, item.attrs, true));
        first = false;
      });
      return;
    }
    if (child.isTextblock) {
      if (!child.textContent.trim() && !child.childCount) return;
      if (!first) state.write(" ");
      const start = state.out.length;
      state.renderInline(child);
      // Line breaks would end the row; pipes would end the cell.
      state.out = state.out.slice(0, start) + escapePipes(state.out.slice(start).replace(/\\?\n/g, " "));
      first = false;
      return;
    }
    // Lists, code, quotes in a cell: their text, on one line.
    const text = child.textContent.replace(/\s+/g, " ").trim();
    if (!text) return;
    if (!first) state.write(" ");
    state.write(escapePipes(state.esc(text)));
    first = false;
  });
}

export const KeroTable = Table.extend({
  addStorage() {
    return {
      ...this.parent?.(),
      markdown: {
        serialize(state: MdState, node: PMNode) {
          node.forEach((row, _p, i) => {
            state.write("| ");
            row.forEach((cell, _q, j) => {
              if (j) state.write(" | ");
              writeCell(state, cell);
            });
            state.write(" |");
            state.ensureNewLine();
            if (i === 0) {
              state.write(`| ${Array.from({ length: row.childCount }, () => "---").join(" | ")} |`);
              state.ensureNewLine();
            }
          });
          state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
});

/** A paragraph that is two or more images and nothing else. */
function onlyImages(el: HTMLElement): boolean {
  let imgs = 0;
  for (const n of Array.from(el.childNodes)) {
    if (n.nodeType === 3) {
      if ((n.textContent ?? "").trim()) return false;
    } else if (n.nodeType === 1) {
      const tag = (n as HTMLElement).tagName;
      if (tag === "IMG") imgs++;
      else if (tag !== "BR") return false;
    }
  }
  return imgs >= 2;
}

export const MediaRow = Node.create({
  name: "mediaRow",
  group: "block",
  content: "mediaItem+",
  parseHTML() {
    return [
      { tag: "div.md-row", priority: 60 },
      { tag: "p", priority: 60, getAttrs: (el) => (onlyImages(el as HTMLElement) ? null : false) },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { class: "md-row" }), 0];
  },
  addStorage() {
    return {
      markdown: {
        serialize(state: MdState, node: PMNode) {
          node.forEach((item, _p, i) => {
            if (i) state.write(" ");
            state.write(mediaMarkdown(state, item.attrs, false));
          });
          state.closeBlock(node);
        },
        parse: {
          // tiptap-markdown lifts block images out of paragraphs before the editor sees them;
          // turn "images only" paragraphs into rows first, so they stay together.
          updateDOM(element: HTMLElement) {
            for (const p of Array.from(element.querySelectorAll("p"))) {
              if (!onlyImages(p) || p.closest("td, th")) continue;
              const row = document.createElement("div");
              row.className = "md-row";
              for (const n of Array.from(p.childNodes)) if (n.nodeType === 1 && (n as HTMLElement).tagName === "IMG") row.appendChild(n);
              p.replaceWith(row);
            }
          },
        },
      },
    };
  },
});

export interface MediaItemOptions {
  resolve: (src: string) => string;
  labels: () => MediaLabels;
}

export const MediaItem = Node.create<MediaItemOptions>({
  name: "mediaItem",
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addOptions() {
    return { resolve: (src: string) => src, labels: () => ({ split: "Split", equal: "Equal widths", remove: "Remove" }) };
  },
  addAttributes() {
    return {
      src: { default: null },
      title: { default: null },
      alt: { default: null, parseHTML: (el: HTMLElement) => splitAlt(el.getAttribute("alt") ?? "").alt || null },
      width: { default: null, parseHTML: (el: HTMLElement) => splitAlt(el.getAttribute("alt") ?? "").width },
    };
  },
  parseHTML() {
    return [{ tag: "img[src]", context: "mediaRow/", priority: 70 }];
  },
  renderHTML({ node }) {
    return ["img", { src: node.attrs.src, alt: joinAlt(String(node.attrs.alt ?? ""), node.attrs.width ?? null, false), title: node.attrs.title }];
  },
  addNodeView() {
    const opts = this.options;
    return ({ node, editor, getPos }: { node: PMNode; editor: Editor; getPos: (() => number | undefined) | boolean }) => {
      let current = node;
      const kind = assetKind(String(node.attrs.src ?? ""));
      const wrap = document.createElement("span");
      wrap.className = `md-row-item ${kind}`;
      wrap.contentEditable = "false";
      const media: HTMLImageElement | HTMLVideoElement | HTMLAudioElement =
        kind === "video" || kind === "audio" ? document.createElement(kind) : document.createElement("img");
      if (media instanceof HTMLMediaElement) {
        media.controls = true;
        media.preload = "metadata";
      }
      media.src = opts.resolve(String(node.attrs.src ?? ""));
      wrap.appendChild(media);
      const handle = document.createElement("span");
      handle.className = "md-row-handle";
      const badge = document.createElement("span");
      badge.className = "md-img-badge";
      const bar = document.createElement("span");
      bar.className = "md-img-bar md-row-bar";
      const pos = () => (typeof getPos === "function" ? getPos() : undefined);

      const apply = (n: PMNode) => {
        const w = n.attrs.width as number | null;
        wrap.style.flex = w ? `0 0 calc(${w}% - 8px)` : "";
        wrap.classList.toggle("sized", !!w);
        badge.textContent = w ? `${w}%` : "";
        if (media instanceof HTMLImageElement) media.alt = String(n.attrs.alt ?? "");
        wrap.title = String(n.attrs.alt ?? "");
      };

      if (editor.isEditable) {
        const labels = opts.labels();
        const button = (text: string, run: () => void, cls = "") => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = text;
          if (cls) b.className = cls;
          b.addEventListener("mousedown", (e) => {
            e.preventDefault();
            e.stopPropagation();
            run();
          });
          bar.appendChild(b);
        };
        button(labels.equal, () => {
          const p = pos();
          if (p !== undefined) equalWidths(editor, p);
        });
        button(labels.split, () => {
          const p = pos();
          if (p !== undefined) splitItem(editor, p);
        });
        button("×", () => {
          const p = pos();
          if (p !== undefined) removeItem(editor, p);
        }, "danger");
        bar.lastElementChild?.setAttribute("title", labels.remove);
        wrap.appendChild(bar);
        wrap.appendChild(handle);
        wrap.appendChild(badge);
        // Drag the right edge: this item's share of the row.
        handle.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const row = wrap.parentElement?.getBoundingClientRect().width || 1;
          const startX = e.clientX;
          const startW = wrap.getBoundingClientRect().width;
          let w = current.attrs.width as number | null;
          wrap.classList.add("resizing");
          const move = (ev: MouseEvent) => {
            w = Math.min(95, Math.max(10, Math.round(((startW + ev.clientX - startX) / row) * 100)));
            wrap.style.flex = `0 0 calc(${w}% - 8px)`;
            badge.textContent = `${w}%`;
          };
          const up = () => {
            window.removeEventListener("mousemove", move);
            window.removeEventListener("mouseup", up);
            wrap.classList.remove("resizing");
            const p = pos();
            if (w && p !== undefined) editor.view.dispatch(editor.state.tr.setNodeMarkup(p, undefined, { ...current.attrs, width: w }));
          };
          window.addEventListener("mousemove", move);
          window.addEventListener("mouseup", up);
        });
      }
      apply(node);
      return {
        dom: wrap,
        update(n: PMNode) {
          if (n.type !== current.type || n.attrs.src !== current.attrs.src) return false;
          current = n;
          apply(n);
          return true;
        },
        selectNode() {
          wrap.classList.add("selected");
        },
        deselectNode() {
          wrap.classList.remove("selected");
        },
        stopEvent(e: Event) {
          const t = e.target as HTMLElement;
          return bar.contains(t) || t === handle || (media instanceof HTMLMediaElement && media.contains(t));
        },
        ignoreMutation() {
          return true;
        },
      };
    };
  },
});

// ---------------------------------------------------------------- operations

const itemAttrs = (n: PMNode) => ({ src: n.attrs.src, alt: n.attrs.alt, title: n.attrs.title ?? null, width: null });

/** The row an item at `pos` sits in: [row node, row start]. */
function rowOf(editor: Editor, pos: number): [PMNode, number] | null {
  const $p = editor.state.doc.resolve(pos);
  const row = $p.parent;
  if (row.type.name !== "mediaRow") return null;
  return [row, $p.before()];
}

/** An image block made from a row item. */
function asImage(editor: Editor, item: PMNode): PMNode {
  return editor.schema.nodes.image.create({ src: item.attrs.src, alt: item.attrs.alt, title: item.attrs.title });
}

/** Rows of one item become a normal image again. */
function rowOrImage(editor: Editor, items: PMNode[]): PMNode {
  if (items.length === 1) return asImage(editor, items[0]);
  return editor.schema.nodes.mediaRow.create(null, items);
}

export function equalWidths(editor: Editor, pos: number) {
  const r = rowOf(editor, pos);
  if (!r) return;
  const [row, start] = r;
  const tr = editor.state.tr;
  row.forEach((item, off) => {
    if (item.attrs.width) tr.setNodeMarkup(start + 1 + off, undefined, { ...item.attrs, width: null });
  });
  editor.view.dispatch(tr);
}

/** Take an item out of its row; it becomes an image below the row. */
export function splitItem(editor: Editor, pos: number) {
  const r = rowOf(editor, pos);
  if (!r) return;
  const [row, start] = r;
  const item = editor.state.doc.nodeAt(pos);
  if (!item) return;
  const at = pos - start - 1;
  const rest: PMNode[] = [];
  row.forEach((n, off) => {
    if (off !== at) rest.push(n);
  });
  const out = rest.length ? [rowOrImage(editor, rest), asImage(editor, item)] : [asImage(editor, item)];
  editor.view.dispatch(editor.state.tr.replaceWith(start, start + row.nodeSize, out));
}

export function removeItem(editor: Editor, pos: number) {
  const r = rowOf(editor, pos);
  if (!r) return;
  const [row, start] = r;
  const at = pos - start - 1;
  const rest: PMNode[] = [];
  row.forEach((n, off) => {
    if (off !== at) rest.push(n);
  });
  const tr = editor.state.tr;
  if (!rest.length) tr.delete(start, start + row.nodeSize);
  else tr.replaceWith(start, start + row.nodeSize, rowOrImage(editor, rest));
  editor.view.dispatch(tr);
}

/** Put the image at `pos` next to the image or row before it (or, failing that, after it). */
export function joinSideBySide(editor: Editor, pos: number): boolean {
  const { doc, schema } = editor.state;
  const node = doc.nodeAt(pos);
  if (!node || node.type.name !== "image") return false;
  const $p = doc.resolve(pos);
  const parent = $p.parent;
  const index = $p.index();
  const toItems = (n: PMNode): PMNode[] | null => {
    if (n.type.name === "image") return [schema.nodes.mediaItem.create(itemAttrs(n))];
    if (n.type.name === "mediaRow") {
      const out: PMNode[] = [];
      n.forEach((c) => out.push(c));
      return out;
    }
    return null;
  };
  const me = toItems(node)!;
  const prev = index > 0 ? parent.child(index - 1) : null;
  const prevItems = prev ? toItems(prev) : null;
  if (prev && prevItems) {
    const from = pos - prev.nodeSize;
    editor.view.dispatch(editor.state.tr.replaceWith(from, pos + node.nodeSize, schema.nodes.mediaRow.create(null, [...prevItems, ...me])));
    return true;
  }
  const next = index + 1 < parent.childCount ? parent.child(index + 1) : null;
  const nextItems = next ? toItems(next) : null;
  if (next && nextItems) {
    editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + node.nodeSize + next.nodeSize, schema.nodes.mediaRow.create(null, [...me, ...nextItems])));
    return true;
  }
  return false;
}

/** Insert several saved files as one row (one file: a normal image / video). */
export function insertRow(editor: Editor, items: { src: string; alt: string }[]) {
  if (!items.length) return;
  const { schema } = editor.state;
  const node =
    items.length === 1
      ? schema.nodes.image.create({ src: items[0].src, alt: items[0].alt })
      : schema.nodes.mediaRow.create(
          null,
          items.map((i) => schema.nodes.mediaItem.create({ src: i.src, alt: i.alt })),
        );
  editor.chain().focus().insertContent(node.toJSON()).run();
}
