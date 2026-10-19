// Images (and inline video / audio) in notes with an adjustable width: drag the corner handle or pick
// 25 / 50 / 75 / 100 % or type a percentage. The width is kept in the Markdown alt text, Obsidian-style:
// `![name|50%](assets/x.png)` (`|center` centres it); other Markdown apps just show the image.
import Image, { type ImageOptions } from "@tiptap/extension-image";
import type { Editor } from "@tiptap/react";
import type { Node as PMNode } from "@tiptap/pm/model";
import { assetKind } from "../../lib/attachments";

export interface ImageLabels {
  original: string;
  center: string;
  width: string;
  sideBySide?: string;
}

export interface KeroImageOptions extends ImageOptions {
  /** "assets/x.png" → a URL the web view can load. */
  resolve: (src: string) => string;
  labels: () => ImageLabels;
  /** Put this image next to the one before (or after) it. */
  join?: (editor: Editor, pos: number) => boolean;
}

/** "name|50%|center" → { alt: "name", width: 50, center: true } */
export function splitAlt(raw: string): { alt: string; width: number | null; center: boolean } {
  const parts = raw.split("|");
  let width: number | null = null;
  let center = false;
  while (parts.length > 1) {
    const last = parts[parts.length - 1].trim().toLowerCase();
    const pct = /^(\d{1,3})%$/.exec(last);
    if (pct) width = Math.min(100, Math.max(5, Number(pct[1])));
    else if (last === "center" || last === "c") center = true;
    else if (/^\d{2,4}$/.test(last)) width = null; // Obsidian pixel widths: keep the image, ignore the size
    else break;
    parts.pop();
  }
  return { alt: parts.join("|"), width, center };
}

export function joinAlt(alt: string, width: number | null, center: boolean): string {
  return [alt, width ? `${width}%` : "", center ? "center" : ""].filter((x, i) => i === 0 || x).join("|");
}

const PRESETS = [25, 50, 75, 100];

