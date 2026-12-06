// A project's shared folder on Google Drive: files, and who is invited.
// Kero lists, creates, uploads and invites; the editing itself happens in Google Docs in the browser.
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  KeyRound,
  LayoutList,
  Link2,
  Loader2,
  Music,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Table,
  Trash2,
  Unlink,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import { api, errorText } from "../../lib/api";
import {
  driveLook,
  EMAIL_SHAPE,
  fileSize,
  folderUrl,
  fullDrive,
  hasDrive,
  parseDriveError,
  parseFolderId,
  type DriveFile,
  type DriveKind,
  type DriveLook,
  type DrivePerson,
  type DriveRole,
  type FolderLink,
} from "../../lib/drive";
import type { AppInfo, GoogleAccount, Project } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { showToast } from "../../components/Toast";
import "./share.css";

// The backend's Drive error codes (src-tauri/src/google/drive.rs) in the reader's language.
const ERR_TEXT: Record<string, TKey> = {
  no_account: "collab.err.no_account",
  not_granted: "collab.err.not_granted",
  expired: "collab.err.expired",
  network: "collab.err.network",
  not_enabled: "collab.err.not_enabled",
  quota: "collab.err.quota",
  rate: "collab.err.rate",
  not_found: "collab.err.not_found",
  forbidden: "collab.err.forbidden",
  invite: "collab.err.invite",
  bad_link: "collab.badLink",
  no_name: "collab.err.no_name",
  bad_email: "collab.badEmail",
  not_folder: "collab.err.not_folder",
  file: "collab.err.file",
  upload: "collab.err.upload",
  wrong_account: "collab.err.wrong_account",
  unticked: "collab.err.unticked",
};

/** An error to show: its code (empty when it is not a Drive error) and the sentence. */
interface Problem {
  code: string;
  text: string;
}

/** Turns what a Drive call threw into a sentence; `account` is the one the call was made for. */
function useProblem(): (e: unknown, account?: string) => Problem {
  const { t } = useI18n();
  return (e, account = "") => {
    const d = parseDriveError(e);
    if (!d) return { code: "", text: errorText(e) };
    const key: TKey = d.code === "forbidden" && d.detail ? "collab.err.forbiddenWhy" : (ERR_TEXT[d.code] ?? "collab.err.other");
    return { code: d.code, text: t(key, { detail: d.detail, account }).trim() };
  };
}

const ROLES: DriveRole[] = ["writer", "commenter", "reader"];
const ROLE_LABEL: Record<string, TKey> = {
  owner: "collab.role.owner",
  organizer: "collab.role.manager",
  fileOrganizer: "collab.role.manager",
  writer: "collab.role.writer",
  commenter: "collab.role.commenter",
  reader: "collab.role.reader",
};
const NEW_KINDS: { kind: DriveKind; label: TKey; title: TKey; untitled: TKey; icon: typeof Folder }[] = [
  { kind: "doc", label: "collab.newDoc", title: "collab.newDocTitle", untitled: "collab.untitledDoc", icon: FileText },
  { kind: "sheet", label: "collab.newSheet", title: "collab.newSheetTitle", untitled: "collab.untitledSheet", icon: Table },
  { kind: "slides", label: "collab.newSlides", title: "collab.newSlidesTitle", untitled: "collab.untitledSlides", icon: LayoutList },
  { kind: "folder", label: "collab.newSubfolder", title: "collab.newSubfolderTitle", untitled: "collab.untitledFolder", icon: FolderPlus },
];
const LOOK_ICON: Record<DriveLook, typeof Folder> = {
  folder: Folder,
  doc: FileText,
  sheet: Table,
  slides: LayoutList,
  pdf: FileText,
  image: ImageIcon,
  video: Video,
  audio: Music,
  zip: Package,
  code: FileCode,
  file: FileText,
};

