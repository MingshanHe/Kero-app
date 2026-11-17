import { useEffect, useMemo, useRef, useState, type ReactNode, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronRight, Search, type LucideIcon } from "lucide-react";
import { api, errorText } from "../lib/api";
import type { SearchHit } from "../lib/types";
import { useI18n, type TKey } from "../i18n";

const KIND_LABEL: Record<SearchHit["kind"], TKey> = {
  journal: "kind.journal",
  weekly: "kind.weekly",
  paper: "kind.paper",
  "paper-notes": "kind.paperNotes",
  "paper-annotations": "kind.paperHighlights",
  project: "kind.project",
  card: "kind.card",
  submission: "kind.submission",
  page: "kind.page",
  idea: "kind.idea",
  review: "kind.review",
  manuscript: "kind.manuscript",
};

/** Something Ctrl / ⌘ + K can do: open a module, edit the sidebar, a plugin's command. */
export interface PaletteCommand {
  id: string;
  title: string;
  icon?: LucideIcon;
  /** Extra words it can be found by. */
  keywords?: string;
  run: () => void;
}

interface Props {
  onClose: () => void;
  onPick: (hit: SearchHit) => void;
  commands?: PaletteCommand[];
  /** Results of modules that are turned off are left out. */
  hideHit?: (hit: SearchHit) => boolean;
}

const match = (c: PaletteCommand, q: string) => !q || `${c.title} ${c.keywords ?? ""} ${c.id}`.toLowerCase().includes(q);

export function Snippet({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let rest = text;
  let i = 0;
  while (rest.length) {
    const a = rest.indexOf("\u0001");
    if (a < 0) {
      parts.push(rest);
      break;
    }
    const b = rest.indexOf("\u0002", a);
    parts.push(rest.slice(0, a));
    parts.push(<mark key={i++}>{rest.slice(a + 1, b < 0 ? undefined : b)}</mark>);
    rest = b < 0 ? "" : rest.slice(b + 1);
  }
  return <>{parts}</>;
}

export function SearchPalette({ onClose, onPick, commands = [], hideHit }: Props) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [found, setHits] = useState<SearchHit[]>([]);
  const onlyCommands = q.startsWith(">");
  const cq = (onlyCommands ? q.slice(1) : q).trim().toLowerCase();
  const cmds = useMemo(() => (onlyCommands ? commands.filter((c) => match(c, cq)) : cq ? commands.filter((c) => match(c, cq)).slice(0, 4) : []), [commands, cq, onlyCommands]);
  const hits = onlyCommands ? [] : hideHit ? found.filter((h) => !hideHit(h)) : found;
  const total = cmds.length + hits.length;
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!q.trim() || q.startsWith(">")) {
        setHits([]);
        return;
      }
      api
        .search(q)
        .then((h) => {
          setHits(h);
          setActive(0);
          setError(null);
        })
        .catch((e) => setError(errorText(e)));
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, total - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      if (active < cmds.length) runCmd(cmds[active]);
      else if (hits[active - cmds.length]) onPick(hits[active - cmds.length]);
    }
  };

  const runCmd = (c: PaletteCommand) => {
    onClose();
    c.run();
  };

  useEffect(() => setActive(0), [cq, onlyCommands]);

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={18} />
          <input
            ref={inputRef}
            value={q}
            placeholder={commands.length ? t("search.placeholderCmd") : t("search.placeholder")}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
          />
        </div>
        <div className="palette-results">
          {error && <div className="palette-empty error">{error}</div>}
          {!q.trim() && commands.length > 0 && <div className="palette-tip">{t("search.cmdTip")}</div>}
          {!error && q.trim() && total === 0 && <div className="palette-empty">{t("search.empty")}</div>}
          {cmds.map((c, i) => {
            const Icon = c.icon ?? ChevronRight;
            return (
              <button key={`cmd:${c.id}`} className={`palette-hit palette-cmd ${i === active ? "active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => runCmd(c)}>
                <div className="hit-head">
                  <Icon size={14} />
                  <span className="hit-key">{c.title}</span>
                  <span className="tag">{t("search.cmd")}</span>
                </div>
              </button>
            );
          })}
          {hits.map((h, k) => {
            const i = k + cmds.length;
            return (
            <button
              key={`${h.kind}:${h.path}`}
              className={`palette-hit ${i === active ? "active" : ""}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => onPick(h)}
            >
              <div className="hit-head">
                <span className={`tag ${h.kind.startsWith("paper") ? "paper" : h.kind === "project" ? "card" : h.kind}`}>{t(KIND_LABEL[h.kind] ?? "kind.journal")}</span>
                <span className="hit-key">{h.title || h.key}</span>
              </div>
              <div className="hit-snippet">
                <Snippet text={h.snippet} />
              </div>
            </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
