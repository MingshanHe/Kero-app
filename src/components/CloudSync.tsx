// OneDrive / Dropbox for data-folder sync: sign in, the folder in the drive, and the options
// shared with GitHub sync (auto sync, interval, device name, PDFs).
import { useEffect, useState } from "react";
import { AlertTriangle, Cloud, Loader2, LogIn } from "lucide-react";
import { api, errorText } from "../lib/api";
import type { AppInfo, SyncWaiting } from "../lib/types";
import { useI18n, type TFn } from "../i18n";

export const PROVIDER_NAME = { github: "GitHub", onedrive: "OneDrive", dropbox: "Dropbox" } as const;

/** What a sync that stopped for many deletions would delete, and where (also used by the phone). */
export function waitingText(w: SyncWaiting, t: TFn, here: string, name: string): string {
  if (w.deleteLocal > 0 && w.deleteRemote > 0) return t("gsync.paused.both", { here, name, local: w.deleteLocal, remote: w.deleteRemote });
  if (w.deleteRemote > 0) return t("gsync.paused.remote", { here, name, n: w.deleteRemote });
  return t("gsync.paused.local", { here, name, n: w.deleteLocal });
}

/**
 * A cloud sync that stopped to ask (`SyncStatus.waiting`): many deletions at once (delete them,
 * or keep everything), or a cloud folder without any of the synced files (upload again).
 */
