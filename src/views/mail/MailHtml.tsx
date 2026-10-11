import { useEffect, useMemo, useRef } from "react";
import { api } from "../../lib/api";

/** Count remote images (tracking pixels and the like) in an HTML mail. */
export function countRemoteImages(html: string): number {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return Array.from(doc.querySelectorAll("img")).filter((img) => /^https?:/i.test(img.getAttribute("src") ?? "")).length;
}

function buildDoc(html: string, allowImages: boolean): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, iframe, object, embed, link[rel=import], meta[http-equiv=refresh]").forEach((n) => n.remove());
  if (!allowImages) {
    doc.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src") ?? "";
      if (/^https?:/i.test(src)) {
        img.setAttribute("data-kero-src", src);
        img.removeAttribute("src");
        img.removeAttribute("srcset");
        img.setAttribute("alt", img.getAttribute("alt") || "");
      }
    });
  }
  const styles = Array.from(doc.head.querySelectorAll("style"))
    .map((s) => s.outerHTML)
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'${allowImages ? "" : "; img-src data: cid:"}">
<style>
  html, body { margin: 0; padding: 0; background: #fff; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "PingFang SC", "Microsoft YaHei", sans-serif;
         font-size: 14px; line-height: 1.55; color: #222; overflow-wrap: anywhere; padding: 14px 16px; }
  img { max-width: 100%; height: auto; }
  table { max-width: 100%; }
  blockquote { margin: 0 0 0 4px; padding-left: 10px; border-left: 3px solid #ddd; color: #555; }
  pre { white-space: pre-wrap; }
  a { color: #1a62d6; }
</style>${styles}</head><body>${doc.body.innerHTML}</body></html>`;
}

/**
 * Renders mail HTML in a sandboxed iframe: no scripts, remote images off by
 * default, links open in the system browser.
 */
export function MailHtml({ html, allowImages }: { html: string; allowImages: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const srcDoc = useMemo(() => buildDoc(html, allowImages), [html, allowImages]);

  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    let ro: ResizeObserver | null = null;
    const onLoad = () => {
      const d = f.contentDocument;
      if (!d) return;
      const fit = () => {
        f.style.height = `${Math.min(d.documentElement.scrollHeight + 2, 20000)}px`;
      };
      fit();
      ro = new ResizeObserver(fit);
      ro.observe(d.body);
      d.addEventListener("click", (e) => {
        const a = (e.target as Element | null)?.closest?.("a[href]");
        if (!a) return;
        e.preventDefault();
        const href = a.getAttribute("href") ?? "";
        if (/^(https?:|mailto:)/i.test(href)) void api.openUrl(href);
      });
    };
    f.addEventListener("load", onLoad);
    return () => {
      f.removeEventListener("load", onLoad);
      ro?.disconnect();
    };
  }, [srcDoc]);

  return <iframe ref={frame} className="mail-frame" sandbox="allow-same-origin" srcDoc={srcDoc} title="mail" />;
}
