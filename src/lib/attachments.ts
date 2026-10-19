// Images, video, audio and other files inside notes (journal, weekly, notebook pages, ideas…).
// Files live next to the Markdown file in an "assets" folder and are linked by relative path,
// so they sync with the data folder and work on every computer.
import { api, isTauri } from "./api";
import { saveImage } from "./images";

const IMAGE_RE = /\.(png|jpe?g|gif|webp|bmp|heic|heif|avif|tiff?|svg)$/i;
const VIDEO_RE = /\.(mp4|m4v|mov|webm|ogv)$/i;
const AUDIO_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;

export type AssetKind = "image" | "video" | "audio" | "file";

export function assetKind(name: string): AssetKind {
  const n = name.split(/[?#]/)[0];
  if (IMAGE_RE.test(n)) return "image";
  if (VIDEO_RE.test(n)) return "video";
  if (AUDIO_RE.test(n)) return "audio";
  return "file";
}

/** "D:\\Kero" + "journal/2026/10" → "D:\\Kero\\journal\\2026\\10" (keeps the platform's separator). */
export function dataPath(dataDir: string, rel: string): string {
  const sep = dataDir.includes("\\") ? "\\" : "/";
  const clean = rel.replace(/^\/+/, "").split("/").filter(Boolean).join(sep);
  return `${dataDir.replace(/[\\/]+$/, "")}${clean ? sep + clean : ""}`;
}

/** Absolute path of a relative link ("assets/x.pdf") in a note whose folder is `base`. */
export function resolveLocal(base: string, href: string): string {
  let rel = href;
  try {
    rel = decodeURIComponent(href);
  } catch {
    /* keep as is */
  }
  return dataPath(base, rel);
}

/** A link we should open as a local file (no scheme, not an anchor). */
export function isLocalHref(href: string): boolean {
  return !!href && !href.startsWith("#") && !/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith("//");
}

const fileName = (p: string) => p.split(/[\\/]/).pop() || "file";

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

function imageType(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "png";
  return ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "svg" ? "image/svg+xml" : `image/${ext}`;
}

export interface SavedAsset {
  /** Relative path to put in the note, e.g. "assets/20261013-101500-figure.png". */
  rel: string;
  /** Original file name (shown in the link text). */
  name: string;
  kind: AssetKind;
}

/** Copy a file from disk into `dir` (a data-folder relative "…/assets"). Big photos are shrunk. */
export async function importPath(dir: string, path: string): Promise<SavedAsset> {
  const name = fileName(path);
  const kind = assetKind(name);
  if (kind === "image" && !/\.(gif|svg)$/i.test(name) && isTauri) {
    // Read, shrunk and written natively: nothing big passes through the web view.
    return { rel: await api.assetImportImage(dir, path), name, kind };
  }
  if (kind === "image" && !/\.(gif|svg)$/i.test(name)) {
    try {
      const b64 = await api.fileReadBase64(path);
      const rel = await saveImage(dir, base64ToBlob(b64, imageType(name)), name);
      return { rel, name, kind };
    } catch {
      /* very large or unreadable: copy as it is */
    }
  }
  return { rel: await api.assetImport(dir, path), name, kind };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Save a pasted / dropped file (from the clipboard or another app). */
export async function importBlob(dir: string, blob: Blob, name: string): Promise<SavedAsset> {
  const n = name || (blob.type.startsWith("image/") ? "image.png" : "file");
  const kind = blob.type.startsWith("image/") ? "image" : assetKind(n);
  if (kind === "image") return { rel: await saveImage(dir, blob, n), name: n, kind };
  if (blob.size > 50 * 1024 * 1024) throw new Error(`「${n}」> 50 MB`);
  return { rel: await api.assetWrite(dir, n, await blobToBase64(blob)), name: n, kind };
}

/** Escape a file name for use as Markdown link text. */
export const linkLabel = (s: string) => s.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim() || "file";
