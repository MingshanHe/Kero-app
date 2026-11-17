// Which files `dataRead` / `dataWrite` may touch: the same rules as `data_file` in
// src-tauri/src/workbench.rs. The browser preview checks them too, so a new folder that was
// forgotten in Rust fails in the preview as well (v1.0.0-beta.2: the pet couldn't be saved
// because pet/ was missing there). Keep the two lists the same.

const PREFIXES = ["focus/", "feeds/", "mail/", "calendar/", "pet/", "scholar/", "ui/", "social/"];
/** The message key: only the Rust side reads it (any case: macOS and Windows don't care). */
const denied = (rel: string) => rel.toLowerCase().startsWith("social/identity");
const FILES = [
  "journal/marks.json",
  "expenses/settings.json",
  "templates/meetings.json",
  "submissions/leaderboards.json",
  "submissions/watch.json",
  "library/venues.json",
];

const isId = (s: string | undefined) => !!s && s.length <= 64 && /^[A-Za-z0-9-]+$/.test(s);
const isVersionDir = (s: string | undefined) => !!s && /^v[1-9][0-9]{0,2}$/.test(s);

export function dataPathAllowed(rel: string): boolean {
  const parts = rel.split("/");
  const courseAnn = parts.length === 4 && parts[0] === "courses" && isId(parts[1]) && parts[2] === "files" && parts[3].endsWith(".ann.json");
  const review =
    parts.length === 6 && parts[0] === "projects" && isId(parts[1]) && parts[2] === "manuscripts" && isId(parts[3]) && isVersionDir(parts[4]) && parts[5] === "review.json";
  const okPrefix = (PREFIXES.some((p) => rel.startsWith(p)) && !denied(rel)) || FILES.includes(rel) || courseAnn || review;
  const safe = parts.every((seg) => seg !== "" && seg !== ".." && !seg.startsWith(".") && !seg.endsWith(".") && /^[A-Za-z0-9._-]+$/.test(seg));
  return okPrefix && safe;
}

/** Throws like the app does for a file outside the allowed folders. */
export function checkDataPath(rel: string): void {
  if (!dataPathAllowed(rel)) throw new Error(`不允许的文件：${rel}`);
}
