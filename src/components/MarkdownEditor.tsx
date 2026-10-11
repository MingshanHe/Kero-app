import { useEffect, useRef, type ReactNode } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import { api } from "../lib/api";
import Table from "@tiptap/extension-table";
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
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Strikethrough,
  Table as TableIcon,
  SquareCode,
} from "lucide-react";
import { useI18n } from "../i18n";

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
}: Props) {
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

  const insertImages = (files: File[]) => {
    const save = imageRef.current;
    if (!save) return false;
    for (const f of files) {
      void save(f, f.name || "image.png").then((rel) => {
        if (rel) editorRef.current?.chain().focus().setImage({ src: rel }).run();
      });
    }
    return true;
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
      Image.extend({
        // Keep the relative path in the document; show it through the asset protocol.
        renderHTML({ HTMLAttributes }) {
          return ["img", { ...HTMLAttributes, src: resolveAsset(String(HTMLAttributes.src ?? ""), baseRef.current) }];
        },
      }).configure({ inline: false, allowBase64: false }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Markdown.configure({ html: false, tightLists: true, linkify: true, breaks: false, transformPastedText: true }),
    ],
    content: prepare(value),
    editable: !readOnly,
    editorProps: {
      handlePaste: (_view, event) => {
        const files = Array.from<File>((event as ClipboardEvent).clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length || !imageRef.current) return false;
        event.preventDefault();
        return insertImages(files);
      },
      handleDrop: (_view, event) => {
        const files = Array.from<File>((event as DragEvent).dataTransfer?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length || !imageRef.current) return false;
        event.preventDefault();
        return insertImages(files);
      },
      handleClick: (_view, _pos, event) => {
        const a = (event.target as HTMLElement | null)?.closest?.("a");
        const href = a?.getAttribute("href") ?? "";
        if (!href || !linkRef.current) return false;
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

  return (
    <div className={`md-editor ${readOnly ? "readonly" : ""} ${className ?? ""}`}>
      {toolbar && !readOnly && editor && <Toolbar editor={editor} extra={extraToolbar} />}
      <EditorContent editor={editor} className="md-content" />
    </div>
  );
}

function Toolbar({ editor, extra }: { editor: Editor; extra?: ReactNode }) {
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
      <span className="tb-sep" />
      {btn(t("editor.bullet"), editor.isActive("bulletList"), () => c().toggleBulletList().run(), <List size={s} />)}
      {btn(t("editor.ordered"), editor.isActive("orderedList"), () => c().toggleOrderedList().run(), <ListOrdered size={s} />)}
      {btn(t("editor.task"), editor.isActive("taskList"), () => c().toggleTaskList().run(), <ListChecks size={s} />)}
      {btn(t("editor.quote"), editor.isActive("blockquote"), () => c().toggleBlockquote().run(), <Quote size={s} />)}
      {btn(t("editor.codeBlock"), editor.isActive("codeBlock"), () => c().toggleCodeBlock().run(), <SquareCode size={s} />)}
      {btn(t("editor.hr"), false, () => c().setHorizontalRule().run(), <Minus size={s} />)}
      {btn(
        t("editor.table"),
        editor.isActive("table"),
        () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
        <TableIcon size={s} />,
      )}
      {extra && <span className="tb-sep" />}
      {extra}
    </div>
  );
}
