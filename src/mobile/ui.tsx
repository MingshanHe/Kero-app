// Building blocks of the iPhone screens.
//
// New screens use the "k" set at the end of this file: Page, Card, Sec, List,
// Item, Btn, Chips, Stat, Field, Tag — styled in kero.css. The older blocks
// above them (Section, Row, Sheet…) stay for the sheets and forms that use them.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Check as CheckIcon, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useI18n } from "../i18n";
import { useInStack, useNav } from "./nav";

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
    <div className="k-empty">
      {icon && <div className="k-empty-icon">{icon}</div>}
      <div className="k-empty-title">{title}</div>
      {body && <div className="k-empty-body">{body}</div>}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- the "k" set

/**
 * A whole screen. As a tab's root it has a large title; pushed with nav.push it
 * gets a back button and a compact bar instead.
 */
export function Page({
  title,
  eyebrow,
  right,
  children,
  flush,
  footer,
}: {
  title: ReactNode;
  /** A short line above the title (root pages) — a date, a count. */
  eyebrow?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  /** No side padding (lists that run edge to edge, readers). */
  flush?: boolean;
  /** Pinned to the bottom, above the home indicator (a composer, a save button). */
  footer?: ReactNode;
}) {
  const inStack = useInStack();
  const nav = useNav();
  const { t } = useI18n();
  return (
    <div className={`k-page${inStack ? " pushed" : ""}${flush ? " flush" : ""}${footer ? " has-footer" : ""}`}>
      {inStack ? (
        <header className="k-bar">
          <button className="k-bar-back" onClick={nav.pop} aria-label={t("k.back")}>
            <ChevronLeft size={24} strokeWidth={2.2} />
          </button>
          <div className="k-bar-title">{title}</div>
          <div className="k-bar-right">{right}</div>
        </header>
      ) : (
        <header className="k-head">
          <div className="k-head-text">
            {eyebrow && <div className="k-eyebrow">{eyebrow}</div>}
            <h1>{title}</h1>
          </div>
          {right && <div className="k-head-right">{right}</div>}
        </header>
      )}
      <div className="k-body">{children}</div>
      {footer && <div className="k-footer">{footer}</div>}
    </div>
  );
}

