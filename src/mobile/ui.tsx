// Small iOS-style building blocks for the iPhone screens.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Check as CheckIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "../i18n";

export function LargeTitle({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <header className="m-large">
      <div className="m-large-text">
        {subtitle && <div className="m-large-sub">{subtitle}</div>}
        <h1>{title}</h1>
      </div>
      {right && <div className="m-large-right">{right}</div>}
    </header>
  );
}

export function NavBar({ title, onBack, backLabel, right }: { title: string; onBack?: () => void; backLabel?: string; right?: ReactNode }) {
  return (
    <header className="m-nav">
      <div className="m-nav-side">
        {onBack && (
          <button className="m-nav-back" onClick={onBack}>
            <ChevronLeft size={26} strokeWidth={2.4} />
            <span>{backLabel}</span>
          </button>
        )}
      </div>
      <div className="m-nav-title">{title}</div>
      <div className="m-nav-side right">{right}</div>
    </header>
  );
}

export function Section({ title, footer, children, plain }: { title?: ReactNode; footer?: ReactNode; children: ReactNode; plain?: boolean }) {
  return (
    <section className="m-section">
      {title && <div className="m-section-title">{title}</div>}
      <div className={plain ? "m-plain" : "m-card"}>{children}</div>
      {footer && <div className="m-section-footer">{footer}</div>}
    </section>
  );
}

export function Row({
  title,
  sub,
  value,
  icon,
  right,
  onClick,
  chevron,
  danger,
  tint,
}: {
  title: ReactNode;
  sub?: ReactNode;
  value?: ReactNode;
  icon?: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  danger?: boolean;
  tint?: boolean;
}) {
  const cls = `m-row${onClick ? " tap" : ""}${danger ? " danger" : ""}${tint ? " tint" : ""}`;
  const body = (
    <>
      {icon && <span className="m-row-icon">{icon}</span>}
      <span className="m-row-main">
        <span className="m-row-title">{title}</span>
        {sub && <span className="m-row-sub">{sub}</span>}
      </span>
      {value !== undefined && <span className="m-row-value">{value}</span>}
      {right}
      {chevron && <ChevronRight className="m-row-chev" size={18} />}
    </>
  );
  return onClick ? (
    <button className={cls} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} className={`m-toggle${checked ? " on" : ""}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="m-seg" role="tablist">
      {options.map((o) => (
        <button key={o.id} role="tab" aria-selected={o.id === value} className={o.id === value ? "on" : ""} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Check({ done, color, onClick, label }: { done: boolean; color?: string; onClick: () => void; label?: string }) {
  return (
    <button
      className={`m-check${done ? " done" : ""}`}
      style={color ? ({ "--c": color } as CSSProperties) : undefined}
      aria-label={label}
      aria-pressed={done}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {done && <CheckIcon size={14} strokeWidth={3.2} />}
    </button>
  );
}

export const Dot = ({ color, size = 8 }: { color: string; size?: number }) => <span className="m-dot" style={{ background: color, width: size, height: size }} />;

export function Sheet({
  title,
  onClose,
  onDone,
  doneLabel,
  doneDisabled,
  children,
  tall,
}: {
  title: string;
  onClose: () => void;
  onDone?: () => void;
  doneLabel?: string;
  doneDisabled?: boolean;
  children: ReactNode;
  tall?: boolean;
}) {
  const { t } = useI18n();
  useEffect(() => {
    document.body.classList.add("m-sheet-open");
    return () => document.body.classList.remove("m-sheet-open");
  }, []);
  return (
    <div className="m-sheet-backdrop" onClick={onClose}>
      <div className={`m-sheet${tall ? " tall" : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="m-sheet-grabber" />
        <div className="m-sheet-head">
          {onDone ? (
            <button className="m-link" onClick={onClose}>
              {t("m.cancel")}
            </button>
          ) : (
            <span className="m-sheet-spacer" />
          )}
          <div className="m-sheet-title">{title}</div>
          {onDone ? (
            <button className="m-link strong" onClick={onDone} disabled={doneDisabled}>
              {doneLabel ?? t("m.save")}
            </button>
          ) : (
            <button className="m-link strong" onClick={onClose}>
              {t("m.close")}
            </button>
          )}
        </div>
        <div className="m-sheet-body">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- toast

export function toast(message: string) {
  window.dispatchEvent(new CustomEvent("kero:m-toast", { detail: message }));
}

export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    const on = (e: Event) => {
      setMsg((e as CustomEvent<string>).detail);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMsg(null), 2200);
    };
    window.addEventListener("kero:m-toast", on);
    return () => {
      window.removeEventListener("kero:m-toast", on);
      window.clearTimeout(timer);
    };
  }, []);
  return msg ? (
    <div className="m-toast" role="status">
      {msg}
    </div>
  ) : null;
}

export function Empty({ icon, title, body, children }: { icon?: ReactNode; title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="m-empty">
      {icon && <div className="m-empty-icon">{icon}</div>}
      <div className="m-empty-title">{title}</div>
      {body && <div className="m-empty-body">{body}</div>}
      {children}
    </div>
  );
}
