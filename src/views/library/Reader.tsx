import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Highlighter, Info, Maximize2, Minus, NotebookPen, Plus, Quote, Sparkles, Trash2 } from "lucide-react";
import { ChatBox } from "../../components/ChatBox";
import { openPdf, pagesText } from "../../lib/pdf";
import { api, errorText } from "../../lib/api";
import type { Annotations, Collection, Highlight, PaperMeta } from "../../lib/types";
import { useI18n } from "../../i18n";
import { MarkdownEditor } from "../../components/MarkdownEditor";
import { dataPath } from "../../lib/attachments";
import { openKeroHref, paperLink } from "../../lib/notebook";
import { statusLabel, useVaultDoc } from "../../lib/useVaultDoc";
import { HIGHLIGHT_COLORS, PdfViewer, type ScrollTarget, type ZoomMode } from "./PdfViewer";
import { PaperDetails } from "./PaperDetails";
import { PaneResizer } from "../../components/PaneResizer";
import { setMainLocation } from "../../lib/noteWindows";

interface Props {
  paper: PaperMeta;
  collections: Collection[];
  onBack: () => void;
  onChange: (p: PaperMeta) => Promise<void>;
  onDeleted: () => void;
  aiReady: boolean;
  onOpenSettings: () => void;
  /** Open at a page or highlight (links from notebook pages). */
  initial?: { page?: number; highlight?: string; nonce: number } | null;
  /** Data folder (for images and attachments in reading notes). */
  dataDir?: string;
}

type Tab = "highlights" | "notes" | "info" | "ai";
const ZOOMS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

