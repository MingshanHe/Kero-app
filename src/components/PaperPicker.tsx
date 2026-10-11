import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import type { PaperMeta } from "../lib/types";
import { useI18n } from "../i18n";

/** A small searchable dropdown for linking papers from the library. */
export function PaperPicker({ papers, exclude, onPick }: { papers: PaperMeta[]; exclude: string[]; onPick: (id: string) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return papers
      .filter((p) => !exclude.includes(p.id))
      .filter((p) => !s || `${p.title} ${p.authors.join(" ")} ${p.year ?? ""}`.toLowerCase().includes(s))
      .slice(0, 30);
  }, [papers, exclude, q]);

  return (
    <span className="picker">
      <button type="button" className="btn small ghost" onClick={() => setOpen((o) => !o)}>
        <Plus size={12} /> {t("proj.linkPaper")}
      </button>
      {open && (
        <div className="picker-menu">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("lib.searchPlaceholder")} />
          <div className="picker-list">
            {list.length === 0 && <div className="muted small pad">{t("lib.noMatch")}</div>}
            {list.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onPick(p.id);
                  setOpen(false);
                  setQ("");
                }}
              >
                <b>{p.title || p.id}</b>
                <span className="muted small">
                  {p.authors.slice(0, 3).join(", ")} {p.year ?? ""}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </span>
  );
}