export function SyncWaitingBanner({ waiting, name, syncing }: { waiting: SyncWaiting; name: string; syncing: boolean }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<"keep" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const empty = waiting.reason === "empty";
  const here = t("gsync.here.computer");
  const resolve = async (choice: "keep" | "delete") => {
    if (choice === "delete" && !(await api.confirm(t("gsync.paused.deleteConfirm", { n: waiting.deleteLocal + waiting.deleteRemote })))) return;
    setError(null);
    setBusy(choice);
    try {
      await api.syncResolve({ choice, deleteLocal: waiting.deleteLocal, deleteRemote: waiting.deleteRemote });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="banner warn pre">
      <AlertTriangle size={14} />
      <div style={{ flex: 1 }}>
        <b>{empty ? t("gsync.empty.title") : t("gsync.paused.title")}</b>
        <p className="small">{empty ? t("gsync.empty.text", { name }) : `${waitingText(waiting, t, here, name)} ${t("gsync.paused.tail")}`}</p>
        <p className="small muted">{empty ? t("gsync.empty.hint.computer") : t("gsync.paused.keepHint")}</p>
        <div className="inline-row">
          <button className="btn small primary" onClick={() => void resolve("keep")} disabled={!!busy || syncing}>
            {busy === "keep" ? <Loader2 size={13} className="spin" /> : null} {empty ? t("gsync.empty.keep", { here }) : t("gsync.paused.keep")}
          </button>
          {!empty && (
            <button className="btn small danger-ghost" onClick={() => void resolve("delete")} disabled={!!busy || syncing}>
              {busy === "delete" ? <Loader2 size={13} className="spin" /> : null} {t("gsync.paused.delete")}
            </button>
          )}
        </div>
        {error && <p className="small">{error}</p>}
      </div>
    </div>
  );
}

export function CloudSyncCard({
  info,
  onInfo,
  provider,
  dataInCloudFolder,
}: {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
  provider: "onedrive" | "dropbox";
  dataInCloudFolder: boolean;
}) {
  const { t } = useI18n();
  const c = info.cloud;
  const gh = info.github;
  const name = PROVIDER_NAME[provider];
  const connected = c.connected && c.accountProvider === provider;
  const builtin = info.cloudBuiltin[provider];
  const savedOwn = provider === "dropbox" ? c.dropboxAppKey : c.onedriveClientId;
  const [own, setOwn] = useState(savedOwn);
  const [showOwn, setShowOwn] = useState(!builtin || !!savedOwn);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [folder, setFolder] = useState(c.folder);
  const [autoSync, setAutoSync] = useState(gh.autoSync);
  const [intervalMin, setIntervalMin] = useState(gh.intervalMin);
  const [syncPdfs, setSyncPdfs] = useState(gh.syncPdfs);
  const [deviceName, setDeviceName] = useState(gh.deviceName);

  useEffect(() => {
    setOwn(provider === "dropbox" ? c.dropboxAppKey : c.onedriveClientId);
    setShowOwn(!info.cloudBuiltin[provider] || !!(provider === "dropbox" ? c.dropboxAppKey : c.onedriveClientId));
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);
  useEffect(() => setFolder(c.folder), [c.folder]);

  const run = async (key: string, fn: () => Promise<AppInfo>) => {
    setError(null);
    setBusy(key);
    try {
      onInfo(await fn());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const connect = () => run("connect", () => api.cloudConnect(provider, showOwn ? own.trim() : ""));
  const disconnect = async () => {
    if (!(await api.confirm(t("cloud.disconnectConfirm", { name })))) return;
    await run("disconnect", () => api.cloudDisconnect());
  };
  const save = () => run("save", () => api.syncSettings({ provider, folder: folder.trim(), autoSync, intervalMin, syncPdfs, deviceName }));

  return (
    <section className="card cloud-card">
      <h3>
        <Cloud size={15} /> {t("cloud.title", { name })}
      </h3>
      <p className="muted">{t("cloud.desc", { name })}</p>
      {dataInCloudFolder && (
        <div className="banner warn">
          <AlertTriangle size={14} /> {t("sync.cloudWarn")}
        </div>
      )}

      {connected ? (
        <>
          <div className="account-row">
            <i style={{ background: provider === "dropbox" ? "#0061fe" : "#0a64d8" }} />
            <div className="account-main">
              <b>{c.account || name}</b>
              <span className="muted small">{t("cloud.connected", { name })}</span>
            </div>
            <button className="btn small danger-ghost" onClick={() => void disconnect()} disabled={!!busy}>
              {t("sync.disconnect")}
            </button>
          </div>
          <div className="field-row">
            <label className="field grow">
              <span>{t("cloud.folder")}</span>
              <div className="cloud-folder">
                <span className="muted">{t("cloud.appFolder")} / </span>
                <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="Kero Data" />
              </div>
            </label>
          </div>
          {folder.trim() !== c.folder && <p className="muted small">{t("cloud.folderChange")}</p>}
          <label className="check">
            <input type="checkbox" checked={autoSync} onChange={(e) => setAutoSync(e.target.checked)} /> {t("sync.auto")}
          </label>
          <div className="field-row">
            <label className="field">
              <span>{t("sync.interval")}</span>
              <select value={intervalMin} onChange={(e) => setIntervalMin(Number(e.target.value))} disabled={!autoSync}>
                {[5, 10, 30, 60].map((n) => (
                  <option key={n} value={n}>
                    {t("sync.minutes", { n })}
                  </option>
                ))}
              </select>
            </label>
            <label className="field grow">
              <span>{t("sync.deviceName")}</span>
              <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={syncPdfs} onChange={(e) => setSyncPdfs(e.target.checked)} /> {t("sync.pdfs")}
          </label>
          <p className="muted small">{t("cloud.pdfsHint")}</p>
          <div className="inline-row">
            <button className="btn primary" onClick={() => void save()} disabled={!!busy}>
              {busy === "save" ? <Loader2 size={14} className="spin" /> : null} {t("sync.save")}
            </button>
          </div>
        </>
      ) : (
        <>
          <ul className="help plain cloud-points">
            <li>{t("cloud.point1", { name })}</li>
            <li>{t("cloud.point2")}</li>
            <li>{t("cloud.point3")}</li>
          </ul>
          {provider === "onedrive" && <p className="muted small">{t("cloud.schoolNote")}</p>}
          {builtin && (
            <button className="link small" onClick={() => setShowOwn((s) => !s)}>
              {showOwn ? t("cloud.useBuiltin") : t("cloud.useOwn")}
            </button>
          )}
          {showOwn && (
            <>
              <ol className="help">
                {provider === "dropbox" ? (
                  <>
                    <li>
                      <a onClick={() => void api.openUrl("https://www.dropbox.com/developers/apps/create")}>Dropbox App Console → Create app</a> — {t("cloud.dbxHelp1")}
                    </li>
                    <li>{t("cloud.dbxHelp2")}</li>
                    <li>{t("cloud.dbxHelp3")}</li>
                  </>
                ) : (
                  <>
                    <li>
                      <a onClick={() => void api.openUrl("https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade")}>Microsoft Entra → App registrations</a> — {t("cloud.odHelp1")}
                    </li>
                    <li>{t("cloud.odHelp2")}</li>
                    <li>{t("cloud.odHelp3")}</li>
                  </>
                )}
              </ol>
              <label className="field">
                <span>{provider === "dropbox" ? "App key" : "Application (client) ID"}</span>
                <input value={own} onChange={(e) => setOwn(e.target.value)} placeholder={provider === "dropbox" ? "a1b2c3d4e5f6g7h" : "00000000-0000-0000-0000-000000000000"} />
              </label>
            </>
          )}
          <div className="inline-row">
            <button className="btn primary" onClick={() => void connect()} disabled={!!busy || (showOwn && !own.trim())}>
              {busy === "connect" ? <Loader2 size={14} className="spin" /> : <LogIn size={14} />} {t("cloud.connect", { name })}
            </button>
            {busy === "connect" && <span className="muted small">{t("cloud.waiting")}</span>}
          </div>
        </>
      )}
      {error && <div className="banner error pre">{error}</div>}
    </section>
  );
}
