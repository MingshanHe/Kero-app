// The browser extension (Kero Connector), shared by Settings → Browser extension and the library:
// how to install it from a folder, whether it has connected, and a notice when the copy installed in
// Chrome is older than the one built into this Kero (a folder install doesn't update by itself).
import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardCopy, FolderOpen, Puzzle, RefreshCw, X } from "lucide-react";
import { api, errorText, type ConnectorStatus } from "../lib/api";
import { useI18n } from "../i18n";

const SEEN_KEY = "kero.connector.seen";
const DIR_KEY = "kero.connector.dir";
const TIP_KEY = "kero.connector.tipOff";
/** Opens the library's extension card (from the tip strip). */
const OPEN_EVENT = "kero:connector-open";

interface Seen {
  client: string;
  /** "" = 1.0. */
  version: string;
  at: string;
}

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") as T | null;
  } catch {
    return null;
  }
}
function writeJson(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

/** -1 / 0 / 1 for dotted versions ("1.0" < "1.1.0"). */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split(".").map((x) => Number(x) || 0);
  const pb = b.split(".").map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Status of the extension on this computer (polled while shown). */
export function useConnector(poll = true) {
  const { t } = useI18n();
  const [st, setSt] = useState<ConnectorStatus | null>(null);
  const [bundled, setBundled] = useState("");
  const [seen, setSeen] = useState<Seen | null>(() => readJson<Seen>(SEEN_KEY));
  const [dir, setDir] = useState<string | null>(() => readJson<string>(DIR_KEY));
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void api
        .connectorStatus()
        .then((s) => {
          if (!alive) return;
          setSt(s);
          // Remembered on this computer: the status itself starts empty each time Kero starts.
          if (s.lastAt) {
            const next: Seen = { client: s.lastClient, version: s.lastVersion, at: s.lastAt };
            writeJson(SEEN_KEY, next);
            setSeen(next);
          }
        })
        .catch(() => alive && setSt(null));
    load();
    void api.connectorExtensionVersion().then((v) => alive && setBundled(v)).catch(() => {});
    const id = poll ? window.setInterval(load, 5000) : 0;
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [poll]);

  /** Save the extension folder: into `into` (the folder chosen last time) or a newly picked one. */
  const save = useCallback(
    async (into?: string) => {
      setError(null);
      const parent = into ?? (await api.pickFolder(t("conn.pickFolder")));
      if (!parent) return;
      setBusy(true);
      try {
        const out = await api.connectorExportExtension(parent);
        writeJson(DIR_KEY, parent);
        setDir(parent);
        setSaved(out);
        if (!into) void api.revealInFolder(out).catch(() => {});
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  const installed = seen ? seen.version || "1.0.0" : "";
  const outdated = !!seen && !!bundled && cmpVersion(installed, bundled) < 0;
  return { st, bundled, seen, installed, outdated, dir, saved, error, busy, save };
}

export type ConnectorInfo = ReturnType<typeof useConnector>;

function CopyUrl() {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn tiny ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText("chrome://extensions");
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard unavailable */
        }
      }}
    >
      <ClipboardCopy size={12} /> {copied ? t("book.copied") : t("common.copy")}
    </button>
  );
}

/** The install steps (save the folder, chrome://extensions, developer mode, load unpacked, pin). */
export function ConnectorSteps({ c }: { c: ConnectorInfo }) {
  const { t } = useI18n();
  return (
    <>
      <ol className="connector-steps">
        <li>
          {t("conn.step1")}{" "}
          <button className="btn small" disabled={c.busy} onClick={() => void c.save()}>
            <FolderOpen size={13} /> {t("conn.saveFolder")}
          </button>
          {c.saved && <div className="muted small">{t("conn.savedAt", { path: c.saved })}</div>}
        </li>
        <li>
          {t("conn.step2")} <code>chrome://extensions</code> <CopyUrl />
        </li>
        <li>{t("conn.step3")}</li>
        <li>{t("conn.step4")}</li>
        <li>{t("conn.step5")}</li>
      </ol>
      {c.error && <div className="banner error pre">{c.error}</div>}
    </>
  );
}