function ago(iso: string, lang: string): string {
  const at = Date.parse(iso);
  if (!at) return "";
  const m = Math.max(0, Math.round((Date.now() - at) / 60000));
  const rtf = new Intl.RelativeTimeFormat(lang === "zh" ? "zh-CN" : lang, { numeric: "auto" });
  if (m < 60) return rtf.format(-m, "minute");
  if (m < 1440) return rtf.format(-Math.round(m / 60), "hour");
  if (m < 43200) return rtf.format(-Math.round(m / 1440), "day");
  return new Date(at).toLocaleDateString();
}

const openInBrowser = (url: string) => void api.openUrl(url).catch((e) => showToast({ text: errorText(e) }));

/** Where "Open in Drive" goes: the saved link when it is Google's, else the folder's usual address. */
const linkUrl = (link: FolderLink) => (/^https:\/\/(drive|docs)\.google\.com\//.test(link.url) ? link.url : folderUrl(link.folderId));

interface Props {
  project: Project;
  info: AppInfo;
  onSave: (p: Project) => void | Promise<void>;
  /** An account's permissions changed here ("Allow Google Drive"): the app's copy of the info. */
  onInfo?: (info: AppInfo) => void;
  onOpenSettings?: () => void;
}

export function ProjectShare({ project, info, onSave, onInfo, onOpenSettings }: Props) {
  const [live, setLive] = useState(info);
  // The app's copy of the accounts can be older than a permission given on this tab: ask again.
  useEffect(() => {
    let alive = true;
    setLive(info);
    api
      .getAppInfo()
      .then((i) => alive && setLive(i))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [info]);
  const gotInfo = (i: AppInfo) => {
    setLive(i);
    onInfo?.(i);
  };

  const link = project.drive;
  if (!link) return <Connect key={project.id} project={project} accounts={live.accounts} onSave={onSave} onInfo={gotInfo} onOpenSettings={onOpenSettings} />;
  if (link.linkOnly) return <LinkedFolder key={`${project.id}:${link.folderId}`} project={project} link={link} accounts={live.accounts} onSave={onSave} />;
  return (
    <SharedFolder
      key={`${project.id}:${link.folderId}`}
      project={project}
      link={link}
      account={live.accounts.find((a) => a.email === link.account)}
      onSave={onSave}
      onInfo={gotInfo}
      onOpenSettings={onOpenSettings}
    />
  );
}

/** "Go to Settings": the sentence, and the button when this tab was given a way there. */
function SettingsHint({ text, onOpenSettings }: { text: string; onOpenSettings?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="banner warn">
      <span>{text}</span>
      {onOpenSettings && (
        <button className="btn small" onClick={onOpenSettings}>
          <Settings size={13} /> {t("collab.openSettings")}
        </button>
      )}
    </div>
  );
}

/**
 * The account has not allowed Drive yet, or only the narrow permission of 1.5.0 test version 1
 * (`wider`): one sentence and the button that asks Google.
 */
function AllowDrive({ account, onInfo, onDone, wider }: { account: string; onInfo: (i: AppInfo) => void; onDone?: () => void; wider?: boolean }) {
  const { t } = useI18n();
  const problem = useProblem();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allow = async () => {
    setBusy(true);
    setError(null);
    try {
      onInfo(await api.googleDriveGrant(account));
      onDone?.();
    } catch (e) {
      setError(problem(e, account).text);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="share-allow">
      <span className="muted small">{t(wider ? "collab.needFullDrive" : "collab.needDrive", { account })}</span>
      <button className="btn primary" disabled={busy} onClick={() => void allow()}>
        {busy ? <Loader2 size={14} className="spin" /> : <KeyRound size={14} />} {busy ? t("collab.allowing") : t("collab.allow")}
      </button>
      {error && <div className="banner error pre">{error}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- not connected

/** The two ways to get a folder: make a new one with a Google account, or keep the link of an existing one. */
function Connect({
  project,
  accounts,
  onSave,
  onInfo,
  onOpenSettings,
}: {
  project: Project;
  accounts: GoogleAccount[];
  onSave: Props["onSave"];
  onInfo: (i: AppInfo) => void;
  onOpenSettings?: () => void;
}) {
  const { t } = useI18n();
  const [picked, setPicked] = useState("");
  // The one you picked; else one that already allowed Drive; else the first.
  const account: GoogleAccount | undefined = accounts.find((a) => a.email === picked) ?? accounts.find((a) => fullDrive(a)) ?? accounts.find((a) => hasDrive(a)) ?? accounts[0];
  // An existing folder can be opened only by an account that sees the whole Drive; "" when it does not.
  const whole = account && fullDrive(account) ? account.email : "";

  return (
    <div className="proj-pane">
      <section className="card share-connect">
        <h3>
          <Users size={16} /> {t("collab.connectTitle")}
        </h3>
        <span className="muted small">{t("collab.connectLede")}</span>
        <div className="share-ways">
          <div className="share-way">
            <b>
              <FolderPlus size={14} /> {t("collab.newFolder")}
            </b>
            {!account ? (
              <SettingsHint text={t("collab.noAccount")} onOpenSettings={onOpenSettings} />
            ) : (
              <>
                <label className="share-account">
                  <span className="muted small">{t("collab.account")}</span>
                  {accounts.length > 1 ? (
                    <select className="share-select" value={account.email} onChange={(e) => setPicked(e.target.value)}>
                      {accounts.map((a) => (
                        <option key={a.email} value={a.email}>
                          {a.email}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <b>{account.email}</b>
                  )}
                </label>
                {fullDrive(account) ? (
                  <CreateFolder key={account.email} project={project} account={account.email} onSave={onSave} />
                ) : (
                  <AllowDrive key={account.email} account={account.email} onInfo={onInfo} wider={hasDrive(account)} />
                )}
              </>
            )}
          </div>
          <div className="share-way">
            <b>
              <Link2 size={14} /> {t("collab.existing")}
            </b>
            <LinkFolder key={whole} project={project} account={whole} onSave={onSave} />
          </div>
        </div>
      </section>
    </div>
  );
}

/** A new folder in the account's Drive, named after the project. */
function CreateFolder({ project, account, onSave }: { project: Project; account: string; onSave: Props["onSave"] }) {
  const { t } = useI18n();
  const problem = useProblem();
  const [name, setName] = useState(`Kero · ${project.name}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const f = await api.driveFolderCreate(account, name.trim());
      await onSave({ ...project, drive: { account, folderId: f.id, name: f.name, url: f.webViewLink || folderUrl(f.id) } });
    } catch (e) {
      setError(problem(e, account).text);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <span className="muted small">{t("collab.newFolderHint")}</span>
      <input className="share-input" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn primary" disabled={!name.trim() || busy}>
        {busy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} {t("collab.create")}
      </button>
      {error && <div className="banner error pre">{error}</div>}
    </form>
  );
}

/**
 * A folder that exists already, from its link. Kero opens it only with an account that sees
 * the whole Drive (`account`); without one it keeps the link and asks Google nothing.
 */
function LinkFolder({ project, account, onSave }: { project: Project; account: string; onSave: Props["onSave"] }) {
  const { t } = useI18n();
  const problem = useProblem();
  const [pasted, setPasted] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async () => {
    const id = parseFolderId(pasted);
    if (!id) {
      setError(t("collab.badLink"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let drive: FolderLink;
      if (account) {
        const f = await api.driveFolderGet(account, id);
        drive = { account, folderId: f.id, name: f.name, url: f.webViewLink || folderUrl(f.id) };
      } else {
        const url = pasted.trim();
        // The pasted link as it is (it may carry a key that old shared folders need), when it is Drive's.
        drive = { account: "", folderId: id, name: name.trim() || t("collab.linkDefault"), url: url.startsWith("https://drive.google.com/") ? url : folderUrl(id), linkOnly: true };
      }
      await onSave({ ...project, drive });
    } catch (e) {
      setError(problem(e, account).text);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void connect();
      }}
    >
      <span className="muted small">{t(account ? "collab.existingHint" : "collab.linkHint")}</span>
      <input className="share-input" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" />
      {!account && <input className="share-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("collab.linkName")} />}
      <button className="btn" disabled={!pasted.trim() || busy}>
        {busy ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />} {t(account ? "collab.connect" : "collab.keepLink")}
      </button>
      {error && <div className="banner error pre">{error}</div>}
    </form>
  );
}

// ---------------------------------------------------------------- a link only

/**
 * A folder kept as a link only (made by somebody else, before Kero could see the whole Drive).
 * An account signed in here that sees the whole Drive can open it in Kero.
 */
function LinkedFolder({ project, link, accounts, onSave }: { project: Project; link: FolderLink; accounts: GoogleAccount[]; onSave: Props["onSave"] }) {
  const { t } = useI18n();
  const problem = useProblem();
  const url = linkUrl(link);
  const able = accounts.filter((a) => fullDrive(a));
  const [picked, setPicked] = useState("");
  const account = able.find((a) => a.email === picked)?.email ?? able[0]?.email ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openHere = async () => {
    setBusy(true);
    setError(null);
    try {
      const f = await api.driveFolderGet(account, link.folderId);
      await onSave({ ...project, drive: { account, folderId: f.id, name: f.name, url: f.webViewLink || url } });
    } catch (e) {
      setError(problem(e, account).text);
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    if (await api.confirm(t("collab.disconnectConfirm", { name: link.name }))) void onSave({ ...project, drive: undefined });
  };

  return (
    <div className="proj-pane">
      <section className="card share-head">
        <div className="row gap">
          <FolderOpen size={18} />
          <button className="link share-name" onClick={() => openInBrowser(url)}>
            {link.name}
          </button>
          <span className="chip tiny">{t("collab.linkOnlyChip")}</span>
          <span className="spacer" />
          <button className="btn small primary" onClick={() => openInBrowser(url)}>
            <ExternalLink size={13} /> {t("collab.openInDrive")}
          </button>
          <button className="btn small ghost" title={t("collab.disconnectHint")} onClick={() => void disconnect()}>
            <Unlink size={13} /> {t("collab.disconnect")}
          </button>
        </div>
        <span className="muted small">{t("collab.linkOnly")}</span>
        {account && (
          <div className="share-allow">
            <span className="muted small">{t("collab.openHereHint")}</span>
            <div className="row gap">
              {able.length > 1 && (
                <select className="share-select" value={account} onChange={(e) => setPicked(e.target.value)}>
                  {able.map((a) => (
                    <option key={a.email} value={a.email}>
                      {a.email}
                    </option>
                  ))}
                </select>
              )}
              <button className="btn primary" disabled={busy} onClick={() => void openHere()}>
                {busy ? <Loader2 size={14} className="spin" /> : <FolderOpen size={14} />} {t("collab.openHere", { account })}
              </button>
            </div>
            {error && <div className="banner error pre">{error}</div>}
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- connected

function SharedFolder({
  project,
  link,
  account,
  onSave,
  onInfo,
  onOpenSettings,
}: {
  project: Project;
  link: FolderLink;
  /** The account the folder was connected with, when it is signed in on this computer. */
  account: GoogleAccount | undefined;
  onSave: Props["onSave"];
  onInfo: (i: AppInfo) => void;
  onOpenSettings?: () => void;
}) {
  const { t } = useI18n();
  const problem = useProblem();
  const ready = hasDrive(account);
  const [tick, setTick] = useState(0);
  const [root, setRoot] = useState<DriveFile | null>(null);
  const [failure, setError] = useState<Problem | null>(null);
  // An error of an earlier look says nothing once the account lost (or never had) Drive.
  const error = ready ? failure : null;
  const [loading, setLoading] = useState(false);
  const retry = () => setTick((n) => n + 1);

  // The folder itself: that it still exists, its name today, and what this account may do in it.
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .driveFolderGet(link.account, link.folderId)
      .then((f) => alive && setRoot(f))
      .catch((e) => alive && setError(problem(e, link.account)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [ready, link.account, link.folderId, tick]);

  const url = root?.webViewLink || linkUrl(link);
  const disconnect = async () => {
    if (await api.confirm(t("collab.disconnectConfirm", { name: link.name }))) void onSave({ ...project, drive: undefined });
  };
  // Kero cannot open the folder any more: the link is still worth keeping.
  const keepLink = () => void onSave({ ...project, drive: { ...link, account: "", linkOnly: true } });

  return (
    <div className="proj-pane">
      <section className="card share-head">
        <div className="row gap">
          <FolderOpen size={18} />
          <button className="link share-name" onClick={() => openInBrowser(url)}>
            {root?.name ?? link.name}
          </button>
          <span className="chip tiny">{link.account}</span>
          <span className="spacer" />
          {ready && (
            <button className="icon-btn" title={t("common.refresh")} onClick={retry}>
              {loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
            </button>
          )}
          <button className="btn small ghost" onClick={() => openInBrowser(url)}>
            <ExternalLink size={13} /> {t("collab.openInDrive")}
          </button>
          <button className="btn small ghost" title={t("collab.disconnectHint")} onClick={() => void disconnect()}>
            <Unlink size={13} /> {t("collab.disconnect")}
          </button>
        </div>
        <span className="muted small">{t("collab.editHint")}</span>
        {!account && <SettingsHint text={t("collab.otherAccount", { account: link.account })} onOpenSettings={onOpenSettings} />}
        {account && !ready && <AllowDrive account={account.email} onInfo={onInfo} />}
        {account && ready && !fullDrive(account) && !error && <AllowDrive account={account.email} onInfo={onInfo} onDone={retry} wider />}
        {error?.code === "not_granted" && account ? (
          <AllowDrive account={account.email} onInfo={onInfo} onDone={retry} />
        ) : (
          error && (
            <div className="banner error pre">
              <span>{error.text}</span>
              {(error.code === "expired" || error.code === "no_account") && onOpenSettings && (
                <button className="btn small" onClick={onOpenSettings}>
                  <Settings size={13} /> {t("collab.openSettings")}
                </button>
              )}
              {error.code === "not_found" && (
                <button className="btn small" onClick={keepLink}>
                  <Link2 size={13} /> {t("collab.keepLinkOnly")}
                </button>
              )}
              <button className="btn small" onClick={retry}>
                {t("collab.retry")}
              </button>
            </div>
          )
        )}
        {ready && !root && !error && (
          <span className="muted small share-loading">
            <Loader2 size={13} className="spin" /> {t("common.loading")}
          </span>
        )}
      </section>

      {ready && root && !error && (
        <>
          <People account={link.account} folderId={root.id} canShare={root.canShare} tick={tick} />
          <Files account={link.account} root={root} full={fullDrive(account)} tick={tick} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- people

function People({ account, folderId, canShare, tick }: { account: string; folderId: string; canShare: boolean; tick: number }) {
  const { t } = useI18n();
  const problem = useProblem();
  const [list, setList] = useState<DrivePerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<DriveRole>("writer");
  const [message, setMessage] = useState("");
  const [inviting, setInviting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .drivePermissions(account, folderId)
      .then((l) => alive && setList(l))
      .catch((e) => alive && setError(problem(e, account).text));
    return () => {
      alive = false;
    };
  }, [account, folderId, tick, again]);

  const nameOf = (p: DrivePerson) => (p.type === "anyone" ? t("collab.anyone") : p.type === "domain" ? t("collab.domain", { name: p.displayName }) : p.displayName || p.email);

  const invite = async () => {
    const to = email.trim();
    if (!EMAIL_SHAPE.test(to)) {
      setFormError(t("collab.badEmail"));
      return;
    }
    if (list?.some((p) => p.email.toLowerCase() === to.toLowerCase())) {
      setFormError(t("collab.already", { email: to }));
      return;
    }
    setInviting(true);
    setFormError(null);
    try {
      const p = await api.driveInvite(account, folderId, to, role, message.trim() || undefined);
      setList((l) => [...(l ?? []).filter((x) => x.id !== p.id), p]);
      setEmail("");
      setMessage("");
      showToast({ text: t("collab.invited", { email: to }) });
    } catch (e) {
      setFormError(problem(e, account).text);
    } finally {
      setInviting(false);
    }
  };

  const changeRole = async (p: DrivePerson, next: DriveRole) => {
    setBusyId(p.id);
    try {
      const changed = await api.driveSetRole(account, folderId, p.id, next);
      setList((l) => (l ?? []).map((x) => (x.id === p.id ? changed : x)));
    } catch (e) {
      showToast({ text: problem(e, account).text });
    } finally {
      setBusyId("");
    }
  };

  const remove = async (p: DrivePerson) => {
    if (!(await api.confirm(t("collab.removeConfirm", { name: nameOf(p) })))) return;
    setBusyId(p.id);
    try {
      await api.driveUnshare(account, folderId, p.id);
      setList((l) => (l ?? []).filter((x) => x.id !== p.id));
    } catch (e) {
      showToast({ text: problem(e, account).text });
    } finally {
      setBusyId("");
    }
  };

  return (
    <section className="card">
      <div className="subsection-head">
        <h3>
          <Users size={15} /> {t("collab.people")} {list && <em className="share-count">{list.length}</em>}
        </h3>
      </div>

      {canShare ? (
        <form
          className="share-invite"
          onSubmit={(e) => {
            e.preventDefault();
            void invite();
          }}
        >
          <input className="share-input share-invite-email" inputMode="email" autoCapitalize="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("collab.inviteEmail")} />
          <select className="share-select" value={role} onChange={(e) => setRole(e.target.value as DriveRole)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(ROLE_LABEL[r])}
              </option>
            ))}
          </select>
          <input className="share-input share-invite-message" value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("collab.inviteMessage")} />
          <button className="btn primary" disabled={!email.trim() || inviting}>
            {inviting ? <Loader2 size={14} className="spin" /> : <UserPlus size={14} />} {t("collab.invite")}
          </button>
        </form>
      ) : (
        <span className="muted small">{t("collab.cantShare")}</span>
      )}
      {formError && <div className="small-error share-form-error">{formError}</div>}

      {error && (
        <div className="banner error pre">
          <span>{error}</span>
          <button className="btn small" onClick={() => setAgain((n) => n + 1)}>
            {t("collab.retry")}
          </button>
        </div>
      )}
      {!list && !error && (
        <span className="muted small share-loading">
          <Loader2 size={13} className="spin" /> {t("common.loading")}
        </span>
      )}
      {list && (
        <ul className="share-people">
          {list.map((p) => {
            const self = !!p.email && p.email.toLowerCase() === account.toLowerCase();
            const editable = canShare && !self && ROLES.includes(p.role as DriveRole);
            const name = nameOf(p);
            return (
              <li key={p.id}>
                {p.photo ? <img className="share-avatar" src={p.photo} alt="" referrerPolicy="no-referrer" /> : <span className="avatar share-avatar">{(name[0] ?? "?").toUpperCase()}</span>}
                <div className="share-person">
                  <span className="share-person-name">
                    {name}
                    {self && <span className="chip tiny">{t("collab.you")}</span>}
                  </span>
                  {p.email && p.email !== name && <span className="muted small">{p.email}</span>}
                </div>
                {editable ? (
                  <select className="share-select" value={p.role} disabled={busyId === p.id} onChange={(e) => void changeRole(p, e.target.value as DriveRole)}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {t(ROLE_LABEL[r])}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="muted small nowrap">{t(ROLE_LABEL[p.role] ?? "collab.role.reader")}</span>
                )}
                {editable ? (
                  <button className="icon-btn danger" title={t("collab.remove")} disabled={busyId === p.id} onClick={() => void remove(p)}>
                    {busyId === p.id ? <Loader2 size={14} className="spin" /> : <X size={14} />}
                  </button>
                ) : (
                  <span className="share-no-action" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- files

interface Crumb {
  id: string;
  name: string;
  canEdit: boolean;
}

/** `full`: the account sees everything in the folder, not only what was added through Kero. */
function Files({ account, root, full, tick }: { account: string; root: DriveFile; full: boolean; tick: number }) {
  const { t, lang } = useI18n();
  const problem = useProblem();
  // Subfolders opened below the project's folder, outermost first.
  const [path, setPath] = useState<Crumb[]>([]);
  const here: Crumb = path.length ? path[path.length - 1] : { id: root.id, name: root.name, canEdit: root.canEdit };
  const [list, setList] = useState<DriveFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [creating, setCreating] = useState<DriveKind | null>(null);
  const [renaming, setRenaming] = useState<DriveFile | null>(null);
  const [uploading, setUploading] = useState("");
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .driveList(account, here.id)
      .then((l) => alive && setList(l))
      .catch((e) => {
        if (!alive) return;
        setList(null);
        setError(problem(e, account).text);
      });
    return () => {
      alive = false;
    };
  }, [account, here.id, tick, again]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);

  /** Show the first `depth` opened subfolders (0 = the project's folder). */
  const goTo = (depth: number) => {
    if (depth === path.length) return;
    setList(null);
    setPath(path.slice(0, depth));
  };
  const enter = (f: DriveFile) => {
    setList(null);
    setPath([...path, { id: f.id, name: f.name, canEdit: f.canEdit }]);
  };

  const create = async (kind: DriveKind, name: string) => {
    const f = await api.driveCreate(account, here.id, kind, name);
    setAgain((n) => n + 1);
    // A new document is made to be written in: open it right away.
    if (kind !== "folder") openInBrowser(f.webViewLink);
  };
  const rename = async (file: DriveFile, name: string) => {
    const f = await api.driveRename(account, file.id, name);
    setList((l) => (l ?? []).map((x) => (x.id === f.id ? f : x)));
  };
  const trash = async (f: DriveFile) => {
    if (!(await api.confirm(t("collab.trashConfirm", { name: f.name })))) return;
    try {
      await api.driveTrash(account, f.id);
      setList((l) => (l ?? []).filter((x) => x.id !== f.id));
      showToast({ text: t("collab.trashed") });
    } catch (e) {
      showToast({ text: problem(e, account).text });
    }
  };
  const copyLink = (f: DriveFile) =>
    void navigator.clipboard?.writeText(f.webViewLink).then(
      () => showToast({ text: t("collab.copied") }),
      () => {},
    );

  const upload = async () => {
    const folder = here.id;
    let paths: string[] = [];
    try {
      paths = await api.pickFiles(t("collab.uploadTitle"));
    } catch (e) {
      showToast({ text: errorText(e) });
    }
    if (!paths.length) return;
    setFailed(null);
    const errors: string[] = [];
    for (let i = 0; i < paths.length; i++) {
      const name = paths[i].split(/[\\/]/).pop() || paths[i];
      setUploading(paths.length > 1 ? `${name} (${i + 1}/${paths.length})` : name);
      try {
        await api.driveUpload(account, folder, paths[i]);
      } catch (e) {
        errors.push(`${name}: ${problem(e, account).text}`);
      }
    }
    setUploading("");
    if (errors.length) setFailed(errors.join("\n"));
    if (errors.length < paths.length) showToast({ text: t("collab.uploaded", { n: paths.length - errors.length }) });
    setAgain((n) => n + 1);
  };

  const making = NEW_KINDS.find((k) => k.kind === creating);

  return (
    <section className="card">
      <div className="subsection-head share-files-head">
        <h3>
          <Folder size={15} /> {t("collab.files")}
        </h3>
        <div className="share-crumbs">
          <button className="link" disabled={!path.length} onClick={() => goTo(0)}>
            {root.name}
          </button>
          {path.map((c, i) => (
            <span key={c.id} className="share-crumb">
              <ChevronRight size={12} />
              <button className="link" disabled={i === path.length - 1} onClick={() => goTo(i + 1)}>
                {c.name}
              </button>
            </span>
          ))}
        </div>
        <span className="spacer" />
        {here.canEdit && (
          <>
            <button className="btn small" disabled={!!uploading} onClick={() => void upload()}>
              {uploading ? <Loader2 size={13} className="spin" /> : <Upload size={13} />} {t("collab.upload")}
            </button>
            <div className="menu-wrap" ref={menuRef}>
              <button className="btn small primary" onClick={() => setMenu((m) => !m)}>
                <Plus size={13} /> {t("collab.new")} <ChevronDown size={12} />
              </button>
              {menu && (
                <div className="menu right">
                  {NEW_KINDS.map((k) => (
                    <button
                      key={k.kind}
                      onClick={() => {
                        setMenu(false);
                        setCreating(k.kind);
                      }}
                    >
                      <k.icon size={14} /> {t(k.label)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {!full && (
        <div className="share-note">
          <span className="muted small">{t("collab.fileMode")}</span>
          <button className="btn small ghost" onClick={() => openInBrowser(folderUrl(here.id))}>
            <ExternalLink size={13} /> {t("collab.openInDrive")}
          </button>
        </div>
      )}
      {!here.canEdit && <span className="muted small">{t("collab.readOnly")}</span>}
      {uploading && (
        <span className="muted small share-loading">
          <Loader2 size={13} className="spin" /> {t("collab.uploading", { name: uploading })}
        </span>
      )}
      {failed && (
        <div className="banner error pre">
          <span>
            {t("collab.uploadFailed")}
            {"\n"}
            {failed}
          </span>
          <button className="icon-btn" title={t("common.close")} onClick={() => setFailed(null)}>
            <X size={14} />
          </button>
        </div>
      )}
      {error && (
        <div className="banner error pre">
          <span>{error}</span>
          <button className="btn small" onClick={() => setAgain((n) => n + 1)}>
            {t("collab.retry")}
          </button>
        </div>
      )}
      {!list && !error && (
        <span className="muted small share-loading">
          <Loader2 size={13} className="spin" /> {t("common.loading")}
        </span>
      )}
      {list && list.length === 0 && here.canEdit && <p className="muted small share-empty">{t(full ? "collab.empty" : "collab.emptyKero")}</p>}
      {list && list.length > 0 && (
        <ul className="share-files">
          {list.map((f) => {
            const look = driveLook(f);
            const Icon = LOOK_ICON[look];
            const meta = [f.lastModifyingUser, ago(f.modifiedTime, lang), f.size != null ? fileSize(f.size) : ""].filter(Boolean).join(" · ");
            return (
              <li key={f.id}>
                <span className={`share-ico ${look}`}>
                  <Icon size={16} />
                </span>
                <button className="share-file-name" title={f.name} onClick={() => (f.folder ? enter(f) : openInBrowser(f.webViewLink))}>
                  {f.name}
                </button>
                <span className="muted small nowrap">{meta}</span>
                <span className="share-file-actions">
                  {f.folder && (
                    <button className="icon-btn" title={t("collab.openInDrive")} onClick={() => openInBrowser(f.webViewLink)}>
                      <ExternalLink size={14} />
                    </button>
                  )}
                  <button className="icon-btn" title={t("collab.copyLink")} onClick={() => copyLink(f)}>
                    <Link2 size={14} />
                  </button>
                  {f.canEdit && (
                    <button className="icon-btn" title={t("common.rename")} onClick={() => setRenaming(f)}>
                      <Pencil size={14} />
                    </button>
                  )}
                  {f.canEdit && (
                    <button className="icon-btn danger" title={t("collab.trash")} onClick={() => void trash(f)}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {making && <NameModal title={t(making.title)} initial={t(making.untitled)} ok={t("collab.create")} onClose={() => setCreating(null)} onSubmit={(name) => create(making.kind, name)} />}
      {renaming && <NameModal title={t("common.rename")} initial={renaming.name} ok={t("common.save")} onClose={() => setRenaming(null)} onSubmit={(name) => rename(renaming, name)} />}
    </section>
  );
}

/** Ask for a name (a new file, a rename); stays open with the error when Google refuses. */
function NameModal({ title, initial, ok, onClose, onSubmit }: { title: string; initial: string; ok: string; onClose: () => void; onSubmit: (name: string) => Promise<void> }) {
  const { t } = useI18n();
  const problem = useProblem();
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(name.trim());
      onClose();
    } catch (e) {
      setError(problem(e).text);
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2>{title}</h2>
        <label className="field">
          {t("collab.name")}
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
        </label>
        {error && <div className="banner error pre">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" disabled={!name.trim() || busy}>
            {busy && <Loader2 size={14} className="spin" />} {ok}
          </button>
        </div>
      </form>
    </div>
  );
}
