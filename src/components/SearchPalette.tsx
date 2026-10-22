import { useEffect, useRef, useState, type ReactNode, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Search } from "lucide-react";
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

interface Props {
  onClose: () => void;
  onPick: (hit: SearchHit) => void;
}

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

export function SearchPalette({ onClose, onPick }: Props) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!q.trim()) {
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
      setActive((a) => Math.min(a + 1, hits.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && hits[active]) {
      onPick(hits[active]);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={18} />
          <input
            ref={inputRef}
            value={q}
            placeholder={t("search.placeholder")}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
          />
        </div>
        <div className="palette-results">
          {error && <div className="palette-empty error">{error}</div>}
          {!error && q.trim() && hits.length === 0 && <div className="palette-empty">{t("search.empty")}</div>}
          {hits.map((h, i) => (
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
          ))}
        </div>
      </div>
    </div>
  );
}