/** "A newer extension is built into Kero": save the folder again, then reload it in Chrome. */
export function ConnectorUpdateNotice({ c }: { c: ConnectorInfo }) {
  const { t } = useI18n();
  if (!c.outdated) return null;
  return (
    <div className="banner warn connector-update">
      <RefreshCw size={15} />
      <div>
        <strong>{t("conn.outdated", { installed: c.installed, bundled: c.bundled })}</strong>
        <div className="small">{t("conn.outdatedHow")}</div>
        <div className="inline-row">
          {c.dir ? (
            <button className="btn small primary" disabled={c.busy} onClick={() => void c.save(c.dir!)}>
              <RefreshCw size={13} /> {t("conn.resave")}
            </button>
          ) : (
            <button className="btn small primary" disabled={c.busy} onClick={() => void c.save()}>
              <FolderOpen size={13} /> {t("conn.saveFolder")}
            </button>
          )}
          <code>chrome://extensions</code> <CopyUrl />
        </div>
        {c.saved && <div className="muted small">{t("conn.resaved", { path: c.saved })}</div>}
        {c.error && <div className="banner error pre">{c.error}</div>}
      </div>
    </div>
  );
}

/** One line: connected / not yet. */
export function ConnectorState({ c }: { c: ConnectorInfo }) {
  const { t, fmt } = useI18n();
  if (!c.seen) return <span className="connector-status">{t("conn.never")}</span>;
  const at = new Date(c.seen.at);
  return (
    <span className="connector-status on">
      {t("conn.seen", { client: c.seen.client || "Chrome", v: c.installed, when: Number.isNaN(at.getTime()) ? "" : fmt.monthDay(at) })}
    </span>
  );
}

/** Library toolbar: "From the browser", with what it does, how to install, and the update notice. */
export function LibraryConnectorButton() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const c = useConnector(open);
  const [showSteps, setShowSteps] = useState(false);
  useEffect(() => {
    const show = () => {
      setShowSteps(true);
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className="lib-connector" ref={ref}>
      <button className={`btn ${c.outdated ? "attention" : ""}`} onClick={() => setOpen((o) => !o)} title={t("conn.libTitle")}>
        <Puzzle size={15} /> {t("conn.libButton")}
        {c.outdated && <span className="dot-badge" />}
      </button>
      {open && (
        <div className="popover lib-connector-pop">
          <h3>{t("conn.title")}</h3>
          <p className="muted small">{t("conn.libDesc")}</p>
          <p className="small">
            <ConnectorState c={c} />
          </p>
          <ConnectorUpdateNotice c={c} />
          {!c.seen || showSteps ? (
            <ConnectorSteps c={c} />
          ) : (
            <button className="link small" onClick={() => setShowSteps(true)}>
              {t("conn.showSteps")}
            </button>
          )}
          <p className="muted small">{t("conn.libUse")}</p>
        </div>
      )}
    </div>
  );
}

/** A dismissible strip at the top of the library until the extension has connected once. */
export function ConnectorTip() {
  const { t } = useI18n();
  const c = useConnector(false);
  const [off, setOff] = useState(() => readJson<boolean>(TIP_KEY) === true);
  if (off || c.seen || !c.st) return null;
  return (
    <div className="connector-tip">
      <Puzzle size={15} />
      <span>{t("conn.tip")}</span>
      <button className="link small" onMouseDown={(e) => e.stopPropagation()} onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
        {t("conn.tipHow")}
      </button>
      <button
        className="icon-btn tiny"
        title={t("common.close")}
        onClick={() => {
          writeJson(TIP_KEY, true);
          setOff(true);
        }}
      >
        <X size={13} />
      </button>
    </div>
  );
}
