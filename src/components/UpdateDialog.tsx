import { useEffect, useState } from "react";
import { ArrowDownCircle, Loader2, X } from "lucide-react";
import { api, errorText, isMac } from "../lib/api";
import type { LatestRelease, UpdateProgress } from "../lib/types";
import { useI18n } from "../i18n";

/** Tiny Markdown subset for release notes: headings, bullets, paragraphs, **bold**, `code`. */
function Notes({ md }: { md: string }) {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
      part.startsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part,
    );
  const out: JSX.Element[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) out.push(<ul key={out.length}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>);
    list = [];
  };
  for (const raw of md.split("\n")) {
    const line = raw.trim();
    if (/^[-*] /.test(line)) {
      list.push(line.slice(2));
      continue;
    }
    flush();
    if (!line) continue;
    if (line.startsWith("#")) out.push(<h4 key={out.length}>{inline(line.replace(/^#+\s*/, ""))}</h4>);
    else out.push(<p key={out.length}>{inline(line)}</p>);
  }
  flush();
  return <div className="update-notes">{out}</div>;
}

const mb = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;

export function UpdateDialog({
  latest,
  current,
  onClose,
  onSkip,
}: {
  latest: LatestRelease;
  current: string;
  onClose: () => void;
  onSkip: () => void;
}) {
  const { t } = useI18n();
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    api.onUpdateProgress((p) => setProgress(p)).then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, []);

  const install = async () => {
    setBusy(true);
    setError(null);
    setProgress(null);
    try {
      await api.updateInstall();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100)) : 0;
  const size = isMac ? latest.mac.size : latest.windows.size;

  return (
    <div className="overlay" onMouseDown={() => !busy && onClose()}>
      <div className="modal update-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <ArrowDownCircle size={18} className="accent" />
          <h2>{t("upd.available", { v: latest.version })}</h2>
          {!busy && (
            <button className="icon-btn" onClick={onClose} aria-label={t("common.close")}>
              <X size={16} />
            </button>
          )}
        </div>
        <p className="muted small">
          {t("upd.fromTo", { from: current, to: latest.version })}
          {latest.date && ` · ${t("upd.released", { date: latest.date })}`}
          {size > 0 && ` · ${mb(size)}`}
        </p>
        <p className="small">{t("upd.free")}</p>
        {latest.notes.trim() && (
          <>
            <h3 className="update-h">{t("upd.whatsNew")}</h3>
            <Notes md={latest.notes} />
          </>
        )}
        {busy && (
          <div className="update-progress">
            <div className="update-bar">
              <span style={{ width: `${progress?.phase === "install" ? 100 : pct}%` }} />
            </div>
            <span className="muted small">
              {progress?.phase === "install" ? (isMac ? t("upd.installing") : t("upd.installingWin")) : t("upd.downloading", { p: pct })}
            </span>
          </div>
        )}
        {error && <div className="banner error pre">{error}</div>}
        <div className="modal-actions">
          {!busy && (
            <button className="btn ghost" onClick={onSkip}>
              {t("upd.skip")}
            </button>
          )}
          <span className="spacer" />
          {!busy && (
            <button className="btn ghost" onClick={onClose}>
              {t("upd.later")}
            </button>
          )}
          <button className="btn primary" onClick={install} disabled={busy}>
            {busy ? <Loader2 size={14} className="spin" /> : <ArrowDownCircle size={14} />} {t("upd.install")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Small corner card shown when a background check finds a new version. */
export function UpdateToast({ latest, onView, onDismiss }: { latest: LatestRelease; onView: () => void; onDismiss: () => void }) {
  const { t } = useI18n();
  return (
    <div className="update-toast" role="status">
      <ArrowDownCircle size={18} className="accent" />
      <div className="update-toast-text">
        <strong>{t("upd.available", { v: latest.version })}</strong>
        <span className="muted small">{t("upd.free")}</span>
      </div>
      <button className="btn primary small" onClick={onView}>
        {t("upd.view")}
      </button>
      <button className="icon-btn" onClick={onDismiss} aria-label={t("upd.later")}>
        <X size={15} />
      </button>
    </div>
  );
}
