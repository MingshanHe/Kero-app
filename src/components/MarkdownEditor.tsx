import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Link from "@tiptap/extension-link";
import { api, errorText } from "../lib/api";
import { assetKind as assetKindOf, importBlob, importPath, isLocalHref, linkLabel, resolveLocal, type SavedAsset } from "../lib/attachments";
import { KeroImage } from "./editor/image";
import { insertRow, joinSideBySide, KeroTable, MediaItem, MediaRow } from "./editor/media";
import { BlockMath, InlineMath, insertMath } from "./editor/math";
import { Highlight, TextColor } from "./editor/color";
import { ColorButtons, SelectionMenu } from "./editor/ColorTools";
import { TableActions, TableInsertButton, TableMenuItems } from "./editor/TableTools";
import { registerDropTarget } from "../lib/fileDrop";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import { Markdown } from "tiptap-markdown";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Columns2,
  Italic,
  Paperclip,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Strikethrough,
  Sigma,
  SquareCode,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useI18n } from "../i18n";
import { clampZoom, stepZoom, useEditorZoom, zoomLabel, ZOOM_LEVELS } from "../lib/editorZoom";

const ZWSP = "\u200b";

/**
 * markdown-it only recognises "- [ ] " as a task when text follows it, so
 * empty template tasks would show up as literal "[ ]". Give them an
 * invisible placeholder, which getMarkdown() strips again.
 */
function prepare(md: string): string {
  return md.replace(/^(\s*[-*+] \[[ xX]\])[ \t]*$/gm, `$1 ${ZWSP}`);
}

export function getMarkdown(editor: Editor): string {
  // tiptap-markdown stores its serializer on editor.storage.markdown
  const md = (editor.storage as Record<string, { getMarkdown: () => string }>).markdown.getMarkdown();
  return md.split(ZWSP).join("");
}

export type TriggerKind = "paper" | "link" | "slash";

export interface TriggerContext {
  editor: Editor;
  /** Document range of the typed trigger ("@", "[[" or "/"). */
  from: number;
  to: number;
  /** Screen position of the caret, for placing a picker. */
  left: number;
  top: number;
  bottom: number;
}

