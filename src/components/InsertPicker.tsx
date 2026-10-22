import { useEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type ReactNode } from "react";
import {
  BookOpen,
  Calculator,
  CalendarDays,
  CheckSquare,
  Code2,
  FileText,
  FlaskConical,
  Heading1,
  Heading2,
  Highlighter,
  ImagePlus,
  KanbanSquare,
  Lightbulb,
  Link2,
  ListChecks,
  MessageSquareQuote,
  Sparkles,
  Table as TableIcon,
} from "lucide-react";
import { api } from "../lib/api";
import type { Card, Highlight, Idea, NotePage, PaperMeta } from "../lib/types";
import { currentVersion, manuscriptLink, type Manuscript } from "../lib/manuscripts";
import { useI18n, type TKey } from "../i18n";
import { DateField } from "./DateField";

export type SlashCommand =
  | "h1"
  | "h2"
  | "todo"
  | "table"
  | "callout"
  | "code"
  | "math"
  | "image"
  | "paper"
  | "link"
  | "params"
  | "ai";

export interface LinkChoice {
  label: string;
  href: string;
}

interface Props {
  mode: "paper" | "link" | "slash";
  left: number;
  top: number;
  papers: PaperMeta[];
  pages?: NotePage[];
  projectId?: string;
  cards?: Card[];
  ideas?: Idea[];
  /** The project's own papers (and their versions). */
  manuscripts?: Manuscript[];
  onPaper: (paper: PaperMeta, highlight?: Highlight) => void;
  onLink: (choice: LinkChoice) => void;
  onSlash: (cmd: SlashCommand) => void;
  onClose: () => void;
}

const SLASH: { id: SlashCommand; label: TKey; icon: ReactNode }[] = [
  { id: "h1", label: "nb.cmd.h1", icon: <Heading1 size={15} /> },
  { id: "h2", label: "nb.cmd.h2", icon: <Heading2 size={15} /> },
  { id: "todo", label: "nb.cmd.todo", icon: <ListChecks size={15} /> },
  { id: "table", label: "nb.cmd.table", icon: <TableIcon size={15} /> },
  { id: "callout", label: "nb.cmd.callout", icon: <MessageSquareQuote size={15} /> },
  { id: "code", label: "nb.cmd.code", icon: <Code2 size={15} /> },
  { id: "math", label: "nb.cmd.math", icon: <Calculator size={15} /> },
  { id: "image", label: "nb.cmd.image", icon: <ImagePlus size={15} /> },
  { id: "paper", label: "nb.cmd.paper", icon: <BookOpen size={15} /> },
  { id: "link", label: "nb.cmd.link", icon: <Link2 size={15} /> },
  { id: "params", label: "nb.cmd.params", icon: <FlaskConical size={15} /> },
  { id: "ai", label: "nb.cmd.ai", icon: <Sparkles size={15} /> },
];

interface Row {
  key: string;
  icon: ReactNode;
  label: string;
  sub?: string;
  run: () => void;
}