/** A white card. `tone="tint"` is the green one for the single most important thing on a screen. */
export function Card({
  children,
  onClick,
  tone,
  flush,
  className,
  style,
}: {
  children: ReactNode;
  onClick?: () => void;
  tone?: "tint" | "plain" | "warn";
  /** No padding: for a list of Items. */
  flush?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const cls = `k-card${tone ? ` ${tone}` : ""}${flush ? " flush" : ""}${onClick ? " tap" : ""}${className ? ` ${className}` : ""}`;
  return onClick ? (
    <button className={cls} style={style} onClick={onClick}>
      {children}
    </button>
  ) : (
    <div className={cls} style={style}>
      {children}
    </div>
  );
}

/** A labelled block of a page: a small grey title, an optional action on the right, then the content. */
export function Sec({ title, action, children }: { title?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="k-sec">
      {(title || action) && (
        <div className="k-sec-head">
          <span>{title}</span>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** A card holding Items, separated by hairlines. */
export function List({ children }: { children: ReactNode }) {
  return <div className="k-card flush k-list">{children}</div>;
}

/** One line of a List. */
export function Item({
  title,
  sub,
  value,
  lead,
  trail,
  onClick,
  chevron,
  tone,
  done,
}: {
  title: ReactNode;
  sub?: ReactNode;
  /** Grey text on the right. */
  value?: ReactNode;
  /** Before the title: an icon, a check, a colour bar. */
  lead?: ReactNode;
  /** After the value: a toggle, a button. */
  trail?: ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  tone?: "tint" | "danger";
  /** Struck through and greyed. */
  done?: boolean;
}) {
  const cls = `k-item${onClick ? " tap" : ""}${tone ? ` ${tone}` : ""}${done ? " done" : ""}`;
  const body = (
    <>
      {lead && <span className="k-item-lead">{lead}</span>}
      <span className="k-item-main">
        <span className="k-item-title">{title}</span>
        {sub && <span className="k-item-sub">{sub}</span>}
      </span>
      {value !== undefined && value !== null && value !== "" && <span className="k-item-value">{value}</span>}
      {trail}
      {chevron && <ChevronRight className="k-item-chev" size={17} />}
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

/** A pill button. One `fill` per screen at most; `soft` and `ghost` for the rest. */
export function Btn({
  children,
  onClick,
  kind = "soft",
  icon,
  busy,
  disabled,
  small,
  wide,
}: {
  children?: ReactNode;
  onClick?: () => void;
  kind?: "fill" | "ink" | "soft" | "ghost" | "danger";
  icon?: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  small?: boolean;
  /** Full width. */
  wide?: boolean;
}) {
  return (
    <button className={`k-btn ${kind}${small ? " small" : ""}${wide ? " wide" : ""}`} onClick={onClick} disabled={disabled || busy}>
      {busy ? <Loader2 size={small ? 14 : 17} className="m-spin" /> : icon}
      {children && <span>{children}</span>}
    </button>
  );
}

/** A round icon button for a page's top right corner. */
export function IconBtn({ icon, onClick, label, tone }: { icon: ReactNode; onClick?: () => void; label: string; tone?: "tint" }) {
  return (
    <button className={`k-iconbtn${tone ? ` ${tone}` : ""}`} onClick={onClick} aria-label={label}>
      {icon}
    </button>
  );
}

/** Filter chips in one scrolling line. */
export function Chips<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: ReactNode; n?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="k-chips">
      {options.map((o) => (
        <button key={o.id} className={`k-chip${o.id === value ? " on" : ""}`} onClick={() => onChange(o.id)}>
          {o.label}
          {o.n !== undefined && <small>{o.n}</small>}
        </button>
      ))}
    </div>
  );
}

/** A number with its label: for the small tiles of a summary. */
export function Stat({ label, value, sub, onClick, children }: { label: ReactNode; value: ReactNode; sub?: ReactNode; onClick?: () => void; children?: ReactNode }) {
  const body = (
    <>
      <div className="k-stat-label">{label}</div>
      <div className="k-stat-value">{value}</div>
      {sub && <div className="k-stat-sub">{sub}</div>}
      {children}
    </>
  );
  return onClick ? (
    <button className="k-card k-stat tap" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="k-card k-stat">{body}</div>
  );
}

/** A form line inside a Card flush / List: the label on the left, the control on the right. */
export function Field({ label, children, stack }: { label: ReactNode; children: ReactNode; stack?: boolean }) {
  return (
    <label className={`k-field${stack ? " stack" : ""}`}>
      <span className="k-field-label">{label}</span>
      <span className="k-field-ctl">{children}</span>
    </label>
  );
}

/** A small coloured label (a status, a kind). */
export function Tag({ children, tone, color }: { children: ReactNode; tone?: "tint" | "warn" | "danger" | "mute"; color?: string }) {
  return (
    <span className={`k-tag${tone ? ` ${tone}` : ""}`} style={color ? ({ "--c": color } as CSSProperties) : undefined}>
      {children}
    </span>
  );
}

/** A round check box (to-dos). */
export function Tick({ done, onClick, color, label }: { done: boolean; onClick: () => void; color?: string; label?: string }) {
  return (
    <button
      className={`k-tick${done ? " done" : ""}`}
      style={color ? ({ "--c": color } as CSSProperties) : undefined}
      aria-label={label}
      aria-pressed={done}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {done && <CheckIcon size={13} strokeWidth={3.2} />}
    </button>
  );
}

/** A grey line of help under a card. */
export const Note = ({ children }: { children: ReactNode }) => <p className="k-note">{children}</p>;

/** Centered spinner for a page that is loading. */
export const Loading = () => (
  <div className="k-loading">
    <Loader2 size={22} className="m-spin" />
  </div>
);
