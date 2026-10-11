import { useEffect, useRef, type ReactNode } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Link from "@tiptap/extension-link";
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

interface Props {
  /** Changing this resets the editor content to `value`. */
  docKey: string;
  value: string;
  onChange?: (markdown: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  toolbar?: boolean;
  className?: string;
}

export function MarkdownEditor({ docKey, value, onChange, readOnly, placeholder, toolbar = true, className }: Props) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // Only report real user edits: loading content (and plugins that normalise
  // it right after) must not count as a change, or every opened day would be
  // saved to disk.
  const suppress = useRef(true);
  const baseline = useRef<string | null>(null);
  const touched = useRef(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Placeholder.configure({ placeholder: placeholder ?? "开始记录…" }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Link.configure({ openOnClick: false, autolink: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Markdown.configure({ html: false, tightLists: true, linkify: true, breaks: false, transformPastedText: true }),
    ],
    content: prepare(value),
    editable: !readOnly,
    onCreate: ({ editor }) => {
      baseline.current = getMarkdown(editor);
      suppress.current = false;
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
      {toolbar && !readOnly && editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} className="md-content" />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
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
      {btn("标题 1", editor.isActive("heading", { level: 1 }), () => c().toggleHeading({ level: 1 }).run(), <Heading1 size={s} />)}
      {btn("标题 2", editor.isActive("heading", { level: 2 }), () => c().toggleHeading({ level: 2 }).run(), <Heading2 size={s} />)}
      {btn("标题 3", editor.isActive("heading", { level: 3 }), () => c().toggleHeading({ level: 3 }).run(), <Heading3 size={s} />)}
      <span className="tb-sep" />
      {btn("加粗 ⌘B", editor.isActive("bold"), () => c().toggleBold().run(), <Bold size={s} />)}
      {btn("斜体 ⌘I", editor.isActive("italic"), () => c().toggleItalic().run(), <Italic size={s} />)}
      {btn("删除线", editor.isActive("strike"), () => c().toggleStrike().run(), <Strikethrough size={s} />)}
      {btn("行内代码", editor.isActive("code"), () => c().toggleCode().run(), <Code size={s} />)}
      <span className="tb-sep" />
      {btn("无序列表", editor.isActive("bulletList"), () => c().toggleBulletList().run(), <List size={s} />)}
      {btn("有序列表", editor.isActive("orderedList"), () => c().toggleOrderedList().run(), <ListOrdered size={s} />)}
      {btn("待办", editor.isActive("taskList"), () => c().toggleTaskList().run(), <ListChecks size={s} />)}
      {btn("引用", editor.isActive("blockquote"), () => c().toggleBlockquote().run(), <Quote size={s} />)}
      {btn("代码块", editor.isActive("codeBlock"), () => c().toggleCodeBlock().run(), <SquareCode size={s} />)}
      {btn("分隔线", false, () => c().setHorizontalRule().run(), <Minus size={s} />)}
      {btn(
        "插入表格",
        editor.isActive("table"),
        () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
        <TableIcon size={s} />,
      )}
    </div>
  );
}