export function InsertPicker({ mode, left, top, papers, pages = [], projectId = "", cards = [], ideas = [], manuscripts = [], onPaper, onLink, onSlash, onClose }: Props) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [paper, setPaper] = useState<PaperMeta | null>(null);
  const [highlights, setHighlights] = useState<Highlight[] | null>(null);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [onClose]);

  useEffect(() => {
    if (!paper) return;
    setHighlights(null);
    api
      .paperAnnotationsRead(paper.id)
      .then((raw) => {
        try {
          const v = JSON.parse(raw || "{}") as { highlights?: Highlight[] };
          setHighlights((v.highlights ?? []).filter((h) => h.text?.trim()).sort((a, b) => a.page - b.page));
        } catch {
          setHighlights([]);
        }
      })
      .catch(() => setHighlights([]));
  }, [paper]);

  const s = q.trim().toLowerCase();
  const rows: Row[] = useMemo(() => {
    if (mode === "slash") {
      return SLASH.filter((c) => !s || t(c.label).toLowerCase().includes(s) || c.id.includes(s)).map((c) => ({
        key: c.id,
        icon: c.icon,
        label: t(c.label),
        run: () => onSlash(c.id),
      }));
    }
    if (mode === "paper") {
      if (paper) {
        const list: Row[] = [
          { key: "whole", icon: <BookOpen size={15} />, label: t("nb.citeWhole"), sub: paper.title, run: () => onPaper(paper) },
        ];
        for (const h of highlights ?? []) {
          if (s && !h.text.toLowerCase().includes(s)) continue;
          list.push({
            key: h.id,
            icon: <Highlighter size={15} style={{ color: h.color }} />,
            label: h.text.length > 90 ? `${h.text.slice(0, 90)}…` : h.text,
            sub: t("nb.pageN", { n: h.page }),
            run: () => onPaper(paper, h),
          });
        }
        return list;
      }
      return papers
        .filter((p) => !s || `${p.title} ${p.authors.join(" ")} ${p.year ?? ""}`.toLowerCase().includes(s))
        .slice(0, 40)
        .map((p) => ({
          key: p.id,
          icon: <BookOpen size={15} />,
          label: p.title || p.id,
          sub: [p.authors.slice(0, 2).join(", "), p.year].filter(Boolean).join(" · "),
          run: () => setPaper(p),
        }));
    }
    // link
    const out: Row[] = [];
    for (const m of manuscripts) {
      const title = m.title || t("ms.untitled");
      const cur = currentVersion(m);
      if (!s || title.toLowerCase().includes(s))
        out.push({
          key: `ms-${m.id}`,
          icon: <FileText size={15} />,
          label: title,
          sub: `${t("nb.kind.manuscript")}${cur ? ` · v${cur.n}` : ""}`,
          run: () => onLink({ label: title, href: manuscriptLink(projectId, m.id) }),
        });
      // Versions when searching for them ("v2", "投稿版").
      if (s)
        for (const v of m.versions) {
          const label = `${title} v${v.n}${v.label ? ` · ${v.label}` : ""}`;
          const own = `v${v.n} ${v.label}`.toLowerCase();
          if (!own.includes(s) && !(label.toLowerCase().includes(s) && !title.toLowerCase().includes(s))) continue;
          out.push({ key: `ms-${m.id}-${v.n}`, icon: <FileText size={15} />, label, sub: t("nb.kind.manuscriptVersion"), run: () => onLink({ label, href: manuscriptLink(projectId, m.id, { v: v.n }) }) });
        }
    }
    for (const p of pages) {
      if (s && !(p.title || "").toLowerCase().includes(s)) continue;
      out.push({
        key: `pg-${p.id}`,
        icon: p.type === "experiment" ? <FlaskConical size={15} /> : <span className="pick-emoji">{p.icon || "📄"}</span>,
        label: p.title || t("nb.untitled"),
        sub: t("nb.kind.page"),
        run: () => onLink({ label: p.title || t("nb.untitled"), href: `kero://page/${projectId}/${p.id}` }),
      });
    }
    for (const i of ideas) {
      if (s && !`${i.title} ${i.body}`.toLowerCase().includes(s)) continue;
      out.push({
        key: `id-${i.id}`,
        icon: <Lightbulb size={15} />,
        label: i.title || i.body.slice(0, 60),
        sub: t("nb.kind.idea"),
        run: () => onLink({ label: i.title || i.body.slice(0, 40), href: `kero://idea/${i.id}` }),
      });
    }
    for (const c of cards) {
      if (s && !c.title.toLowerCase().includes(s)) continue;
      out.push({
        key: `cd-${c.id}`,
        icon: <KanbanSquare size={15} />,
        label: c.title,
        sub: t("nb.kind.card"),
        run: () => onLink({ label: c.title, href: `kero://card/${projectId}/${c.id}` }),
      });
    }
    return out.slice(0, 60);
  }, [mode, s, paper, highlights, papers, pages, ideas, cards, manuscripts, projectId, t, onPaper, onLink, onSlash]);

  useEffect(() => setSel(0), [s, paper, mode]);

  const onKey = (e: RKeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (paper) setPaper(null);
      else onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((x) => Math.min(x + 1, rows.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((x) => Math.max(x - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      rows[sel]?.run();
    }
  };

  // Keep the box on screen.
  const width = 360;
  const x = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  const below = top + 340 < window.innerHeight;
  const style = below ? { left: x, top: top + 6 } : { left: x, bottom: window.innerHeight - top + 26 };

  return (
    <div className="insert-picker" ref={box} style={{ ...style, width }} onKeyDown={onKey}>
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={mode === "slash" ? t("nb.cmdSearch") : mode === "paper" ? (paper ? t("nb.searchHighlights") : t("nb.searchPapers")) : t("nb.searchLinks")}
      />
      {mode === "link" && (
        <div className="pick-journal">
          <CalendarDays size={14} />
          <span>{t("nb.kind.journal")}</span>
          <DateField value={date} onChange={(v) => setDate(v)} />
          <button className="btn small" onClick={() => date && onLink({ label: date, href: `kero://journal/${date}` })}>
            {t("nb.insert")}
          </button>
        </div>
      )}
      {paper && (
        <div className="pick-back">
          <button className="link small" onClick={() => setPaper(null)}>
            ← {t("nb.backToPapers")}
          </button>
          {highlights === null && <span className="muted small">{t("common.loading")}</span>}
        </div>
      )}
      <div className="pick-list">
        {rows.length === 0 && <div className="muted small pad">{mode === "paper" && !paper ? t("lib.noMatch") : t("nb.nothing")}</div>}
        {rows.map((r, i) => (
          <button key={r.key} className={`pick-row ${i === sel ? "on" : ""}`} onMouseEnter={() => setSel(i)} onClick={r.run}>
            <span className="pick-icon">{r.icon}</span>
            <span className="pick-text">
              <span className="pick-label">{r.label}</span>
              {r.sub && <span className="pick-sub">{r.sub}</span>}
            </span>
          </button>
        ))}
      </div>
      {mode === "slash" && <div className="pick-hint muted small"><CheckSquare size={12} /> {t("nb.slashHint")}</div>}
    </div>
  );
}
