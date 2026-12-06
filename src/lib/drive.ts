// A project's shared folder on Google Drive: the shapes the backend returns, a few helpers,
// and the browser preview's pretend Drive.
import type { Api } from "./api";
import type { AppInfo, GoogleAccount, Project } from "./types";

/**
 * What 1.5.0 test version 1 asked for: only what was made through Kero (the folder it creates,
 * its people, the files added through Kero). Such an account still works, with that limit.
 */
const FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
/** Everything in the account's Drive: what Kero asks for now. */
const FULL_SCOPE = "https://www.googleapis.com/auth/drive";
/**
 * What "Allow Google Drive" gives an account, here and in the preview: the same as
 * `DRIVE_SCOPE` of src-tauri/src/google/drive.rs.
 */
export const DRIVE_SCOPE = FULL_SCOPE;

/** Whether this Google account allowed Kero to use its Drive. */
export const hasDrive = (a: GoogleAccount | undefined): boolean => !!a?.scopes?.some((s) => s === FILE_SCOPE || s === FULL_SCOPE);

/**
 * Whether Kero sees everything in this account's Drive. Without it (only `drive.file`, from
 * 1.5.0 test version 1) a folder somebody else made can only be kept as a link, and a folder's
 * list holds only the files added through Kero: such an account is asked to allow Drive again.
 */
export const fullDrive = (a: GoogleAccount | undefined): boolean => !!a?.scopes?.includes(FULL_SCOPE);

/** What a project remembers of its folder (`Project.drive`). */
export type FolderLink = NonNullable<Project["drive"]>;

export type DriveKind = "doc" | "sheet" | "slides" | "folder";
export type DriveRole = "writer" | "commenter" | "reader";

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  folder: boolean;
  /** RFC 3339. */
  modifiedTime: string;
  /** Bytes; null for folders and Google Docs. */
  size: number | null;
  webViewLink: string;
  iconLink: string;
  /** Name of who changed it last. */
  lastModifyingUser: string;
  owners: string[];
  canEdit: boolean;
  /** This account may invite people to it. */
  canShare: boolean;
}

export interface DrivePerson {
  /** The permission's id (what changing the role and removing take). */
  id: string;
  email: string;
  displayName: string;
  /** "owner" | "organizer" | "fileOrganizer" | "writer" | "commenter" | "reader" */
  role: string;
  /** "user" | "group" | "domain" | "anyone" */
  type: string;
  photo: string;
}

const MIME = {
  folder: "application/vnd.google-apps.folder",
  doc: "application/vnd.google-apps.document",
  sheet: "application/vnd.google-apps.spreadsheet",
  slides: "application/vnd.google-apps.presentation",
} as const;

/** The folder id in a pasted Drive link (or a bare id); null when there is none. */
export function parseFolderId(input: string): string | null {
  const s = input.trim();
  const m = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(s) ?? /[?&]id=([A-Za-z0-9_-]{10,})/.exec(s);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{10,}$/.test(s) ? s : null;
}

export const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;

/**
 * A Drive error from the backend: "drive:<code>", then sometimes Google's own words (or a
 * name) on a second line. Null for any other error.
 */
export function parseDriveError(e: unknown): { code: string; detail: string } | null {
  const text = typeof e === "string" ? e : e instanceof Error ? e.message : "";
  const m = /^drive:([a-z_]+)(?:\n([\s\S]*))?$/.exec(text);
  return m ? { code: m[1], detail: (m[2] ?? "").trim() } : null;
}

export type DriveLook = "folder" | "doc" | "sheet" | "slides" | "pdf" | "image" | "video" | "audio" | "zip" | "code" | "file";

/** What kind of file it is, for its icon. */
export function driveLook(f: Pick<DriveFile, "mimeType" | "name" | "folder">): DriveLook {
  const m = f.mimeType;
  if (f.folder) return "folder";
  if (m === MIME.doc || /wordprocessingml|msword/.test(m)) return "doc";
  if (m === MIME.sheet || /spreadsheetml|ms-excel|text\/csv/.test(m)) return "sheet";
  if (m === MIME.slides || /presentationml|ms-powerpoint/.test(m)) return "slides";
  if (m === "application/pdf") return "pdf";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  if (/zip|x-tar|gzip|x-7z|x-rar/.test(m)) return "zip";
  if (/\.(tex|bib|py|ipynb|m|r|jl|c|cpp|h|rs|js|ts|json|ya?ml|sh)$/i.test(f.name)) return "code";
  return "file";
}