interface Props {
  /** Changing this resets the editor content to `value`. */
  docKey: string;
  value: string;
  onChange?: (markdown: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  toolbar?: boolean;
  className?: string;
  /** Absolute folder that relative image paths ("assets/x.png") are relative to. */
  assetBase?: string;
  /** Store a pasted / dropped image; returns its relative path. */
  onImageFile?: (file: Blob, name: string) => Promise<string | null>;
  /** kero:// links (and ⌘/Ctrl-clicked web links). */
  onLink?: (href: string) => void;
  /** "@" (paper), "[[" (link) or "/" at the start of a line (commands). */
  onTrigger?: (kind: TriggerKind, ctx: TriggerContext) => void;
  onReady?: (editor: Editor) => void;
  /** Extra toolbar buttons. */
  extraToolbar?: ReactNode;
  /**
   * Data-folder relative asset folder ("journal/2026/10/assets"). Turns on
   * inserting images, video, audio and other files (paste, drag from Finder /
   * Explorer, toolbar). Needs `assetBase` (the folder the note is in).
   */
  attachDir?: string;
  /** Which insert buttons the toolbar shows when attachDir is set (default: image + file). */
  mediaButtons?: "all" | "attach" | "none";
  /**
   * Turns on browser-like zoom (⌘/Ctrl + = / - / 0, Ctrl + wheel, pinch). Editors with the same
   * key share one level ("journal", "notebook"…), kept on this computer.
   */
  zoomKey?: string;
}

const ABSOLUTE = /^(https?:|data:|blob:|asset:|tauri:|file:)/i;

/** Turn "assets/x.png" into a URL the web view can load. */
export function resolveAsset(src: string, base?: string): string {
  if (!src || ABSOLUTE.test(src) || !base) return src;
  const win = base.includes("\\");
  const sep = win ? "\\" : "/";
  const rel = win ? src.replace(/\//g, "\\") : src;
  return api.fileUrl(`${base.replace(/[\\/]+$/, "")}${sep}${rel}`);
}

export function MarkdownEditor({
  docKey,
  value,
  onChange,
  readOnly,
  placeholder,
  toolbar = true,
  className,
  assetBase,
  onImageFile,
  onLink,
  onTrigger,
  onReady,
  extraToolbar,
  attachDir,
  mediaButtons = "all",
  zoomKey,
}: Props) {
  const { t } = useI18n();
  const attachRef = useRef(attachDir);
  attachRef.current = readOnly ? undefined : attachDir;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(id);
  }, [notice]);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const baseRef = useRef(assetBase);
  baseRef.current = assetBase;
  const imageRef = useRef(onImageFile);
  imageRef.current = onImageFile;
  const linkRef = useRef(onLink);
  linkRef.current = onLink;
  const triggerRef = useRef(onTrigger);
  triggerRef.current = onTrigger;
  const editorRef = useRef<Editor | null>(null);
  const [tableMenu, setTableMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!tableMenu) return;
    const close = () => setTableMenu(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("blur", close);
    };
  }, [tableMenu]);

  // ---------------------------------------------------------------- zoom
  const zoom = useEditorZoom(zoomKey);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [zoomFlash, setZoomFlash] = useState(0);
  const hovered = useRef(false);
  const applyZoom = useCallback(
    (z: number) => {
      if (!zoomKey) return;
      zoomRef.current.set({ zoom: clampZoom(z) });
      setZoomFlash(Date.now());
    },
    [zoomKey],
  );
  useEffect(() => {
    if (!zoomFlash) return;
    const id = window.setTimeout(() => setZoomFlash(0), 1600);
    return () => window.clearTimeout(id);
  }, [zoomFlash]);
  // The page around some editors has its own maximum width: let it grow with the zoom too.
  useEffect(() => {
    const scope = zoomKey ? wrapRef.current?.parentElement?.closest<HTMLElement>(".page-editor, .doc-pane") : null;
    if (!scope) return;
    scope.style.setProperty("--md-zoom", String(zoom.zoom));
    scope.classList.toggle("md-wide", zoom.wide);
    return () => {
      scope.style.removeProperty("--md-zoom");
      scope.classList.remove("md-wide");
    };
  }, [zoomKey, zoom.zoom, zoom.wide]);
  useEffect(() => {
    const el = wrapRef.current;
    if (!zoomKey || !el) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const a = document.activeElement;
      const inside = !!a && el.contains(a);
      const idle = !a || a === document.body;
      if (!inside && !(hovered.current && idle)) return;
      const z = zoomRef.current.zoom;
      let next: number | null = null;
      // "+" is Shift + "=" on US keyboards and Shift + ";" on Japanese ones (Chrome takes both).
      if (e.key === "=" || e.key === "+" || e.key === ";" || e.code === "NumpadAdd") next = stepZoom(z, 1);
      else if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") next = stepZoom(z, -1);
      else if (e.key === "0" || e.code === "Digit0" || e.code === "Numpad0") next = 1;
      if (next === null) return;
      e.preventDefault();
      e.stopPropagation();
      applyZoom(next);
    };
    let gesture = false;
    let base = 1;
    const onWheel = (e: WheelEvent) => {
      // Ctrl + wheel, and a trackpad pinch in Chromium (WebView2), which arrives as Ctrl + wheel.
      if (!e.ctrlKey || gesture) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      const z = zoomRef.current.zoom;
      // A mouse-wheel notch moves one level; a pinch sends many small deltas: follow it smoothly.
      applyZoom(Math.abs(dy) >= 50 ? stepZoom(z, dy < 0 ? 1 : -1) : z * Math.exp(-dy / 120));
    };
    // A pinch in WebKit (macOS) comes as gesture events.
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gesture = true;
      base = zoomRef.current.zoom;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const scale = (e as unknown as { scale?: number }).scale ?? 1;
      applyZoom(base * scale);
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      gesture = false;
    };
    const enter = () => (hovered.current = true);
    const leave = () => (hovered.current = false);
    window.addEventListener("keydown", onKey, true);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart);
    el.addEventListener("gesturechange", onGestureChange);
    el.addEventListener("gestureend", onGestureEnd);
    el.addEventListener("mouseenter", enter);
    el.addEventListener("mouseleave", leave);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
      el.removeEventListener("gestureend", onGestureEnd);
      el.removeEventListener("mouseenter", enter);
      el.removeEventListener("mouseleave", leave);
    };
  }, [zoomKey, applyZoom]);

  const insertImages = (files: File[]) => {
    const save = imageRef.current;
    if (!save) return false;
    // One after another (several big photos at once used to pile up in memory), in order.
    void (async () => {
      for (const f of files) {
        try {
          const rel = await save(f, f.name || "image.png");
          if (rel) editorRef.current?.chain().focus().setImage({ src: rel }).run();
        } catch {
          /* the save shows its own error */
        }
      }
    })();
    return true;
  };

  /** Put a saved file into the document: media as an embed, anything else as a 📎 link. */
  const insertAsset = (a: SavedAsset, at?: number) => {
    const ed = editorRef.current;
    if (!ed) return;
    let chain = ed.chain().focus();
    if (at !== undefined) chain = chain.setTextSelection(at);
    if (a.kind === "file") {
      chain
        .insertContent([
          { type: "text", text: `📎 ${linkLabel(a.name)}`, marks: [{ type: "link", attrs: { href: a.rel } }] },
          { type: "text", text: " " },
        ])
        .run();
    } else {
      chain.setImage({ src: a.rel, alt: linkLabel(a.name) }).run();
    }
  };

  /** Copy files from disk (dragged in or picked) into the note's asset folder. */
  const importFiles = async (paths: string[], at?: number) => {
    const dir = attachRef.current;
    if (!dir || !paths.length) return;
    setNotice(t("editor.inserting", { n: paths.length }));
    const errors: string[] = [];
    let pos = at;
    for (const p of paths) {
      try {
        insertAsset(await importPath(dir, p), pos);
        pos = undefined; // the next ones go after the first
      } catch (e) {
        errors.push(errorText(e));
      }
    }
    setNotice(errors.length ? errors.join("\n") : null);
  };

  const importBlobs = async (files: File[]) => {
    const dir = attachRef.current;
    if (!dir) return;
    const errors: string[] = [];
    for (const f of files) {
      try {
        insertAsset(await importBlob(dir, f, f.name));
      } catch (e) {
        errors.push(errorText(e));
      }
    }
    if (errors.length) setNotice(errors.join("\n"));
  };
  // Only report real user edits: loading content (and plugins that normalise
  // it right after) must not count as a change, or every opened day would be
  // saved to disk.
  const suppress = useRef(true);
  const baseline = useRef<string | null>(null);
  const touched = useRef(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Placeholder.configure({ placeholder: placeholder ?? "" }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Link.configure({ openOnClick: false, autolink: true, protocols: ["kero"] }),
      KeroImage.configure({
        inline: false,
        allowBase64: false,
        // The document keeps the relative path ("assets/x.png"); the view shows it through the asset protocol.
        resolve: (src: string) => resolveAsset(src, baseRef.current),
        labels: () => ({ original: t("img.original"), center: t("img.center"), width: t("img.width"), sideBySide: t("img.sideBySide") }),
        join: joinSideBySide,
      }),
      MediaRow,
      MediaItem.configure({
        resolve: (src: string) => resolveAsset(src, baseRef.current),
        labels: () => ({ split: t("img.split"), equal: t("img.equal"), remove: t("common.delete") }),
      }),
      InlineMath,
      BlockMath,
      TextColor,
      Highlight,
      KeroTable.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Markdown.configure({ html: false, tightLists: true, linkify: true, breaks: false, transformPastedText: true }),
    ],
    content: prepare(value),
    editable: !readOnly,
    editorProps: {
      handlePaste: (_view, event) => {
        const files = Array.from<File>((event as ClipboardEvent).clipboardData?.files ?? []);
        if (!files.length) return false;
        const images = files.every((f) => f.type.startsWith("image/"));
        if (images && imageRef.current) {
          event.preventDefault();
          return insertImages(files);
        }
        if (!attachRef.current) return false;
        event.preventDefault();
        void importBlobs(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = Array.from<File>((event as DragEvent).dataTransfer?.files ?? []);
        if (!files.length) return false;
        const images = files.every((f) => f.type.startsWith("image/"));
        if (images && imageRef.current) {
          event.preventDefault();
          return insertImages(files);
        }
        if (!attachRef.current) return false;
        event.preventDefault();
        void importBlobs(files);
        return true;
      },
      handleClick: (_view, _pos, event) => {
        const a = (event.target as HTMLElement | null)?.closest?.("a");
        const href = a?.getAttribute("href") ?? "";
        if (!href) return false;
        // Attachments ("assets/report.pdf"): open with the default app; ⌥/Alt-click shows it in the folder.
        if (isLocalHref(href) && baseRef.current) {
          event.preventDefault();
          api.openDataFile(resolveLocal(baseRef.current, href), event.altKey).catch((e) => setNotice(errorText(e)));
          return true;
        }
        if (!linkRef.current) return false;
        if (href.startsWith("kero://") || event.metaKey || event.ctrlKey) {
          event.preventDefault();
          linkRef.current(href);
          return true;
        }
        return false;
      },
      handleTextInput: (view, from, _to, text) => {
        const cb = triggerRef.current;
        const ed = editorRef.current;
        if (!cb || !ed) return false;
        let kind: TriggerKind | null = null;
        let start = from;
        if (text === "@") kind = "paper";
        else if (text === "[" && from > 0 && view.state.doc.textBetween(from - 1, from) === "[") {
          kind = "link";
          start = from - 1;
        } else if (text === "/" && view.state.doc.resolve(from).parent.textContent === "") kind = "slash";
        if (!kind) return false;
        const k = kind;
        // Let the character be inserted first, then open the picker.
        window.setTimeout(() => {
          const c = view.coordsAtPos(Math.min(from + 1, view.state.doc.content.size));
          cb(k, { editor: ed, from: start, to: from + 1, left: c.left, top: c.top, bottom: c.bottom });
        }, 0);
        return false;
      },
    },
    onCreate: ({ editor }) => {
      editorRef.current = editor;
      baseline.current = getMarkdown(editor);
      suppress.current = false;
      onReady?.(editor);
    },
    onUpdate: ({ editor }) => {
      if (suppress.current) return;
      const md = getMarkdown(editor);
      if (!touched.current && md === baseline.current) return;
      touched.current = true;
      onChangeRef.current?.(md);
    },
  });

  // Load new content when the document changes (date switch, external reload).
  useEffect(() => {
    if (!editor) return;
    suppress.current = true;
    editor.commands.setContent(prepare(value), false);
    baseline.current = getMarkdown(editor);
    touched.current = false;
    suppress.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey, editor]);

  useEffect(() => {
    editor?.setEditable(!readOnly);
  }, [editor, readOnly]);

  // Files dragged in from Finder / Explorer land where the pointer is.
  const canAttach = !!attachDir && !readOnly && !!assetBase;
  useEffect(() => {
    const el = wrapRef.current;
    if (!canAttach || !el || !editor) return;
    return registerDropTarget(el, (paths, x, y) => {
      const at = editor.view.posAtCoords({ left: x, top: y })?.pos;
      void importFiles(paths, at);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAttach, editor]);

  const pickImages = useCallback(async () => {
    const paths = await api.pickImages(t("nb.pickImages"));
    await importFiles(paths);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);
  const pickFiles = useCallback(async () => {
    const paths = await api.pickFiles(t("editor.pickFiles"));
    await importFiles(paths);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);
  /** Several images / videos picked at once, put side by side in one row. */
  const pickRow = useCallback(async () => {
    const dir = attachRef.current;
    const ed = editorRef.current;
    if (!dir || !ed) return;
    const paths = (await api.pickFiles(t("img.pickRow"))).filter((p) => /^(image|video)$/.test(assetKindOf(p)));
    if (!paths.length) return;
    setNotice(t("editor.inserting", { n: paths.length }));
    const items: { src: string; alt: string }[] = [];
    const errors: string[] = [];
    for (const p of paths) {
      try {
        const a = await importPath(dir, p);
        items.push({ src: a.rel, alt: linkLabel(a.name) });
      } catch (e) {
        errors.push(errorText(e));
      }
    }
    insertRow(ed, items);
    setNotice(errors.length ? errors.join("\n") : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  const media =
    canAttach && mediaButtons !== "none" ? (
      <>
        {mediaButtons === "all" && (
          <button type="button" className="tb-btn" title={t("nb.cmd.image")} onMouseDown={(e) => (e.preventDefault(), void pickImages())}>
            <ImagePlus size={16} />
          </button>
        )}
        {mediaButtons === "all" && (
          <button type="button" className="tb-btn" title={t("img.pickRow")} onMouseDown={(e) => (e.preventDefault(), void pickRow())}>
            <Columns2 size={16} />
          </button>
        )}
        <button type="button" className="tb-btn" title={t("editor.attach")} onMouseDown={(e) => (e.preventDefault(), void pickFiles())}>
          <Paperclip size={16} />
        </button>
      </>
    ) : null;

  return (
    <div
      ref={wrapRef}
      className={`md-editor ${readOnly ? "readonly" : ""} ${zoomKey && zoom.wide ? "wide" : ""} ${className ?? ""}`}
      style={zoomKey ? ({ "--md-zoom": zoom.zoom } as CSSProperties) : undefined}
      onContextMenu={(e) => {
        // Right-click in a table: row / column actions.
        const cell = (e.target as HTMLElement).closest?.("td, th");
        if (!cell || readOnly || !editor) return;
        e.preventDefault();
        const pos = editor.view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos;
        if (pos !== undefined) editor.chain().focus().setTextSelection(pos).run();
        setTableMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {toolbar && !readOnly && editor && (
        <Toolbar
          editor={editor}
          zoom={zoomKey ? <ZoomControl zoom={zoom.zoom} wide={zoom.wide} onZoom={applyZoom} onWide={(wide) => zoom.set({ wide })} /> : undefined}
          extra={
            media || extraToolbar ? (
              <>
                {media}
                {extraToolbar}
              </>
            ) : undefined
          }
        />
      )}
      <EditorContent editor={editor} className="md-content" />
      {editor && !readOnly && <SelectionMenu editor={editor} />}
      {canAttach && <div className="md-drop-hint">{t("editor.dropHint")}</div>}
      {zoomKey && zoomFlash > 0 && (
        <div className="md-zoom-badge" onMouseDown={(e) => e.preventDefault()}>
          <span>{zoomLabel(zoom.zoom)}</span>
          {zoom.zoom !== 1 && (
            <button type="button" className="link" onClick={() => applyZoom(1)}>
              {t("zoom.reset")}
            </button>
          )}
        </div>
      )}
      {tableMenu && editor && (
        <div className="popover ctx-menu md-table-menu" style={{ left: tableMenu.x, top: tableMenu.y }} onMouseDown={(e) => e.stopPropagation()}>
          <TableMenuItems editor={editor} onDone={() => setTableMenu(null)} />
        </div>
      )}
      {notice && (
        <div className="md-notice pre" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
    </div>
  );
}

/** The toolbar's zoom button: current level; opens − / + , the levels, reset and full width. */
function ZoomControl({ zoom, wide, onZoom, onWide }: { zoom: number; wide: boolean; onZoom: (z: number) => void; onWide: (wide: boolean) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const changed = zoom !== 1 || wide;
  return (
    <div className="md-zoom" ref={ref}>
      <button
        type="button"
        className={`tb-btn md-zoom-btn ${changed ? "active" : ""}`}
        title={t("zoom.title")}
        onMouseDown={(e) => {
          e.preventDefault();
          setOpen((o) => !o);
        }}
      >
        {zoomLabel(zoom)}
      </button>
      {open && (
        <div className="popover md-zoom-pop" onMouseDown={(e) => e.preventDefault()}>
          <div className="md-zoom-row">
            <button type="button" className="icon-btn" title={t("zoom.out")} onClick={() => onZoom(stepZoom(zoom, -1))}>
              <ZoomOut size={15} />
            </button>
            <span className="md-zoom-val">{zoomLabel(zoom)}</span>
            <button type="button" className="icon-btn" title={t("zoom.in")} onClick={() => onZoom(stepZoom(zoom, 1))}>
              <ZoomIn size={15} />
            </button>
            <button type="button" className="btn small ghost" disabled={zoom === 1} onClick={() => onZoom(1)}>
              {t("zoom.reset")}
            </button>
          </div>
          <div className="md-zoom-levels">
            {ZOOM_LEVELS.map((l) => (
              <button type="button" key={l} className={Math.abs(l - zoom) < 0.005 ? "on" : ""} onClick={() => onZoom(l)}>
                {zoomLabel(l)}
              </button>
            ))}
          </div>
          <label className="md-zoom-wide">
            <input type="checkbox" checked={wide} onChange={(e) => onWide(e.target.checked)} />
            {t("zoom.wide")}
          </label>
          <p className="muted small">{t("zoom.hint")}</p>
        </div>
      )}
    </div>
  );
}

function Toolbar({ editor, extra, zoom }: { editor: Editor; extra?: ReactNode; zoom?: ReactNode }) {
  const { t } = useI18n();
  const btn = (label: string, active: boolean, run: () => void, icon: ReactNode) => (
    <button
      type="button"
      title={label}
      className={`tb-btn ${active ? "active" : ""}`}
      onMouseDown={(e) => {
        e.preventDefault();
        run();
      }}
    >
      {icon}
    </button>
  );
  const c = () => editor.chain().focus();
  const s = 16;
  return (
    <div className="md-toolbar">
      {btn(t("editor.h1"), editor.isActive("heading", { level: 1 }), () => c().toggleHeading({ level: 1 }).run(), <Heading1 size={s} />)}
      {btn(t("editor.h2"), editor.isActive("heading", { level: 2 }), () => c().toggleHeading({ level: 2 }).run(), <Heading2 size={s} />)}
      {btn(t("editor.h3"), editor.isActive("heading", { level: 3 }), () => c().toggleHeading({ level: 3 }).run(), <Heading3 size={s} />)}
      <span className="tb-sep" />
      {btn(t("editor.bold"), editor.isActive("bold"), () => c().toggleBold().run(), <Bold size={s} />)}
      {btn(t("editor.italic"), editor.isActive("italic"), () => c().toggleItalic().run(), <Italic size={s} />)}
      {btn(t("editor.strike"), editor.isActive("strike"), () => c().toggleStrike().run(), <Strikethrough size={s} />)}
      {btn(t("editor.code"), editor.isActive("code"), () => c().toggleCode().run(), <Code size={s} />)}
      <ColorButtons editor={editor} />
      <span className="tb-sep" />
      {btn(t("editor.bullet"), editor.isActive("bulletList"), () => c().toggleBulletList().run(), <List size={s} />)}
      {btn(t("editor.ordered"), editor.isActive("orderedList"), () => c().toggleOrderedList().run(), <ListOrdered size={s} />)}
      {btn(t("editor.task"), editor.isActive("taskList"), () => c().toggleTaskList().run(), <ListChecks size={s} />)}
      {btn(t("editor.quote"), editor.isActive("blockquote"), () => c().toggleBlockquote().run(), <Quote size={s} />)}
      {btn(t("editor.codeBlock"), editor.isActive("codeBlock"), () => c().toggleCodeBlock().run(), <SquareCode size={s} />)}
      {btn(t("editor.hr"), false, () => c().setHorizontalRule().run(), <Minus size={s} />)}
      <TableInsertButton editor={editor} title={t("editor.table")} />
      {btn(t("math.inline"), editor.isActive("inlineMath"), () => insertMath(editor, false), <Sigma size={s} />)}
      {btn(t("math.block"), editor.isActive("blockMath"), () => insertMath(editor, true), <span className="tb-tex">$$</span>)}
      {editor.isActive("table") && (
        <>
          <span className="tb-sep" />
          <TableActions editor={editor} />
        </>
      )}
      {extra && <span className="tb-sep" />}
      {extra}
      {zoom && <span className="tb-grow" />}
      {zoom}
    </div>
  );
}
