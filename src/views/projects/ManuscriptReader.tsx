// One version of a project paper in the PDF viewer: highlights (PDF annotations) and, below the
// PDF, the list of questions / comments on this version. A question can point at selected text
// or a box drawn on the page; clicking it jumps there. Questions carried over from the previous
// version whose text wasn't found again can be placed by hand.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeft, ClipboardCopy, Crosshair, GitCompare, Highlighter, Info, Link2, Maximize2, MessageCircleQuestion, Minus, NotebookPen, Pin, Plus, Trash2 } from "lucide-react";
import { api, errorText } from "../../lib/api";
import type { Highlight } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { HIGHLIGHT_COLORS, PdfViewer, type Pin as PinT, type ScrollTarget, type Selection, type ZoomMode } from "../library/PdfViewer";
import { PaneResizer } from "../../components/PaneResizer";
import { setMainLocation } from "../../lib/noteWindows";
import {
  emptyReview,
  fmtSize,
  mainPdf,
  manuscriptLink,
  newQuestion,
  parseReview,
  Q_STATUSES,
  responseLetter,
  reviewRel,
  versionDir,
  writeReview,
  type Manuscript,
  type MsQuestion,
  type MsReview,
  type MsVersion,
  type QStatus,
} from "../../lib/manuscripts";
import { showToast } from "../../components/Toast";