export const KeroImage = Image.extend<KeroImageOptions>({
  addOptions() {
    return {
      ...this.parent?.(),
      resolve: (src: string) => src,
      labels: () => ({ original: "Original size", center: "Center", width: "Width" }),
    };
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      alt: { default: null, parseHTML: (el: HTMLElement) => splitAlt(el.getAttribute("alt") ?? "").alt || null },
      width: { default: null, parseHTML: (el: HTMLElement) => splitAlt(el.getAttribute("alt") ?? "").width, renderHTML: () => ({}) },
      center: { default: false, parseHTML: (el: HTMLElement) => splitAlt(el.getAttribute("alt") ?? "").center, renderHTML: () => ({}) },
    };
  },
  addStorage() {
    return {
      markdown: {
        serialize(
          state: { write(s: string): void; esc(s: string): string; closeBlock(n: PMNode): void },
          node: PMNode,
        ) {
          const alt = joinAlt(String(node.attrs.alt ?? ""), node.attrs.width ?? null, !!node.attrs.center);
          const src = String(node.attrs.src ?? "").replace(/[()]/g, "\\$&");
          const title = node.attrs.title ? ` "${String(node.attrs.title).replace(/"/g, '\\"')}"` : "";
          state.write(`![${state.esc(alt)}](${src}${title})`);
          if (!node.isInline) state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
  addNodeView() {
    const opts = this.options;
    return ({ node, editor, getPos }: { node: PMNode; editor: Editor; getPos: (() => number | undefined) | boolean }) => {
      let current = node;
      const kind = assetKind(String(node.attrs.src ?? ""));
      const wrap = document.createElement("div");
      wrap.className = `md-img ${kind === "video" || kind === "audio" ? `md-media ${kind}` : ""}`;
      wrap.contentEditable = "false";
      let media: HTMLImageElement | HTMLVideoElement | HTMLAudioElement;
      if (kind === "video" || kind === "audio") {
        const m = document.createElement(kind);
        m.controls = true;
        m.preload = "metadata";
        media = m;
      } else media = document.createElement("img");
      media.src = opts.resolve(String(node.attrs.src ?? ""));
      wrap.appendChild(media);
      const cap = document.createElement("div");
      cap.className = "md-media-cap";
      if (kind === "video" || kind === "audio") wrap.appendChild(cap);

      const handle = document.createElement("span");
      handle.className = "md-img-handle";
      const badge = document.createElement("span");
      badge.className = "md-img-badge";
      const bar = document.createElement("div");
      bar.className = "md-img-bar";

      const apply = (n: PMNode) => {
        const w = n.attrs.width as number | null;
        wrap.style.width = w ? `${w}%` : "";
        wrap.classList.toggle("sized", !!w);
        wrap.classList.toggle("center", !!n.attrs.center);
        if (media instanceof HTMLImageElement) {
          media.alt = String(n.attrs.alt ?? "");
          if (n.attrs.title) media.title = String(n.attrs.title);
        }
        cap.textContent = String(n.attrs.alt ?? "");
        badge.textContent = w ? `${w}%` : "";
        for (const b of Array.from(bar.querySelectorAll<HTMLButtonElement>("button[data-w]"))) b.classList.toggle("on", Number(b.dataset.w) === (w ?? 100));
        const ctr = bar.querySelector<HTMLButtonElement>("button[data-center]");
        ctr?.classList.toggle("on", !!n.attrs.center);
        const input = bar.querySelector<HTMLInputElement>("input");
        if (input && document.activeElement !== input) input.value = w ? String(w) : "";
      };

      const setAttrs = (patch: Record<string, unknown>) => {
        const p = typeof getPos === "function" ? getPos() : undefined;
        if (p === undefined) return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(p, undefined, { ...current.attrs, ...patch }));
      };

      if (editor.isEditable) {
        const labels = opts.labels();
        for (const w of PRESETS) {
          const b = document.createElement("button");
          b.type = "button";
          b.dataset.w = String(w);
          b.textContent = `${w}%`;
          b.addEventListener("mousedown", (e) => {
            e.preventDefault();
            setAttrs({ width: w === 100 ? 100 : w });
          });
          bar.appendChild(b);
        }
        const input = document.createElement("input");
        input.type = "number";
        input.min = "5";
        input.max = "100";
        input.placeholder = "%";
        input.title = labels.width;
        const commitInput = () => {
          const v = Math.round(Number(input.value));
          if (v >= 5 && v <= 100) setAttrs({ width: v });
        };
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitInput();
          }
        });
        input.addEventListener("change", commitInput);
        bar.appendChild(input);
        const pct = document.createElement("span");
        pct.textContent = "%";
        pct.className = "md-img-pct";
        bar.appendChild(pct);
        const center = document.createElement("button");
        center.type = "button";
        center.dataset.center = "1";
        center.textContent = labels.center;
        center.addEventListener("mousedown", (e) => {
          e.preventDefault();
          setAttrs({ center: !current.attrs.center });
        });
        bar.appendChild(center);
        const reset = document.createElement("button");
        reset.type = "button";
        reset.textContent = labels.original;
        reset.addEventListener("mousedown", (e) => {
          e.preventDefault();
          setAttrs({ width: null });
        });
        bar.appendChild(reset);
        if (opts.join && labels.sideBySide) {
          const join = document.createElement("button");
          join.type = "button";
          join.textContent = labels.sideBySide;
          join.addEventListener("mousedown", (e) => {
            e.preventDefault();
            const p = typeof getPos === "function" ? getPos() : undefined;
            if (p !== undefined) opts.join?.(editor, p);
          });
          bar.appendChild(join);
        }
        wrap.appendChild(bar);
        wrap.appendChild(handle);
        wrap.appendChild(badge);

        // Drag the corner: width as a percentage of the note's width.
        handle.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const container = wrap.parentElement?.getBoundingClientRect().width || wrap.getBoundingClientRect().width;
          const startX = e.clientX;
          const startW = wrap.getBoundingClientRect().width;
          let w = current.attrs.width as number | null;
          wrap.classList.add("resizing");
          const move = (ev: MouseEvent) => {
            const px = Math.max(40, startW + (ev.clientX - startX) * (current.attrs.center ? 2 : 1));
            w = Math.min(100, Math.max(5, Math.round((px / container) * 100)));
            wrap.style.width = `${w}%`;
            badge.textContent = `${w}%`;
          };
          const up = () => {
            window.removeEventListener("mousemove", move);
            window.removeEventListener("mouseup", up);
            wrap.classList.remove("resizing");
            if (w) setAttrs({ width: w });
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
