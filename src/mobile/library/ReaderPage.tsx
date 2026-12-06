// Reading a paper's PDF on the phone. The phone's sync leaves PDFs out, so the file is fetched
// first; then the pages fit the width and are drawn as they come near. Read-only: highlights made
// on the computer are shown, none are made here.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { openPdf, type PDFDocumentProxy } from "../../lib/pdf";
import type { Highlight, PaperMeta } from "../../lib/types";
import { useI18n } from "../../i18n";
import { invalidate, useLoad } from "../store";
import { Btn, Empty, Loading, Page } from "../ui";
import { highlightsKey, lastPage, LIB_KEY, loadHighlights, rememberPage, statusOf, titleOf } from "./data";

type Phase = "fetch" | "open" | "ready" | "none" | "failed";
/** Space between two pages (px). */
const GAP = 8;
const ZOOMS = [1, 1.5, 2];
/** Canvas pixels per page at most (iOS refuses much bigger canvases). */
const MAX_AREA = 12e6;

export function ReaderPage({ paper, startPage }: { paper: PaperMeta; startPage?: number }) {
  const { t } = useI18n();
  const id = paper.id;
  const [phase, setPhase] = useState<Phase>("fetch");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([]);
  const [width, setWidth] = useState(() => window.innerWidth);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [near, setNear] = useState<Set<number>>(() => new Set());
  const [typed, setTyped] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef(1);
  pageRef.current = page;
  const restored = useRef(false);
  const highlights = useLoad(highlightsKey(id), () => loadHighlights(id));

  // Fetch the file when it is not on the phone, then open it and measure every page.
  useEffect(() => {
    let alive = true;
    let loaded: PDFDocumentProxy | null = null;
    setPhase("fetch");
    setDoc(null);
    (async () => {
      const ok = await api.libraryPdfFetch(id);
      if (!alive) return;
      if (!ok) {
        setPhase("none");
        return;
      }
      setPhase("open");
      const d = await openPdf(await api.paperPdf(id));
      if (!alive) {
        void d.destroy();
        return;
      }
      loaded = d;
      const s: { w: number; h: number }[] = [];
      for (let i = 1; i <= d.numPages; i++) {
        const vp = (await d.getPage(i)).getViewport({ scale: 1 });
        s.push({ w: vp.width, h: vp.height });
      }
      if (!alive) return;
      setDoc(d);
      setSizes(s);
      setPhase("ready");
    })().catch((e) => {
      if (!alive) return;
      setError(errorText(e));
      setPhase("failed");
    });
    return () => {
      alive = false;
      void loaded?.destroy();
    };
  }, [id, attempt]);

  // Opened for the first time: it is being read now (as on the computer).
  const marked = useRef(false);
  useEffect(() => {
    if (phase !== "ready" || marked.current || statusOf(paper) !== "unread") return;
    marked.current = true;
    void api
      .libraryUpdate({ ...paper, status: "reading" })
      .then(() => invalidate(LIB_KEY))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    const on = () => setWidth(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  const pageW = Math.round(width * zoom);
  const heights = useMemo(() => sizes.map((s) => Math.round((pageW * s.h) / s.w)), [sizes, pageW]);
  const tops = useMemo(() => {
    const out: number[] = [];
    let y = 0;
    for (const h of heights) {
      out.push(y);
      y += h + GAP;
    }
    return out;
  }, [heights]);

  const goTo = useCallback((n: number) => {
    boxRef.current?.querySelector<HTMLElement>(`[data-page="${n}"]`)?.scrollIntoView({ block: "start" });
    setPage(n);
  }, []);

  // Open where it was left on this phone (or at the highlight that was tapped).
  useEffect(() => {
    if (phase !== "ready" || restored.current) return;
    restored.current = true;
    const target = Math.max(1, Math.min(sizes.length, startPage ?? lastPage(id)));
    if (target > 1) goTo(target);
  }, [phase, sizes.length, startPage, id, goTo]);
  useEffect(() => {
    if (restored.current) rememberPage(id, page);
  }, [id, page]);

  // A new zoom changes every height: stay on the page.
  useEffect(() => {
    if (restored.current) goTo(pageRef.current);
  }, [pageW, goTo]);

  // Which pages are near the screen (drawn), and which one is being read.
  useEffect(() => {
    if (phase !== "ready") return;
    const box = boxRef.current;
    const layer = box?.closest(".k-layer");
    if (!box || !layer) return;
    const io = new IntersectionObserver(
      (entries) =>
        setNear((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const n = Number((e.target as HTMLElement).dataset.page);
            if (e.isIntersecting) next.add(n);
            else next.delete(n);
          }
          return next;
        }),
      { root: layer, rootMargin: "800px 0px" },
    );
    box.querySelectorAll("[data-page]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [phase, sizes.length]);

  useEffect(() => {
    if (phase !== "ready") return;
    const box = boxRef.current;
    const layer = box?.closest(".k-layer");
    if (!box || !layer) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const y = window.innerHeight / 2 - box.getBoundingClientRect().top;
      let cur = 1;
      for (let i = 0; i < tops.length && tops[i] <= y; i++) cur = i + 1;
      setPage(cur);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    layer.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      layer.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [phase, tops]);

  const byPage = useMemo(() => {
    const m = new Map<number, Highlight[]>();
    for (const h of highlights.data ?? []) m.set(h.page, [...(m.get(h.page) ?? []), h]);
    return m;
  }, [highlights.data]);

  const total = sizes.length;
  const jump = () => {
    const n = Math.round(Number(typed));
    setTyped(null);
    if (Number.isFinite(n) && n >= 1) goTo(Math.min(total, n));
  };

  const footer =
    phase === "ready" ? (
      <div className="k-library-pager">
        <button className="k-library-step" disabled={page <= 1} aria-label={t("k.library.prevPage")} onClick={() => goTo(page - 1)}>
          <ChevronLeft size={20} />
        </button>
        <label className="k-library-pagenum k-num">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            enterKeyHint="go"
            aria-label={t("k.library.jump")}
            value={typed ?? String(page)}
            onFocus={() => setTyped("")}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, "").slice(0, 5))}
            onBlur={jump}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
          <span>/ {total}</span>
        </label>
        <button className="k-library-step" disabled={page >= total} aria-label={t("k.library.nextPage")} onClick={() => goTo(page + 1)}>
          <ChevronRight size={20} />
        </button>
        <span className="k-grow" />
        <button className="k-library-zoom k-num" aria-label={t("k.library.zoom")} onClick={() => setZoom((z) => ZOOMS[(ZOOMS.indexOf(z) + 1) % ZOOMS.length])}>
          {zoom}×
        </button>
      </div>
    ) : undefined;

  return (
    <Page title={titleOf(paper)} flush footer={footer}>
      {phase === "fetch" || phase === "open" ? (
        <div className="k-library-wait">
          <Loading />
          <div>{t(phase === "fetch" ? "k.library.pdfFetching" : "k.library.pdfOpening")}</div>
        </div>
      ) : phase === "none" ? (
        <Empty icon={<FileText size={30} />} title={t("k.library.pdfNone")} body={t("k.library.pdfNoneBody")} />
      ) : phase === "failed" ? (
        <Empty icon={<FileText size={30} />} title={t("k.library.pdfFailed")} body={error}>
          <Btn onClick={() => setAttempt((n) => n + 1)}>{t("k.library.retry")}</Btn>
        </Empty>
      ) : (
        <div className="k-library-pdfwrap">
          <div className="k-library-pdf" ref={boxRef} style={{ width: pageW, gap: GAP }}>
            {doc &&
              sizes.map((_, i) => (
                <div key={i} data-page={i + 1} className="k-library-pdfpage" style={{ width: pageW, height: heights[i] }}>
                  {near.has(i + 1) && <PageCanvas doc={doc} n={i + 1} scale={pageW / sizes[i].w} />}
                  {near.has(i + 1) &&
                    (byPage.get(i + 1) ?? []).map((h) =>
                      h.rects.map((r, k) => (
                        <i key={`${h.id}-${k}`} className="k-library-pdfhl" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, background: h.color }} />
                      )),
                    )}
                </div>
              ))}
          </div>
        </div>
      )}
    </Page>
  );
}

/** One page drawn into a canvas, at the screen's density (2 at most). */
function PageCanvas({ doc, n, scale }: { doc: PDFDocumentProxy; n: number; scale: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    setDrawn(false);
    (async () => {
      const page = await doc.getPage(n);
      const canvas = ref.current;
      if (cancelled || !canvas) return;
      const viewport = page.getViewport({ scale });
      let dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (viewport.width * viewport.height * dpr * dpr > MAX_AREA) dpr = Math.sqrt(MAX_AREA / (viewport.width * viewport.height));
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
      if (!cancelled) setDrawn(true);
    })().catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, n, scale]);
  return <canvas ref={ref} className={drawn ? "drawn" : ""} />;
}
