import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Table as TableIcon } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";

type Action = { key: TKey; run: (e: Editor) => boolean; danger?: boolean; sep?: boolean };

export const TABLE_ACTIONS: Action[] = [
  { key: "table.rowAbove", run: (e) => e.chain().focus().addRowBefore().run() },
  { key: "table.rowBelow", run: (e) => e.chain().focus().addRowAfter().run() },
  { key: "table.colLeft", run: (e) => e.chain().focus().addColumnBefore().run(), sep: true },
  { key: "table.colRight", run: (e) => e.chain().focus().addColumnAfter().run() },
  { key: "table.deleteRow", run: (e) => e.chain().focus().deleteRow().run(), sep: true },
  { key: "table.deleteCol", run: (e) => e.chain().focus().deleteColumn().run() },
  { key: "table.toggleHeader", run: (e) => e.chain().focus().toggleHeaderRow().run(), sep: true },
  { key: "table.delete", run: (e) => e.chain().focus().deleteTable().run(), danger: true, sep: true },
];

/** The toolbar's table button: pick a size from a grid (like Word). */
export function TableInsertButton({ editor, title }: { editor: Editor; title: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<[number, number]>([3, 3]);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const R = 8;
  const C = 8;
  return (
    <span className="tb-pop-wrap" ref={ref}>
      <button
        type="button"
        title={title}
        className={`tb-btn ${editor.isActive("table") ? "active" : ""}`}
        onMouseDown={(e) => {
          e.preventDefault();
          setOpen((o) => !o);
        }}
      >
        <TableIcon size={16} />
      </button>
      {open && (
        <div className="tb-pop table-grid-pop" onMouseDown={(e) => e.preventDefault()}>
          <div className="table-grid" onMouseLeave={() => setHover([3, 3])}>
            {Array.from({ length: R }, (_, r) =>
              Array.from({ length: C }, (_, c) => (
                <i
                  key={`${r}-${c}`}
                  className={r < hover[0] && c < hover[1] ? "on" : ""}
                  onMouseEnter={() => setHover([r + 1, c + 1])}
                  onMouseDown={() => {
                    editor.chain().focus().insertTable({ rows: r + 1, cols: c + 1, withHeaderRow: true }).run();
                    setOpen(false);
                  }}
                />
              )),
            )}
          </div>
          <div className="muted small">{t("table.size", { r: hover[0], c: hover[1] })}</div>
        </div>
      )}
    </span>
  );
}

/** Row / column buttons shown in the toolbar while the cursor is in a table. */
export function TableActions({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const quick = (key: TKey, label: string, run: (e: Editor) => boolean) => (
    <button
      type="button"
      className="tb-btn tb-text"
      title={t(key)}
      onMouseDown={(e) => {
        e.preventDefault();
        run(editor);
      }}
    >
      {label}
    </button>
  );
  return (
    <span className="tb-pop-wrap table-tools" ref={ref}>
      {quick("table.rowBelow", t("table.addRowShort"), (e) => e.chain().focus().addRowAfter().run())}
      {quick("table.colRight", t("table.addColShort"), (e) => e.chain().focus().addColumnAfter().run())}
      <button
        type="button"
        className="tb-btn tb-text"
        title={t("table.more")}
        onMouseDown={(e) => {
          e.preventDefault();
          setOpen((o) => !o);
        }}
      >
        {t("table.menu")} ▾
      </button>
      {open && (
        <div className="tb-pop table-menu" onMouseDown={(e) => e.preventDefault()}>
          <TableMenuItems editor={editor} onDone={() => setOpen(false)} />
        </div>
      )}
    </span>
  );
}

export function TableMenuItems({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const { t } = useI18n();
  return (
    <>
      {TABLE_ACTIONS.map((a) => (
        <div key={a.key}>
          {a.sep && <div className="menu-sep" />}
          <button
            type="button"
            className={`menu-item ${a.danger ? "danger" : ""}`}
            onMouseDown={(e) => {
              e.preventDefault();
              a.run(editor);
              onDone();
            }}
          >
            {t(a.key)}
          </button>
        </div>
      ))}
    </>
  );
}
