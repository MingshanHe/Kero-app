import { useEffect, useRef, useState } from "react";
import { SmilePlus } from "lucide-react";
import { MARK_EMOJI, type DayMark } from "../lib/marks";
import { useI18n } from "../i18n";

/** Emoji + note for a special day (shown in the journal calendar, remembered every year). */
export function DayMarkButton({ mark, onChange }: { mark?: DayMark; onChange: (m: DayMark | null) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(mark?.label ?? "");
  const [yearly, setYearly] = useState(mark?.yearly !== false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLabel(mark?.label ?? "");
    setYearly(mark?.yearly !== false);
  }, [mark]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const pick = (emoji: string) => onChange({ emoji, label: label.trim(), yearly });
  const saveText = () => mark && (label.trim() !== mark.label || yearly !== (mark.yearly !== false)) && onChange({ ...mark, label: label.trim(), yearly });

  return (
    <div className="day-mark" ref={box}>
      <button className={`day-mark-btn ${mark ? "set" : ""}`} onClick={() => setOpen((o) => !o)} title={mark ? `${mark.emoji} ${mark.label}` : t("mark.add")}>
        {mark ? <span className="day-mark-emoji">{mark.emoji}</span> : <SmilePlus size={16} />}
        {mark?.label && <span className="day-mark-label">{mark.label}</span>}
      </button>
      {open && (
        <div className="day-mark-pop">
          <div className="muted small">{t("mark.title")}</div>
          <div className="emoji-grid day-mark-grid">
            {MARK_EMOJI.map((e) => (
              <button key={e} className={mark?.emoji === e ? "on" : ""} onClick={() => pick(e)}>
                {e}
              </button>
            ))}
          </div>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={saveText}
            onKeyDown={(e) => e.key === "Enter" && (saveText(), setOpen(false))}
            placeholder={t("mark.labelPh")}
            maxLength={60}
          />
          <label className="check small">
            <input
              type="checkbox"
              checked={yearly}
              onChange={(e) => {
                setYearly(e.target.checked);
                if (mark) onChange({ ...mark, label: label.trim(), yearly: e.target.checked });
              }}
            />{" "}
            {t("mark.yearly")}
          </label>
          {mark && (
            <button className="btn small ghost" onClick={() => (onChange(null), setOpen(false))}>
              {t("mark.clear")}
            </button>
          )}
          {!mark && <p className="muted small">{t("mark.hint")}</p>}
        </div>
      )}
    </div>
  );
}