const ZOOMS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const hid = () => `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const Q_HEIGHT_KEY = "kero.ms.qHeight";

/** Questions in reading order: by page and position; those without a place at the end. */
function ordered(qs: MsQuestion[]): MsQuestion[] {
  return [...qs].sort((a, b) => {
    const pa = a.anchor && !a.lost ? a.anchor.page : 1e6;
    const pb = b.anchor && !b.lost ? b.anchor.page : 1e6;
    return pa - pb || (a.anchor?.rects[0]?.y ?? 0) - (b.anchor?.rects[0]?.y ?? 0) || a.createdAt.localeCompare(b.createdAt);
  });
}

export function ManuscriptReader({
  pid,
  ms,
  version,
  initial,
  onBack,
  onSwitch,
  onCompare,
  onAppendNotes,
}: {
  pid: string;
  ms: Manuscript;
  version: MsVersion;
  initial?: { page?: number; q?: string; nonce: number } | null;
  onBack: () => void;
  onSwitch: (n: number) => void;
  onCompare: (a: number, b: number) => void;
  /** Add text to the end of the paper's notes (the response letter draft). */
  onAppendNotes: (text: string) => void;
}) {
  const { t } = useI18n();
  const pdf = mainPdf(version);
  const dir = versionDir(pid, ms.id, version.n);
  const rel = reviewRel(pid, ms.id, version.n);
  const [data, setData] = useState<ArrayBuffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<ZoomMode>("fit");
  const [info, setInfo] = useState({ page: 1, pages: 0, scale: 1 });
  const [target, setTarget] = useState<ScrollTarget | null>(null);
  const [review, setReview] = useState<MsReview>(emptyReview());
  const [loaded, setLoaded] = useState(false);
  const [activeHl, setActiveHl] = useState<string | null>(null);
  const [activeQ, setActiveQ] = useState<string | null>(null);
  const [areaMode, setAreaMode] = useState(false);
  const [relocating, setRelocating] = useState<string | null>(null);
  const [filter, setFilter] = useState<QStatus | "all">("all");
  const [side, setSide] = useState<"highlights" | "info">("highlights");
  const [qHeight, setQHeight] = useState(() => {
    try {
      return Math.max(120, Math.min(900, Number(localStorage.getItem(Q_HEIGHT_KEY)) || 260));
    } catch {
      return 260;
    }
  });
  const [focusQ, setFocusQ] = useState<string | null>(null);
  const pending = useRef<MsReview | null>(null);
  const saved = useRef("");
  const timer = useRef<number | undefined>(undefined);
  const prev = ms.versions.filter((v) => v.n < version.n).pop();

  // PDF bytes and the review file.
  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    setLoaded(false);
    if (pdf)
      api
        .assetBytes(dir, pdf.name)
        .then((b) => alive && setData(b))
        .catch((e) => alive && setError(errorText(e)));
    else setError(t("ms.r.noPdf"));
    api
      .dataRead(rel)
      .then((raw) => {
        if (!alive) return;
        saved.current = raw;
        setReview(parseReview(raw));
        setLoaded(true);
      })
      .catch(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [dir, rel, pdf?.name, t]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    try {
      await writeReview(pid, ms.id, version.n, p);
      saved.current = JSON.stringify(p, null, 1);
    } catch (e) {
      setError(errorText(e));
    }
  }, [pid, ms.id, version.n]);
  useEffect(() => () => void flush(), [flush]);

  const update = (next: MsReview) => {
    setReview(next);
    pending.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 600);
  };

  // Comments added on the other computer.
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    void api
      .onVaultChanged((paths) => {
        if (!paths.includes(rel) || pending.current) return;
        void api.dataRead(rel).then((raw) => {
          if (raw !== saved.current) {
            saved.current = raw;
            setReview(parseReview(raw));
          }
        });
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [rel]);

  // Note windows can insert a link to the page being read.
  useEffect(() => {
    setMainLocation(manuscriptLink(pid, ms.id, { v: version.n, page: info.page }), `${ms.title || t("ms.untitled")} v${version.n}, p.${info.page}`);
  }, [pid, ms.id, ms.title, version.n, info.page, t]);

  const qs = useMemo(() => ordered(review.questions), [review.questions]);
  const numberOf = useMemo(() => new Map(qs.map((q, i) => [q.id, i + 1])), [qs]);
  const shown = qs.filter((q) => filter === "all" || q.status === filter);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: qs.length };
    for (const q of qs) c[q.status] = (c[q.status] ?? 0) + 1;
    return c;
  }, [qs]);

  const pins: PinT[] = useMemo(
    () =>
      qs
        .filter((q) => q.anchor && !q.lost)
        .map((q) => ({ id: q.id, page: q.anchor!.page, rects: q.anchor!.rects, label: String(numberOf.get(q.id) ?? ""), state: q.status })),
    [qs, numberOf],
  );

  const patchQ = (id: string, p: Partial<MsQuestion>) =>
    update({ ...review, questions: review.questions.map((q) => (q.id === id ? { ...q, ...p, updatedAt: new Date().toISOString() } : q)) });

  const jumpQ = (q: MsQuestion) => {
    setActiveQ(q.id);
    if (q.anchor && !q.lost) setTarget({ page: q.anchor.page, y: q.anchor.rects[0]?.y ?? 0, nonce: Date.now() });
  };

  // Open at a linked page / question (each link once, after the review has loaded).
  const applied = useRef<number | null>(null);
  useEffect(() => {
    if (!initial || !data || !loaded || applied.current === initial.nonce) return;
    applied.current = initial.nonce;
    const q = initial.q ? review.questions.find((x) => x.id === initial.q) : undefined;
    if (q) {
      setFilter("all");
      jumpQ(q);
      window.setTimeout(() => document.getElementById(`msq-${q.id}`)?.scrollIntoView({ block: "nearest" }), 200);
    } else if (initial.page) setTarget({ page: initial.page, nonce: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, data, loaded]);

  useEffect(() => {
    if (!focusQ) return;
    const el = document.querySelector<HTMLTextAreaElement>(`#msq-${focusQ} textarea.ms-q-text`);
    if (el) {
      el.focus();
      el.scrollIntoView({ block: "nearest" });
      setFocusQ(null);
    }
  }, [focusQ, review.questions]);

  const onQuestion = (s: Selection) => {
    const anchor = { page: s.page, rects: s.rects, quote: s.text, area: s.area || undefined };
    if (relocating) {
      patchQ(relocating, { anchor, lost: false });
      setActiveQ(relocating);
      setRelocating(null);
      setAreaMode(false);
      return;
    }
    const q = newQuestion({ anchor });
    update({ ...review, questions: [...review.questions, q] });
    setActiveQ(q.id);
    setFilter((f) => (f === "all" || f === "open" ? f : "all"));
    setFocusQ(q.id);
    setAreaMode(false);
  };

  const addFree = () => {
    const q = newQuestion();
    update({ ...review, questions: [...review.questions, q] });
    setFilter((f) => (f === "all" || f === "open" ? f : "all"));
    setActiveQ(q.id);
    setFocusQ(q.id);
  };

  const removeQ = async (q: MsQuestion) => {
    if ((q.text.trim() || q.reply.trim()) && !(await api.confirm(t("ms.q.deleteConfirm")))) return;
    update({ ...review, questions: review.questions.filter((x) => x.id !== q.id) });
  };

  const letter = () =>
    responseLetter(ms.title || t("ms.untitled"), `v${version.n}${version.label ? ` · ${version.label}` : ""}`, qs, (k, v) => t(k as TKey, v));

  const copyLetter = async () => {
    try {
      await navigator.clipboard.writeText(letter());
      showToast({ text: t("ms.letter.copied") });
    } catch {
      /* clipboard unavailable */
    }
  };

  const copyLink = async () => {
    const md = `[${ms.title || t("ms.untitled")} v${version.n} p.${info.page}](${manuscriptLink(pid, ms.id, { v: version.n, page: info.page })})`;
    try {
      await navigator.clipboard.writeText(md);
      showToast({ text: t("ms.linkCopied") });
    } catch {
      /* clipboard unavailable */
    }
  };

  const zoomStep = (d: 1 | -1) => {
    const cur = zoom === "fit" ? info.scale : zoom;
    const next = d > 0 ? ZOOMS.find((z) => z > cur + 0.01) : [...ZOOMS].reverse().find((z) => z < cur - 0.01);
    if (next) setZoom(next);
  };
  const onInfo = useCallback((i: { page: number; pages: number; scale: number }) => setInfo(i), []);
  const onPdfError = useCallback((m: string) => setError(m), []);

  // Drag the bar between the PDF and the questions.
  const dragQ = (e: ReactPointerEvent<HTMLDivElement>) => {
    const startY = e.clientY;
    const start = qHeight;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setQHeight(Math.max(120, Math.min(window.innerHeight - 200, start - (ev.clientY - startY))));
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      setQHeight((h) => {
        try {
          localStorage.setItem(Q_HEIGHT_KEY, String(h));
        } catch {
          /* ignore */
        }
        return h;
      });
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const highlights = [...review.highlights].sort((a, b) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0));
  const patchHl = (id: string, p: Partial<Highlight>) => update({ ...review, highlights: review.highlights.map((h) => (h.id === id ? { ...h, ...p } : h)) });

  return (
    <div className="reader ms-reader">
      <header className="reader-head" data-tauri-drag-region>
        <button className="btn subtle" onClick={onBack}>
          <ArrowLeft size={16} /> {t("ms.back")}
        </button>
        <h1 title={ms.title}>{ms.title || t("ms.untitled")}</h1>
        <select className="ms-ver-select" value={version.n} onChange={(e) => onSwitch(Number(e.target.value))}>
          {[...ms.versions].reverse().map((v) => (
            <option key={v.n} value={v.n}>
              v{v.n}
              {v.label ? ` · ${v.label}` : ""}
            </option>
          ))}
        </select>
        <span className="spacer" />
        {info.pages > 0 && <span className="muted small">{t("reader.page", { page: info.page, pages: info.pages })}</span>}
        <button className={`icon-btn ${areaMode ? "on" : ""}`} title={t("ms.r.areaMode")} onClick={() => setAreaMode((a) => !a)}>
          <Crosshair size={15} />
        </button>
        <button className="icon-btn" title={t("ms.copyLink")} onClick={() => void copyLink()}>
          <Link2 size={15} />
        </button>
        {prev && mainPdf(prev) && (
          <button className="btn small ghost" title={t("ms.compareWith", { v: `v${prev.n}` })} onClick={() => onCompare(prev.n, version.n)}>
            <GitCompare size={13} /> {t("ms.compareShort", { v: `v${prev.n}` })}
          </button>
        )}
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
        <div className="reader-pdf ms-pdf-col">
          {(areaMode || relocating) && (
            <div className="ms-mode-bar">
              {relocating ? t("ms.r.relocateHint", { n: numberOf.get(relocating) ?? "" }) : t("ms.r.areaHint")}
              <button
                className="btn tiny ghost"
                onClick={() => {
                  setRelocating(null);
                  setAreaMode(false);
                }}
              >
                {t("common.cancel")}
              </button>
            </div>
          )}
          {error && <div className="banner error pre">{error}</div>}
          <div className="ms-pdf-wrap">
            {data && (
              <PdfViewer
                data={data}
                highlights={review.highlights}
                activeId={activeHl}
                zoom={zoom}
                scrollTarget={target}
                onCreateHighlight={(h) => {
                  const hl: Highlight = { ...h, id: hid(), note: "", createdAt: new Date().toISOString() };
                  update({ ...review, highlights: [...review.highlights, hl] });
                  setActiveHl(hl.id);
                  setSide("highlights");
                  setAreaMode(false);
                }}
                onClickHighlight={(id) => {
                  setActiveHl(id);
                  setSide("highlights");
                  document.getElementById(`hl-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                }}
                onInfo={onInfo}
                onError={onPdfError}
                pins={pins}
                activePin={activeQ}
                onClickPin={(id) => {
                  setActiveQ(id);
                  setFilter("all");
                  window.setTimeout(() => document.getElementById(`msq-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 30);
                }}
                onCreateQuestion={onQuestion}
                areaMode={areaMode}
              />
            )}
            {!data && !error && <div className="pdf-loading muted">{t("common.loading")}</div>}
          </div>
          <div className="ms-q-resizer" onPointerDown={dragQ} title={t("ms.r.dragHint")} />
          <section className="ms-questions" style={{ height: qHeight }}>
            <div className="ms-q-head">
              <MessageCircleQuestion size={15} />
              <strong>{t("ms.q.title")}</strong>
              <div className="ms-q-filters">
                {(["all", ...Q_STATUSES] as const).map((f) => (
                  <button key={f} className={`chip ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)}>
                    {f === "all" ? t("ms.q.all") : t(`ms.q.st.${f}` as TKey)} <em>{counts[f] ?? 0}</em>
                  </button>
                ))}
              </div>
              <span className="spacer" />
              <button className="btn tiny" onClick={addFree}>
                <Plus size={12} /> {t("ms.q.add")}
              </button>
              {qs.length > 0 && (
                <>
                  <button className="btn tiny ghost" onClick={() => void copyLetter()} title={t("ms.letter.copyHint")}>
                    <ClipboardCopy size={12} /> {t("ms.letter.copy")}
                  </button>
                  <button
                    className="btn tiny ghost"
                    onClick={() => {
                      onAppendNotes(letter());
                      showToast({ text: t("ms.letter.added") });
                    }}
                    title={t("ms.letter.toNotesHint")}
                  >
                    <NotebookPen size={12} /> {t("ms.letter.toNotes")}
                  </button>
                </>
              )}
            </div>
            <div className="ms-q-list">
              {qs.length === 0 && <div className="hint-card static">{t("ms.q.empty")}</div>}
              {qs.length > 0 && shown.length === 0 && <div className="muted small pad">{t("ms.q.noneHere")}</div>}
              {shown.map((q) => {
                const num = numberOf.get(q.id);
                return (
                  <div key={q.id} id={`msq-${q.id}`} className={`ms-q ${q.status} ${q.id === activeQ ? "active" : ""}`} onFocus={() => setActiveQ(q.id)}>
                    <button className={`ms-q-num ${q.status}`} onClick={() => jumpQ(q)} title={q.anchor && !q.lost ? t("ms.q.jump") : ""}>
                      {num}
                    </button>
                    <div className="ms-q-main">
                      <div className="ms-q-top">
                        <input key={`w-${q.who}`} className="ms-q-who" defaultValue={q.who} placeholder={t("ms.q.whoPh")} onBlur={(e) => e.target.value !== q.who && patchQ(q.id, { who: e.target.value })} />
                        {q.anchor && !q.lost && (
                          <button className="ms-q-where" onClick={() => jumpQ(q)} title={q.anchor.quote || t("ms.q.areaAnchor")}>
                            p.{q.anchor.page} · {q.anchor.quote ? `“${q.anchor.quote.slice(0, 48)}${q.anchor.quote.length > 48 ? "…" : ""}”` : t("ms.q.areaAnchor")}
                          </button>
                        )}
                        {q.lost && (
                          <span className="ms-q-lost" title={q.anchor?.quote ?? ""}>
                            {t("ms.q.lost")}
                          </span>
                        )}
                        {q.from && <span className="muted small">{t("ms.q.fromV", { v: `v${q.from.v}` })}</span>}
                        <span className="spacer" />
                        <button
                          className={`icon-btn tiny ${relocating === q.id ? "on" : ""}`}
                          title={q.anchor ? t("ms.q.relocate") : t("ms.q.place")}
                          onClick={() => setRelocating((r) => (r === q.id ? null : q.id))}
                        >
                          <Pin size={12} />
                        </button>
                        <select className={`ms-q-status ${q.status}`} value={q.status} onChange={(e) => patchQ(q.id, { status: e.target.value as QStatus })}>
                          {Q_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {t(`ms.q.st.${s}` as TKey)}
                            </option>
                          ))}
                        </select>
                        <button className="icon-btn tiny danger" title={t("common.delete")} onClick={() => void removeQ(q)}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <textarea
                        key={`t-${q.text}`}
                        className="ms-q-text"
                        rows={q.text ? Math.min(4, q.text.split("\n").length + 1) : 1}
                        defaultValue={q.text}
                        placeholder={t("ms.q.textPh")}
                        onBlur={(e) => e.target.value !== q.text && patchQ(q.id, { text: e.target.value })}
                      />
                      <textarea
                        key={`r-${q.reply}`}
                        className="ms-q-reply"
                        rows={q.reply ? Math.min(4, q.reply.split("\n").length + 1) : 1}
                        defaultValue={q.reply}
                        placeholder={t("ms.q.replyPh")}
                        onBlur={(e) => e.target.value !== q.reply && patchQ(q.id, { reply: e.target.value })}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
        <PaneResizer id="ms-reader-side" target="next" min={220} max={600} />
        <aside className="reader-side">
          <div className="seg small tabs">
            <button className={side === "highlights" ? "on" : ""} onClick={() => setSide("highlights")}>
              <Highlighter size={13} /> {t("reader.highlights")} {review.highlights.length > 0 && <em>{review.highlights.length}</em>}
            </button>
            <button className={side === "info" ? "on" : ""} onClick={() => setSide("info")}>
              <Info size={13} /> {t("ms.r.versionInfo")}
            </button>
          </div>
          {side === "highlights" && (
            <div className="hl-list">
              {highlights.length === 0 && <div className="hint-card static">{t("ms.r.highlightHint")}</div>}
              {highlights.map((h) => (
                <div id={`hl-${h.id}`} key={h.id} className={`hl-item ${h.id === activeHl ? "active" : ""}`} style={{ borderLeftColor: h.color }}>
                  <button
                    className="hl-text"
                    onClick={() => {
                      setActiveHl(h.id);
                      setTarget({ page: h.page, y: h.rects[0]?.y ?? 0, nonce: Date.now() });
                    }}
                  >
                    <span className="hl-page">p.{h.page}</span> {h.text || t("ms.q.areaAnchor")}
                  </button>
                  <textarea
                    className="hl-note"
                    rows={h.note ? 2 : 1}
                    placeholder={t("reader.addNote")}
                    defaultValue={h.note}
                    onBlur={(e) => e.target.value !== h.note && patchHl(h.id, { note: e.target.value })}
                  />
                  <div className="hl-tools">
                    {HIGHLIGHT_COLORS.map((c) => (
                      <button key={c} className={`hl-dot ${h.color === c ? "on" : ""}`} style={{ background: c }} onClick={() => patchHl(h.id, { color: c })} />
                    ))}
                    <span className="spacer" />
                    <button
                      className="icon-btn"
                      title={t("ms.r.toQuestion")}
                      onClick={() => {
                        const q = newQuestion({ anchor: { page: h.page, rects: h.rects, quote: h.text }, text: h.note });
                        update({ ...review, questions: [...review.questions, q] });
                        setActiveQ(q.id);
                        setFocusQ(q.id);
                      }}
                    >
                      <MessageCircleQuestion size={14} />
                    </button>
                    <button className="icon-btn danger" title={t("common.delete")} onClick={() => update({ ...review, highlights: review.highlights.filter((x) => x.id !== h.id) })}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {side === "info" && (
            <div className="reader-info ms-r-info">
              <h3>
                v{version.n} {version.label}
              </h3>
              <p className="muted small">{version.date}</p>
              {version.notes && <p className="ms-notes-text">{version.notes}</p>}
              <ul className="ms-r-files">
                {version.files.map((f) => (
                  <li key={f.name}>
                    <span className={`ms-file-dot ${f.kind}`} /> {f.name} <em className="muted small">{fmtSize(f.size)}</em>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
