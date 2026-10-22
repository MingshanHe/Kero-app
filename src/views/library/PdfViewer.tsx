import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Copy, MessageSquarePlus } from "lucide-react";
import { openPdf, pdfjs, PDF_TO_CSS, type PDFDocumentProxy } from "../../lib/pdf";
import type { Highlight, HighlightRect } from "../../lib/types";
import { useI18n } from "../../i18n";

export const HIGHLIGHT_COLORS = ["#ffd84d", "#8be28f", "#7cc4ff", "#ff9ecf", "#c9a7ff"];

export type ZoomMode = "fit" | number;

export interface ScrollTarget {
  page: number;
  y?: number;
  nonce: number;
}

/** A question anchored on the page (drawn as an outlined box with its number). */
export interface Pin {
  id: string;
  page: number;
  rects: HighlightRect[];
  label: string;
  /** open | done | wontfix | lost */
  state: string;
}

export interface Selection {
  page: number;
  rects: HighlightRect[];
  text: string;
  /** A box drawn in area mode (a figure, a table, an equation) rather than selected text. */
  area?: boolean;
}

interface Props {
  data: ArrayBuffer;
  highlights: Highlight[];
  activeId: string | null;
  zoom: ZoomMode;
  scrollTarget: ScrollTarget | null;
  onCreateHighlight: (h: { page: number; rects: HighlightRect[]; text: string; color: string }) => void;
  onClickHighlight: (id: string) => void;
  onInfo: (info: { page: number; pages: number; scale: number }) => void;
  onError: (msg: string) => void;
  /** Questions anchored on the pages. */
  pins?: Pin[];
  activePin?: string | null;
  onClickPin?: (id: string) => void;
  /** "Question" next to the highlight colours (selected text or a drawn box). */
  onCreateQuestion?: (s: Selection) => void;
  /** Drag to draw a box instead of selecting text. */
  areaMode?: boolean;
}

interface PendingSelection extends Selection {
  x: number;
  y: number;
}