/** "2.4 MB" */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------- browser preview

type DriveApi = Pick<
  Api,
  | "googleDriveGrant"
  | "driveFolderCreate"
  | "driveFolderGet"
  | "driveList"
  | "driveCreate"
  | "driveUpload"
  | "driveRename"
  | "driveTrash"
  | "drivePermissions"
  | "driveInvite"
  | "driveSetRole"
  | "driveUnshare"
>;

/**
 * The preview's pretend Drive, behaving like the real one with the whole Drive: the folders
 * made here, and any other folder id it is given (as a folder somebody shared, with files and
 * people of its own). `text` picks the sample text for the preview's
 * language, `nameOf` is the name of a signed-in sample account, `grant` marks an account as
 * allowed in the preview's app info and returns it.
 */
export function makeDriveMock(opts: {
  text: (zh: string, en: string, ja: string, ko?: string) => string;
  nameOf: (account: string) => string;
  grant: (account: string) => AppInfo;
}): DriveApi {
  const { text } = opts;
  const wait = <T,>(v: T, ms = 350) => new Promise<T>((r) => setTimeout(() => r(v), ms));
  const ago = (hours: number) => new Date(Date.now() - hours * 3600e3).toISOString();
  let next = 1;
  const newId = () => `1kEroPreview${String(next++).padStart(4, "0")}xYz`;

  type Kept = DriveFile & { parent: string };
  const files: Kept[] = [];
  const people = new Map<string, DrivePerson[]>();
  const tanaka = text("田中 健", "Ken Tanaka", "田中 健", "다나카 겐");
  const lin = text("林 雨", "Yu Lin", "林 雨", "린 위");

  const make = (parent: string, name: string, mimeType: string, by: string, hours: number, size: number | null = null, owner = by): Kept => {
    const id = newId();
    const folder = mimeType === MIME.folder;
    const base = mimeType === MIME.doc ? "https://docs.google.com/document/d/" : mimeType === MIME.sheet ? "https://docs.google.com/spreadsheets/d/" : mimeType === MIME.slides ? "https://docs.google.com/presentation/d/" : "";
    const f: Kept = {
      id,
      name,
      mimeType,
      folder,
      modifiedTime: ago(hours),
      size,
      webViewLink: folder ? folderUrl(id) : base ? `${base}${id}/edit` : `https://drive.google.com/file/d/${id}/view`,
      iconLink: "",
      lastModifyingUser: by,
      owners: [owner],
      canEdit: true,
      canShare: true,
      parent,
    };
    files.push(f);
    return f;
  };

  /** Sample files and people for a new project folder, so the preview has something to show. */
  const fill = (root: string, account: string) => {
    const me = opts.nameOf(account);
    const figs = make(root, text("图表", "Figures", "図表", "그림"), MIME.folder, me, 30);
    make(figs.id, "success-rate.pdf", "application/pdf", me, 30, 184_320);
    make(figs.id, "setup-photo.jpg", "image/jpeg", me, 52, 2_411_520);
    make(root, text("论文草稿 v3", "Paper draft v3", "論文ドラフト v3", "논문 초안 v3"), MIME.doc, tanaka, 2, null, me);
    make(root, text("实验结果汇总", "Experiment results", "実験結果まとめ", "실험 결과 정리"), MIME.sheet, lin, 20, null, me);
    make(root, text("组会汇报 12 月", "Lab meeting slides, December", "ゼミ発表 12 月", "랩 미팅 발표 12월"), MIME.slides, me, 73);
    make(root, "reviews-round1.pdf", "application/pdf", me, 190, 912_384);
    people.set(root, [
      { id: "p-owner", email: account, displayName: me, role: "owner", type: "user", photo: "" },
      { id: "p-tanaka", email: "tanaka@lab.example.ac.jp", displayName: tanaka, role: "writer", type: "user", photo: "" },
      { id: "p-lin", email: "yu.lin@example.com", displayName: lin, role: "commenter", type: "user", photo: "" },
    ]);
  };

  /** A file or folder made here; anything else is not there. */
  const find = (id: string): Kept => {
    const f = files.find((x) => x.id === id);
    if (!f) throw new Error("drive:not_found");
    return f;
  };
  /** A folder that was shared with you: somebody else's, already holding their files. */
  const shared = (id: string, account: string): Kept => {
    const known = files.find((x) => x.id === id);
    if (known) return known;
    const owner = tanaka;
    const f = make("", text("田中的项目文件夹", "Ken's project folder", "田中さんのプロジェクト", "다나카의 프로젝트 폴더"), MIME.folder, owner, 6);
    f.id = id;
    f.webViewLink = folderUrl(id);
    make(id, text("数据分析 v2", "Data analysis v2", "データ解析 v2", "데이터 분석 v2"), MIME.sheet, owner, 6);
    make(id, "protocol.pdf", "application/pdf", lin, 40, 412_672, lin);
    people.set(id, [
      { id: "p-tanaka", email: "tanaka@lab.example.ac.jp", displayName: owner, role: "owner", type: "user", photo: "" },
      { id: "p-me", email: account, displayName: opts.nameOf(account), role: "writer", type: "user", photo: "" },
    ]);
    return f;
  };
  const plain = ({ parent: _parent, ...f }: Kept): DriveFile => f;
  const listOf = (id: string) => people.get(id) ?? [];

  return {
    googleDriveGrant: (account) => wait(opts.grant(account), 700),
    driveFolderCreate: async (account, name) => {
      const f = make("", name.trim(), MIME.folder, opts.nameOf(account), 0);
      fill(f.id, account);
      return wait(plain(f), 500);
    },
    driveFolderGet: async (account, folderId) => {
      const f = shared(folderId, account);
      if (!f.folder) throw new Error(`drive:not_folder\n${f.name}`);
      return wait(plain(f));
    },
    driveList: async (_account, folderId) => {
      find(folderId);
      const inside = files.filter((x) => x.parent === folderId);
      inside.sort((a, b) => Number(b.folder) - Number(a.folder) || b.modifiedTime.localeCompare(a.modifiedTime));
      return wait(inside.map((x) => plain(x)));
    },
    driveCreate: async (account, folderId, kind, name) => {
      find(folderId);
      return wait(plain(make(folderId, name.trim(), MIME[kind], opts.nameOf(account), 0)));
    },
    driveUpload: async (account, folderId, path) => {
      find(folderId);
      const name = path.split(/[\\/]/).pop() || "file";
      return wait(plain(make(folderId, name, /\.pdf$/i.test(name) ? "application/pdf" : "application/octet-stream", opts.nameOf(account), 0, 1_258_291)), 900);
    },
    driveRename: async (_account, fileId, name) => {
      const f = find(fileId);
      f.name = name.trim();
      f.modifiedTime = new Date().toISOString();
      return wait(plain(f));
    },
    driveTrash: async (_account, fileId) => {
      const i = files.findIndex((x) => x.id === fileId);
      if (i >= 0) files.splice(i, 1);
      return wait(undefined);
    },
    drivePermissions: async (_account, fileId) => {
      find(fileId);
      return wait([...listOf(fileId)]);
    },
    driveInvite: async (_account, fileId, email, role) => {
      find(fileId);
      const list = listOf(fileId).filter((p) => p.email !== email);
      const person: DrivePerson = { id: `p-${newId()}`, email, displayName: email.split("@")[0], role, type: "user", photo: "" };
      people.set(fileId, [...list, person]);
      return wait(person, 600);
    },
    driveSetRole: async (_account, fileId, permissionId, role) => {
      const person = listOf(fileId).find((p) => p.id === permissionId);
      if (!person) throw new Error("drive:not_found");
      person.role = role;
      return wait({ ...person });
    },
    driveUnshare: async (_account, fileId, permissionId) => {
      people.set(
        fileId,
        listOf(fileId).filter((p) => p.id !== permissionId),
      );
      return wait(undefined);
    },
  };
}
