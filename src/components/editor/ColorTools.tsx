// Colour controls for the note editor: the toolbar's "A" (text colour + highlight palette), the
// highlighter (last highlight, on / off) and a small menu over selected text.
import { useEffect, useRef, useState } from "react";
import { BubbleMenu, type Editor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { Baseline, Bold, Highlighter, Italic, Strikethrough, Code } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { DEFAULT_HIGHLIGHT, HIGHLIGHTS, lastColor, setLastColor, TEXT_COLORS } from "./color";

function applyText(editor: Editor, hex: string | null) {
  const c = editor.chain().focus();
  if (hex) {
    c.setMark("textColor", { color: hex }).run();
    setLastColor("tc", hex);
  } else c.unsetMark("textColor").run();
}

function applyHighlight(editor: Editor, hex: string | null) {
  const c = editor.chain().focus();
  if (hex) {
    c.setMark("highlight", { color: hex }).run();
    setLastColor("hl", hex);
  } else c.unsetMark("highlight").run();
}

/** Text colours and highlights, as two rows of swatches. */
export function ColorPalette({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const { t } = useI18n();
  const curText = (editor.getAttributes("textColor").color as string | undefined)?.toUpperCase() ?? null;
  const curHl = editor.isActive("highlight") ? ((editor.getAttributes("highlight").color as string | undefined)?.toUpperCase() ?? DEFAULT_HIGHLIGHT) : null;
  const name = (id: string) => t(`color.${id}` as TKey);
  return (
    <div className="color-pal" onMouseDown={(e) => e.preventDefault()}>
      <div className="color-pal-label">{t("color.text")}</div>
      <div className="color-pal-row">
        <button type="button" className={`color-sw text ${curText ? "" : "on"}`} title={t("color.default")} onClick={() => (applyText(editor, null), onDone())}>
          A
        </button>
        {TEXT_COLORS.map((c) => (
          <button
            type="button"
            key={c.id}
            className={`color-sw text tc-${c.id} ${curText === c.hex.toUpperCase() ? "on" : ""}`}
            title={name(c.id)}
            onClick={() => (applyText(editor, c.hex), onDone())}
          >
            A
          </button>
        ))}
      </div>
      <div className="color-pal-label">{t("color.bg")}</div>
      <div className="color-pal-row">
        <button type="button" className={`color-sw bg none ${curHl ? "" : "on"}`} title={t("color.none")} onClick={() => (applyHighlight(editor, null), onDone())} />
        {HIGHLIGHTS.map((c) => (
          <button
            type="button"
            key={c.id}
            className={`color-sw bg hl-${c.id} ${curHl === c.hex.toUpperCase() ? "on" : ""}`}
            title={name(c.id)}
            onClick={() => (applyHighlight(editor, c.hex), onDone())}
          />
        ))}
      </div>
    </div>
  );
}

/** Toolbar: "A" with the palette, and the highlighter. */
export function ColorButtons({ editor }: { editor: Editor }) {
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
  const cur = (editor.getAttributes("textColor").color as string | undefined) ?? lastColor("tc");
  const hl = lastColor("hl") ?? DEFAULT_HIGHLIGHT;
  return (
    <>
      <div className="color-btn" ref={ref}>
        <button
          type="button"
          className={`tb-btn ${editor.isActive("textColor") ? "active" : ""}`}
          title={t("color.title")}
          onMouseDown={(e) => {
            e.preventDefault();
            setOpen((o) => !o);
          }}
        >
          <Baseline size={16} />
          <span className="color-btn-bar" style={{ background: cur ?? "currentColor" }} />
        </button>
        {open && (
          <div className="popover color-pop">
            <ColorPalette editor={editor} onDone={() => setOpen(false)} />
          </div>
        )}
      </div>
      <button
        type="button"
        className={`tb-btn ${editor.isActive("highlight") ? "active" : ""}`}
        title={t("color.highlight")}
        onMouseDown={(e) => {
          e.preventDefault();
          if (editor.isActive("highlight")) applyHighlight(editor, null);
          else applyHighlight(editor, hl);
        }}
      >
        <Highlighter size={16} />
      </button>
    </>
  );
}

/** A small menu over selected text: bold, italic, strike, code, colour. */
export function SelectionMenu({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const [pal, setPal] = useState(false);
  const btn = (label: string, active: boolean, run: () => void, icon: React.ReactNode) => (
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
  return (
    <BubbleMenu
      editor={editor}
      tippyOptions={{ duration: 100, placement: "top", onHidden: () => setPal(false) }}
      shouldShow={({ editor: ed, state }) => {
        const sel = state.selection;
        if (!ed.isEditable || sel.empty || !(sel instanceof TextSelection)) return false;
        if (ed.isActive("codeBlock") || ed.isActive("inlineMath") || ed.isActive("blockMath")) return false;
        return state.doc.textBetween(sel.from, sel.to, " ").trim().length > 0;
      }}
    >
      <div className="sel-menu">
        <div className="sel-menu-row">
          {btn(t("editor.bold"), editor.isActive("bold"), () => c().toggleBold().run(), <Bold size={15} />)}
          {btn(t("editor.italic"), editor.isActive("italic"), () => c().toggleItalic().run(), <Italic size={15} />)}
          {btn(t("editor.strike"), editor.isActive("strike"), () => c().toggleStrike().run(), <Strikethrough size={15} />)}
          {btn(t("editor.code"), editor.isActive("code"), () => c().toggleCode().run(), <Code size={15} />)}
          <span className="tb-sep" />
          {btn(t("color.title"), pal || editor.isActive("textColor"), () => setPal((p) => !p), <Baseline size={15} />)}
          {btn(
            t("color.highlight"),
            editor.isActive("highlight"),
            () => applyHighlight(editor, editor.isActive("highlight") ? null : (lastColor("hl") ?? DEFAULT_HIGHLIGHT)),
            <Highlighter size={15} />,
          )}
        </div>
        {pal && <ColorPalette editor={editor} onDone={() => setPal(false)} />}
      </div>
    </BubbleMenu>
  );
}