function newId() {
  return `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function Reader({ paper, collections, onBack, onChange, onDeleted, aiReady, onOpenSettings, initial, dataDir }: Props) {
  const { t } = useI18n();
  const [data, setData] = useState<ArrayBuffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("highlights");
  const [zoom, setZoom] = useState<ZoomMode>("fit");
  const [info, setInfo] = useState({ page: 1, pages: 0, scale: 1 });
  // Tell note windows which paper and page is open (they can insert a link to it).
  useEffect(() => {
    setMainLocation(paperLink(paper.id, info.page), `${paper.title || paper.id}, p.${info.page}`);
  }, [paper.id, paper.title, info.page]);
  const [target, setTarget] = useState<ScrollTarget | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [ann, setAnn] = useState<Annotations>({ highlights: [] });
  const annSaved = useRef<string>("");
  const annTimer = useRef<number | undefined>(undefined);
  const annPending = useRef<Annotations | null>(null);

  // PDF bytes
  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    api
      .paperPdf(paper.id)
      .then((b) => alive && setData(b))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [paper.id]);

  // Mark as "reading" the first time it is opened.
  useEffect(() => {
    if (paper.status === "unread" || !paper.status) void onChange({ ...paper, status: "reading" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paper.id]);

  // Annotations: load, autosave, reload on sync.
  const loadAnn = useCallback(async () => {
    try {
      const raw = await api.paperAnnotationsRead(paper.id);
      const parsed = JSON.parse(raw) as Partial<Annotations>;
      annSaved.current = raw;
      setAnn({ highlights: Array.isArray(parsed.highlights) ? parsed.highlights : [] });
    } catch {
      setAnn({ highlights: [] });
    }
  }, [paper.id]);
  useEffect(() => {
    void loadAnn();
  }, [loadAnn]);

  const flushAnn = useCallback(async () => {
    window.clearTimeout(annTimer.current);
    const p = annPending.current;
    if (!p) return;
    annPending.current = null;
    const raw = JSON.stringify(p, null, 2);
    try {
      await api.paperAnnotationsWrite(paper.id, raw);
      annSaved.current = raw;
    } catch (e) {
      setError(errorText(e));
    }
  }, [paper.id]);

  useEffect(() => () => void flushAnn(), [flushAnn]);

  const updateAnn = (next: Annotations) => {
    setAnn(next);
    annPending.current = next;
    window.clearTimeout(annTimer.current);
    annTimer.current = window.setTimeout(() => void flushAnn(), 600);
  };

  useEffect(() => {
    let un: (() => void) | undefined;
    let disposed = false;
    api
      .onVaultChanged((paths) => {
        if (paths.includes(`library/${paper.id}/annotations.json`) && !annPending.current) {
          api.paperAnnotationsRead(paper.id).then((raw) => {
            if (raw !== annSaved.current) void loadAnn();
          });
        }
      })
      .then((u) => (disposed ? u() : (un = u)));
    return () => {
      disposed = true;
      un?.();
    };
  }, [paper.id, loadAnn]);

  // Reading notes (Markdown, autosaved like the journal).
  const notes = useVaultDoc({
    docKey: paper.id,
    rel: `library/${paper.id}/notes.md`,
    read: api.paperNotesRead,
    template: async () => `# ${paper.title || t("reader.notes")}\n\n`,
    write: api.paperNotesWrite,
  });

  const sorted = [...ann.highlights].sort((a, b) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0));

  const addHighlight = (h: { page: number; rects: Highlight["rects"]; text: string; color: string }) => {
    const hl: Highlight = { ...h, id: newId(), note: "", createdAt: new Date().toISOString() };
    updateAnn({ highlights: [...ann.highlights, hl] });
    setActiveId(hl.id);
    setTab("highlights");
  };

  const patchHighlight = (id: string, patch: Partial<Highlight>) =>
    updateAnn({ highlights: ann.highlights.map((h) => (h.id === id ? { ...h, ...patch } : h)) });

  const quoteToNotes = (h: Highlight) => {
    const quote = `> ${h.text}\n>\n> — p.${h.page}${h.note ? `\n\n${h.note}` : ""}\n`;
    notes.replaceContent(`${notes.current.current.trimEnd()}\n\n${quote}`);
    setTab("notes");
  };

  const jumpTo = (h: Highlight) => {
    setActiveId(h.id);
    setTarget({ page: h.page, y: h.rects[0]?.y ?? 0, nonce: Date.now() });
  };

  // Jump requested by a kero:// link once the PDF and highlights are loaded.
  const initialDone = useRef<number | null>(null);
  const annLoaded = annSaved.current !== "" || ann.highlights.length > 0;
  useEffect(() => {
    if (!initial || !data || initialDone.current === initial.nonce) return;
    const h = initial.highlight ? ann.highlights.find((x) => x.id === initial.highlight) : undefined;
    if (initial.highlight && !h && !annLoaded) return; // wait for annotations
    initialDone.current = initial.nonce;
    if (h) {
      setActiveId(h.id);
      setTab("highlights");
      setTarget({ page: h.page, y: h.rects[0]?.y ?? 0, nonce: Date.now() });
    } else if (initial.page) {
      setTarget({ page: initial.page, nonce: Date.now() });
    }
  }, [initial, data, ann.highlights, annLoaded]);

  const zoomStep = (dir: 1 | -1) => {
    const cur = zoom === "fit" ? info.scale : zoom;
    const next = dir > 0 ? ZOOMS.find((z) => z > cur + 0.01) : [...ZOOMS].reverse().find((z) => z < cur - 0.01);
    if (next) setZoom(next);
  };

  const onPdfError = useCallback((m: string) => setError(m), []);
  const onPdfInfo = useCallback((i: { page: number; pages: number; scale: number }) => setInfo(i), []);

  return (
    <div className="reader">
      <header className="reader-head" data-tauri-drag-region>
        <button className="btn subtle" onClick={onBack}>
          <ArrowLeft size={16} /> {t("reader.back")}
        </button>
        <h1 title={paper.title}>{paper.title || paper.id}</h1>
        <span className="spacer" />
        {info.pages > 0 && <span className="muted small">{t("reader.page", { page: info.page, pages: info.pages })}</span>}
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
              highlights={ann.highlights}
              activeId={activeId}
              zoom={zoom}
              scrollTarget={target}
              onCreateHighlight={addHighlight}
              onClickHighlight={(id) => {
                setActiveId(id);
                setTab("highlights");
                document.getElementById(`hl-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
              }}
              onInfo={onPdfInfo}
              onError={onPdfError}
            />
          )}
          {!data && !error && <div className="pdf-loading muted">{t("common.loading")}</div>}
        </div>
        <PaneResizer id="reader-side" target="next" min={240} max={720} />
        <aside className="reader-side">
          <div className="seg small tabs">
            <button className={tab === "highlights" ? "on" : ""} onClick={() => setTab("highlights")}>
              <Highlighter size={13} /> {t("reader.highlights")} {ann.highlights.length > 0 && <em>{ann.highlights.length}</em>}
            </button>
            <button className={tab === "notes" ? "on" : ""} onClick={() => setTab("notes")}>
              <NotebookPen size={13} /> {t("reader.notes")}
            </button>
            <button className={tab === "info" ? "on" : ""} onClick={() => setTab("info")}>
              <Info size={13} /> {t("reader.info")}
            </button>
            <button className={tab === "ai" ? "on" : ""} onClick={() => setTab("ai")}>
              <Sparkles size={13} /> AI
            </button>
          </div>

          {tab === "highlights" && (
            <div className="hl-list">
              {sorted.length === 0 && <div className="hint-card static">{t("reader.highlightHint")}</div>}
              {sorted.map((h) => (
                <div id={`hl-${h.id}`} key={h.id} className={`hl-item ${h.id === activeId ? "active" : ""}`} style={{ borderLeftColor: h.color }}>
                  <button className="hl-text" onClick={() => jumpTo(h)}>
                    <span className="hl-page">p.{h.page}</span> {h.text}
                  </button>
                  <textarea
                    className="hl-note"
                    rows={h.note ? 2 : 1}
                    placeholder={t("reader.addNote")}
                    defaultValue={h.note}
                    onFocus={() => setActiveId(h.id)}
                    onBlur={(e) => e.target.value !== h.note && patchHighlight(h.id, { note: e.target.value })}
                  />
                  <div className="hl-tools">
                    {HIGHLIGHT_COLORS.map((c) => (
                      <button
                        key={c}
                        className={`hl-dot ${h.color === c ? "on" : ""}`}
                        style={{ background: c }}
                        onClick={() => patchHighlight(h.id, { color: c })}
                      />
                    ))}
                    <span className="spacer" />
                    <button className="icon-btn" title={t("reader.quoteToNotes")} onClick={() => quoteToNotes(h)}>
                      <Quote size={14} />
                    </button>
                    <button
                      className="icon-btn danger"
                      title={t("common.delete")}
                      onClick={() => updateAnn({ highlights: ann.highlights.filter((x) => x.id !== h.id) })}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === "notes" && (
            <div className="reader-notes">
              <span className={`save-status ${notes.status}`}>{statusLabel(notes.status, notes.doc?.exists ?? false, t)}</span>
              {notes.doc && (
                <MarkdownEditor
                  docKey={`${notes.doc.key}#${notes.doc.rev}`}
                  value={notes.doc.content}
                  onChange={notes.onChange}
                  placeholder={t("reader.notesPlaceholder")}
                  className="compact"
                  zoomKey="reader"
                  assetBase={dataDir ? dataPath(dataDir, `library/${paper.id}`) : undefined}
                  attachDir={`library/${paper.id}/assets`}
                  onLink={openKeroHref}
                />
              )}
            </div>
          )}

          {tab === "ai" && (
            <div className="reader-ai">
              <ChatBox
                tools={false}
                disabledReason={aiReady ? (data ? null : t("common.loading")) : t("ai.needKey")}
                onOpenSettings={onOpenSettings}
                suggestions={[t("ai.paper.summary"), t("ai.paper.contrib"), t("ai.paper.method"), t("ai.paper.questions")]}
                context={async () => {
                  let full = "";
                  if (data) {
                    const doc = await openPdf(data);
                    full = await pagesText(doc, doc.numPages);
                    void doc.destroy();
                  }
                  const hl = ann.highlights.map((h) => `- p.${h.page}: "${h.text}"${h.note ? ` (note: ${h.note})` : ""}`).join("\n");
                  return [
                    `Paper: ${paper.title}`,
                    `Authors: ${paper.authors.join(", ")}`,
                    `Venue/year: ${paper.venue} ${paper.year ?? ""}`,
                    `Abstract: ${paper.abstract}`,
                    hl ? `The user's highlights:\n${hl}` : "",
                    notes.current.current.trim() ? `The user's notes:\n${notes.current.current}` : "",
                    `Full text (may be truncated):\n${full.slice(0, 60000)}`,
                  ]
                    .filter(Boolean)
                    .join("\n\n");
                }}
              />
            </div>
          )}

          {tab === "info" && (
            <div className="reader-info">
              <PaperDetails paper={paper} collections={collections} onChange={onChange} onDeleted={onDeleted} />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
