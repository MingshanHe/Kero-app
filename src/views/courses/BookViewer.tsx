// A course textbook / slides in the PDF viewer: highlights with notes, bookmarks, remembers the page.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Bookmark, BookmarkPlus, Link2, Maximize2, Minus, Plus, Trash2 } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { bookLink, courseFilesDir, type BookNotes, type Course, type Textbook } from "../../lib/courses";
import type { Highlight } from "../../lib/types";
import { useI18n } from "../../i18n";
import { HIGHLIGHT_COLORS, PdfViewer, type ScrollTarget, type ZoomMode } from "../library/PdfViewer";
import { PaneResizer } from "../../components/PaneResizer";

const ZOOMS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const hid = () => `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function BookViewer({
  course,
  book,
  initialPage,
  onBack,
  onPage,
}: {
  course: Course;
  book: Textbook;
  initialPage?: { page: number; nonce: number } | null;
  onBack: () => void;
  /** The page being read (saved as the place to reopen at). */
  onPage: (page: number) => void;
}) {
  const { t } = useI18n();
  const dir = courseFilesDir(course.id);
  const annRel = `${dir}/${book.file}.ann.json`;
  const [data, setData] = useState<ArrayBuffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<ZoomMode>("fit");
  const [info, setInfo] = useState({ page: 1, pages: 0, scale: 1 });
  const [target, setTarget] = useState<ScrollTarget | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [notes, setNotes] = useState<BookNotes>({ highlights: [], bookmarks: [] });
  const [copied, setCopied] = useState(false);
  const pending = useRef<BookNotes | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pageTimer = useRef<number | undefined>(undefined);
  const opened = useRef(false);

  useEffect(() => {
    let alive = true;
    api
      .assetBytes(dir, book.file)
      .then((b) => alive && setData(b))
      .catch((e) => alive && setError(errorText(e)));
    api
      .dataRead(annRel)
      .then((raw) => {
        if (!alive || !raw.trim()) return;
        const v = JSON.parse(raw) as Partial<BookNotes>;
        setNotes({ highlights: Array.isArray(v.highlights) ? v.highlights : [], bookmarks: Array.isArray(v.bookmarks) ? v.bookmarks.filter((n) => typeof n === "number") : [] });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [dir, book.file, annRel]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    try {
      await api.dataWrite(annRel, JSON.stringify(p, null, 2));
    } catch (e) {
      setError(errorText(e));
    }
  }, [annRel]);
  useEffect(() => () => void flush(), [flush]);

  const update = (next: BookNotes) => {
    setNotes(next);
    pending.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 600);
  };

  // Open where reading stopped, or at a linked page (each link once).
  const appliedNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!data) return;
    if (initialPage && appliedNonce.current !== initialPage.nonce) {
      appliedNonce.current = initialPage.nonce;
      opened.current = true;
      setTarget({ page: initialPage.page, nonce: initialPage.nonce });
      return;
    }
    if (!opened.current) {
      opened.current = true;
      if (book.page > 1) setTarget({ page: book.page, nonce: Date.now() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, initialPage?.nonce]);

  const onInfo = useCallback(
    (i: { page: number; pages: number; scale: number }) => {
      setInfo(i);
      window.clearTimeout(pageTimer.current);
      pageTimer.current = window.setTimeout(() => onPage(i.page), 1500);
    },
    [onPage],
  );
  const onError = useCallback((m: string) => setError(m), []);

  const zoomStep = (d: 1 | -1) => {
    const cur = zoom === "fit" ? info.scale : zoom;
    const next = d > 0 ? ZOOMS.find((z) => z > cur + 0.01) : [...ZOOMS].reverse().find((z) => z < cur - 0.01);
    if (next) setZoom(next);
  };

  const sorted = [...notes.highlights].sort((a, b) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0));
  const marked = notes.bookmarks.includes(info.page);
  const patch = (id: string, p: Partial<Highlight>) => update({ ...notes, highlights: notes.highlights.map((h) => (h.id === id ? { ...h, ...p } : h)) });

  const copyLink = async () => {
    const md = `[${book.title} p.${info.page}](${bookLink(course.id, book.file, info.page)})`;
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="reader">
      <header className="reader-head" data-tauri-drag-region>
        <button className="btn subtle" onClick={onBack}>
          <ArrowLeft size={16} /> {course.name || t("course.untitled")}
        </button>
        <h1 title={book.title}>{book.title}</h1>
        <span className="spacer" />
        {info.pages > 0 && <span className="muted small">{t("reader.page", { page: info.page, pages: info.pages })}</span>}
        <button className={`icon-btn ${marked ? "on" : ""}`} title={marked ? t("book.unbookmark") : t("book.bookmark")} onClick={() => update({ ...notes, bookmarks: marked ? notes.bookmarks.filter((p) => p !== info.page) : [...notes.bookmarks, info.page].sort((a, b) => a - b) })}>
          {marked ? <Bookmark size={15} /> : <BookmarkPlus size={15} />}
        </button>
        <button className="btn small ghost" onClick={() => void copyLink()} title={t("book.copyLinkHint")}>
          <Link2 size={13} /> {copied ? t("book.copied") : t("book.copyLink")}
        </button>
        <div className="zoom">
          <button className="icon-btn" onClick={() => zoomStep(-1)} title={t("reader.zoomOut")}>
            <Minus size={15} />
          </button>
          <span className="zoom-val">{Math.round(info.scale * 100)}%</span>
          <button className="icon-btn" onClick={() => zoomStep(1)} title={t("reader.zoomIn")}>
            <Plus size={15} />
          </button>
          <button className={`icon-btn ${zoom === "fit" ? "on" : ""}`} onClick={() => setZoom("fit")} title={t("reader.fitWidth")}>
            <Maximize2 size={14} />
          </button>
        </div>
      </header>
      <div className="reader-body">
        <div className="reader-pdf">
          {error && <div className="banner error pre">{error}</div>}
          {data && (
            <PdfViewer
              data={data}
              highlights={notes.highlights}
              activeId={activeId}
              zoom={zoom}
              scrollTarget={target}
              onCreateHighlight={(h) => {
                const hl: Highlight = { ...h, id: hid(), note: "", createdAt: new Date().toISOString() };
                update({ ...notes, highlights: [...notes.highlights, hl] });
                setActiveId(hl.id);
              }}
              onClickHighlight={(id) => {
                setActiveId(id);
                document.getElementById(`hl-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
              }}
              onInfo={onInfo}
              onError={onError}
            />
          )}
          {!data && !error && <div className="pdf-loading muted">{t("common.loading")}</div>}
        </div>
        <PaneResizer id="book-side" target="next" min={220} max={600} />
        <aside className="reader-side">
          {notes.bookmarks.length > 0 && (
            <div className="book-marks">
              <h4>{t("book.bookmarks")}</h4>
              <div className="book-mark-list">
                {notes.bookmarks.map((p) => (
                  <button key={p} className={`chip ${p === info.page ? "on" : ""}`} onClick={() => setTarget({ page: p, nonce: Date.now() })}>
                    <Bookmark size={11} /> p.{p}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="hl-list">
            {sorted.length === 0 && <div className="hint-card static">{t("reader.highlightHint")}</div>}
            {sorted.map((h) => (
              <div id={`hl-${h.id}`} key={h.id} className={`hl-item ${h.id === activeId ? "active" : ""}`} style={{ borderLeftColor: h.color }}>
                <button
                  className="hl-text"
                  onClick={() => {
                    setActiveId(h.id);
                    setTarget({ page: h.page, y: h.rects[0]?.y ?? 0, nonce: Date.now() });
                  }}
                >
                  <span className="hl-page">p.{h.page}</span> {h.text}
                </button>
                <textarea
                  className="hl-note"
                  rows={h.note ? 2 : 1}
                  placeholder={t("reader.addNote")}
                  defaultValue={h.note}
                  onBlur={(e) => e.target.value !== h.note && patch(h.id, { note: e.target.value })}
                />
                <div className="hl-tools">
                  {HIGHLIGHT_COLORS.map((c) => (
                    <button key={c} className={`hl-dot ${h.color === c ? "on" : ""}`} style={{ background: c }} onClick={() => patch(h.id, { color: c })} />
                  ))}
                  <span className="spacer" />
                  <button
                    className="icon-btn"
                    title={t("book.copyQuote")}
                    onClick={() => void navigator.clipboard?.writeText(`> ${h.text}\n>\n> — [${book.title} p.${h.page}](${bookLink(course.id, book.file, h.page)})\n`)}
                  >
                    <Link2 size={14} />
                  </button>
                  <button className="icon-btn danger" title={t("common.delete")} onClick={() => update({ ...notes, highlights: notes.highlights.filter((x) => x.id !== h.id) })}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