interface AreaDrag {
  page: number;
  el: HTMLElement;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Merge per-glyph-run rectangles into one rectangle per line. */
function mergeRects(rects: HighlightRect[]): HighlightRect[] {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: HighlightRect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    const sameLine = last && Math.abs(last.y + last.h / 2 - (r.y + r.h / 2)) < Math.max(last.h, r.h) * 0.5;
    if (last && sameLine && r.x <= last.x + last.w + 0.015) {
      const x2 = Math.max(last.x + last.w, r.x + r.w);
      const y1 = Math.min(last.y, r.y);
      const y2 = Math.max(last.y + last.h, r.y + r.h);
      last.x = Math.min(last.x, r.x);
      last.w = x2 - last.x;
      last.y = y1;
      last.h = y2 - y1;
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

export function PdfViewer({
  data,
  highlights,
  activeId,
  zoom,
  scrollTarget,
  onCreateHighlight,
  onClickHighlight,
  onInfo,
  onError,
  pins,
  activePin,
  onClickPin,
  onCreateQuestion,
  areaMode,
}: Props) {
  const { t } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([]);
  const [width, setWidth] = useState(800);
  const [visible, setVisible] = useState<Set<number>>(new Set([1, 2]));
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const currentPage = useRef(1);
  const onInfoRef = useRef(onInfo);
  onInfoRef.current = onInfo;

  // Load the document and the size of every page.
  useEffect(() => {
    let alive = true;
    let loaded: PDFDocumentProxy | null = null;
    openPdf(data)
      .then(async (d) => {
        loaded = d;
        const s: { w: number; h: number }[] = [];
        for (let i = 1; i <= d.numPages; i++) {
          const vp = (await d.getPage(i)).getViewport({ scale: 1 });
          s.push({ w: vp.width, h: vp.height });
        }
        if (!alive) return;
        setDoc(d);
        setSizes(s);
      })
      .catch((e) => alive && onError(String(e?.message ?? e)));
    return () => {
      alive = false;
      loaded?.destroy();
    };
  }, [data, onError]);

  // Track the available width for "fit width".
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const maxW = sizes.reduce((m, s) => Math.max(m, s.w), 0) || 612;
  const scale = zoom === "fit" ? Math.max(0.3, (width - 56) / (maxW * PDF_TO_CSS)) * PDF_TO_CSS : zoom * PDF_TO_CSS;

  useEffect(() => {
    onInfoRef.current({ page: currentPage.current, pages: sizes.length, scale: scale / PDF_TO_CSS });
  }, [scale, sizes.length]);

  // Which pages are near the viewport (rendered) and which one is current.
  useEffect(() => {
    const root = scroller.current;
    if (!root || !sizes.length) return;
    const ratios = new Map<number, number>();
    const io = new IntersectionObserver(
      (entries) => {
        setVisible((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const n = Number((e.target as HTMLElement).dataset.page);
            if (e.isIntersecting) next.add(n);
            else next.delete(n);
          }
          return next;
        });
      },
      { root, rootMargin: "600px 0px" },
    );
    const io2 = new IntersectionObserver(
      (entries) => {
        for (const e of entries) ratios.set(Number((e.target as HTMLElement).dataset.page), e.intersectionRatio);
        let best = currentPage.current;
        let bestR = -1;
        ratios.forEach((r, n) => {
          if (r > bestR) {
            bestR = r;
            best = n;
          }
        });
        if (best !== currentPage.current) {
          currentPage.current = best;
          onInfoRef.current({ page: best, pages: sizes.length, scale: scale / PDF_TO_CSS });
        }
      },
      { root, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    root.querySelectorAll<HTMLElement>(".pdf-page").forEach((el) => {
      io.observe(el);
      io2.observe(el);
    });
    return () => {
      io.disconnect();
      io2.disconnect();
    };
  }, [sizes, scale]);

  // Keep the reading position when zooming.
  const lastScale = useRef(scale);
  useEffect(() => {
    const el = scroller.current;
    if (!el || lastScale.current === scale) return;
    const ratio = scale / lastScale.current;
    el.scrollTop = el.scrollTop * ratio;
    lastScale.current = scale;
  }, [scale]);

  useEffect(() => {
    if (!scrollTarget || !scroller.current) return;
    const el = scroller.current.querySelector<HTMLElement>(`.pdf-page[data-page="${scrollTarget.page}"]`);
    if (!el) return;
    const top = el.offsetTop + (scrollTarget.y ?? 0) * el.offsetHeight - 80;
    scroller.current.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [scrollTarget, sizes.length]);

  const highlightsRef = useRef(highlights);
  highlightsRef.current = highlights;
  const onClickRef = useRef(onClickHighlight);
  onClickRef.current = onClickHighlight;
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const onPinRef = useRef(onClickPin);
  onPinRef.current = onClickPin;
  const [area, setArea] = useState<AreaDrag | null>(null);
  const areaRef = useRef<AreaDrag | null>(null);

  useEffect(() => {
    if (!areaMode) setArea((areaRef.current = null));
    setPending(null);
  }, [areaMode]);

  // Area mode: drag on a page to draw a box (for a figure, a table, an equation).
  const onPointerDown = useCallback(
    (e: ReactPointerEvent) => {
      if (!areaMode || e.button !== 0) return;
      const pageEl = (e.target as HTMLElement).closest<HTMLElement>(".pdf-page");
      if (!pageEl) return;
      e.preventDefault();
      const pr = pageEl.getBoundingClientRect();
      const x = (e.clientX - pr.left) / pr.width;
      const y = (e.clientY - pr.top) / pr.height;
      const d = { page: Number(pageEl.dataset.page), el: pageEl, x0: x, y0: y, x1: x, y1: y };
      areaRef.current = d;
      setArea(d);
      setPending(null);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    [areaMode],
  );
  const onPointerMove = useCallback((e: ReactPointerEvent) => {
    const d = areaRef.current;
    if (!d) return;
    const pr = d.el.getBoundingClientRect();
    const next = { ...d, x1: Math.max(0, Math.min(1, (e.clientX - pr.left) / pr.width)), y1: Math.max(0, Math.min(1, (e.clientY - pr.top) / pr.height)) };
    areaRef.current = next;
    setArea(next);
  }, []);
  const onPointerUp = useCallback(() => {
    const d = areaRef.current;
    const root = scroller.current;
    areaRef.current = null;
    setArea(null);
    if (!d || !root) return;
    const rect = { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) };
    if (rect.w < 0.01 || rect.h < 0.005) return;
    const pr = d.el.getBoundingClientRect();
    const rr = root.getBoundingClientRect();
    setPending({
      page: d.page,
      rects: [rect],
      text: "",
      area: true,
      x: Math.min(Math.max(pr.left + (rect.x + rect.w / 2) * pr.width - rr.left, 120), rr.width - 120),
      y: pr.top + (rect.y + rect.h) * pr.height - rr.top + root.scrollTop + 8,
    });
  }, []);

  const onMouseUp = useCallback((e: ReactMouseEvent) => {
    const root = scroller.current;
    if (!root || areaMode) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) {
      setPending(null);
      // A plain click: did it hit a question box or a highlight?
      const pageEl = (e.target as HTMLElement).closest<HTMLElement>(".pdf-page");
      if (!pageEl) return;
      const pr = pageEl.getBoundingClientRect();
      const px = (e.clientX - pr.left) / pr.width;
      const py = (e.clientY - pr.top) / pr.height;
      const page = Number(pageEl.dataset.page);
      const inside = (rects: HighlightRect[]) => rects.some((r) => px >= r.x - 0.004 && px <= r.x + r.w + 0.004 && py >= r.y - 0.004 && py <= r.y + r.h + 0.004);
      const pin = (pinsRef.current ?? []).find((p) => p.page === page && inside(p.rects));
      if (pin && onPinRef.current) {
        onPinRef.current(pin.id);
        return;
      }
      const hit = highlightsRef.current.find((h) => h.page === page && inside(h.rects));
      if (hit) onClickRef.current(hit.id);
      return;
    }
    const range = sel.getRangeAt(0);
    const startNode = range.startContainer;
    const startEl = (startNode.nodeType === 1 ? startNode : startNode.parentElement) as Element | null;
    const pageEl = startEl?.closest<HTMLElement>(".pdf-page");
    if (!pageEl || !root.contains(pageEl)) return;
    const pr = pageEl.getBoundingClientRect();
    const rects = mergeRects(
      Array.from(range.getClientRects())
        .filter((r) => r.width > 1 && r.height > 1 && r.top >= pr.top - 2 && r.bottom <= pr.bottom + 2)
        .map((r) => ({ x: (r.left - pr.left) / pr.width, y: (r.top - pr.top) / pr.height, w: r.width / pr.width, h: r.height / pr.height })),
    );
    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (!rects.length || !text) return;
    const box = range.getBoundingClientRect();
    const rr = root.getBoundingClientRect();
    setPending({
      page: Number(pageEl.dataset.page),
      rects,
      text,
      x: Math.min(Math.max(box.left + box.width / 2 - rr.left, 120), rr.width - 120),
      y: box.bottom - rr.top + root.scrollTop + 8,
    });
  }, [areaMode]);

  const create = (color: string) => {
    if (!pending) return;
    onCreateHighlight({ page: pending.page, rects: pending.rects, text: pending.text, color });
    window.getSelection()?.removeAllRanges();
    setPending(null);
  };

  const ask = () => {
    if (!pending || !onCreateQuestion) return;
    onCreateQuestion({ page: pending.page, rects: pending.rects, text: pending.text, area: pending.area });
    window.getSelection()?.removeAllRanges();
    setPending(null);
  };

  return (
    <div
      className={`pdf-scroller ${areaMode ? "area-mode" : ""}`}
      ref={scroller}
      onMouseUp={onMouseUp}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {!doc && <div className="pdf-loading muted">{t("common.loading")}</div>}
      {doc &&
        sizes.map((s, i) => (
          <PageView
            key={i}
            doc={doc}
            pageNum={i + 1}
            width={s.w * scale}
            height={s.h * scale}
            scale={scale}
            render={visible.has(i + 1)}
            highlights={highlights.filter((h) => h.page === i + 1)}
            activeId={activeId}
            pins={pins?.filter((p) => p.page === i + 1)}
            activePin={activePin ?? null}
            drawing={area && area.page === i + 1 ? area : null}
          />
        ))}
      {pending && (
        <div className="hl-popover" style={{ left: pending.x, top: pending.y }} onMouseUp={(e) => e.stopPropagation()}>
          {HIGHLIGHT_COLORS.map((c) => (
            <button key={c} className="hl-color" style={{ background: c }} title={t("reader.highlight")} onClick={() => create(c)} />
          ))}
          {onCreateQuestion && (
            <>
              <span className="tb-sep" />
              <button className="btn tiny" onClick={ask} title={t("ms.q.askHint")}>
                <MessageSquarePlus size={14} /> {t("ms.q.ask")}
              </button>
            </>
          )}
          {pending.text && (
            <>
              <span className="tb-sep" />
              <button
                className="icon-btn"
                title={t("common.copy")}
                onClick={() => {
                  navigator.clipboard?.writeText(pending.text).catch(() => {});
                  setPending(null);
                }}
              >
                <Copy size={15} />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface PageProps {
  doc: PDFDocumentProxy;
  pageNum: number;
  width: number;
  height: number;
  scale: number;
  render: boolean;
  highlights: Highlight[];
  activeId: string | null;
  pins?: Pin[];
  activePin: string | null;
  drawing: AreaDrag | null;
}

const PageView = memo(function PageView({ doc, pageNum, width, height, scale, render, highlights, activeId, pins, activePin, drawing }: PageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (!render) {
      setRendered(false);
      return;
    }
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    let textLayer: { cancel: () => void } | null = null;
    (async () => {
      const page = await doc.getPage(pageNum);
      if (cancelled || !canvasRef.current || !textRef.current) return;
      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const renderTask = page.render({ canvasContext: ctx, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      task = renderTask;
      try {
        await renderTask.promise;
      } catch {
        return;
      }
      if (cancelled) return;
      setRendered(true);
      const container = textRef.current;
      container.replaceChildren();
      const tl = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container, viewport });
      textLayer = tl;
      await tl.render().catch(() => {});
    })().catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
      textLayer?.cancel();
    };
  }, [doc, pageNum, scale, render]);

  const style = {
    width,
    height,
    "--scale-factor": scale,
    "--total-scale-factor": scale,
    "--user-unit": 1,
  } as CSSProperties;

  return (
    <div className="pdf-page" data-page={pageNum} style={style}>
      <canvas ref={canvasRef} style={{ width, height, opacity: rendered ? 1 : 0 }} />
      <div className="hl-layer">
        {highlights.map((h) =>
          h.rects.map((r, i) => (
            <div
              key={`${h.id}-${i}`}
              className={`hl ${h.id === activeId ? "active" : ""}`}
              style={{
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.w * 100}%`,
                height: `${r.h * 100}%`,
                background: h.color,
              }}
            />
          )),
        )}
      </div>
      {(pins?.length || drawing) && (
        <div className="pin-layer">
          {pins?.map((p) =>
            p.rects.map((r, i) => (
              <div
                key={`${p.id}-${i}`}
                className={`q-pin ${p.state} ${p.id === activePin ? "active" : ""}`}
                style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
              >
                {i === 0 && <span className="q-pin-label">{p.label}</span>}
              </div>
            )),
          )}
          {drawing && (
            <div
              className="area-draw"
              style={{
                left: `${Math.min(drawing.x0, drawing.x1) * 100}%`,
                top: `${Math.min(drawing.y0, drawing.y1) * 100}%`,
                width: `${Math.abs(drawing.x1 - drawing.x0) * 100}%`,
                height: `${Math.abs(drawing.y1 - drawing.y0) * 100}%`,
              }}
            />
          )}
        </div>
      )}
      <div ref={textRef} className="textLayer" />
    </div>
  );
});
