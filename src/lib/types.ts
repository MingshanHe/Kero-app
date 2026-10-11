export interface GoogleAccount {
  email: string;
  name?: string | null;
  picture?: string | null;
  color: string;
}

export interface AppInfo {
  dataDir: string | null;
  hasGoogleClient: boolean;
  googleClientId: string;
  accounts: GoogleAccount[];
  hiddenCalendars: string[];
  ui: Record<string, unknown> | null;
  version: string;
}

export interface CalendarInfo {
  account: string;
  id: string;
  summary: string;
  color: string;
  primary: boolean;
  accessRole: string;
  hidden: boolean;
}

export interface CalEvent {
  id: string;
  account: string;
  calendarId: string;
  title: string;
  /** RFC 3339 for timed events, "YYYY-MM-DD" for all-day events. */
  start: string;
  /** Exclusive end. */
  end: string;
  allDay: boolean;
  location?: string | null;
  description?: string | null;
  htmlLink?: string | null;
  color: string;
}

export interface NewEvent {
  account: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  description?: string;
}

export interface SearchHit {
  kind: "journal" | "weekly" | "paper" | "paper-notes" | "paper-annotations";
  key: string;
  title: string;
  path: string;
  /** Matches are wrapped in \u0001 ... \u0002. */
  snippet: string;
}

export interface ConflictFile {
  rel: string;
  date: string;
}

export interface DayDoc {
  date: string;
  content: string;
}

export type ViewId = "journal" | "calendar" | "library" | "mail" | "projects" | "submissions" | "settings";

export interface JumpTarget {
  kind: "journal" | "weekly" | "paper";
  key: string;
  nonce: number;
}

export type PaperStatus = "unread" | "reading" | "read";

export interface PaperMeta {
  id: string;
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  entryType: string;
  volume: string;
  issue: string;
  pages: string;
  publisher: string;
  doi: string;
  arxiv: string;
  url: string;
  abstract: string;
  tags: string[];
  collections: string[];
  status: PaperStatus | string;
  favorite: boolean;
  addedAt: string;
  updatedAt: string;
  pdf: string | null;
  sha256: string;
  originalName: string;
}

export interface ImportResult {
  added: PaperMeta[];
  duplicates: string[];
  errors: string[];
}

export interface Collection {
  id: string;
  name: string;
}

export interface HighlightRect {
  /** Normalised 0–1 relative to the page box. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Highlight {
  id: string;
  page: number;
  rects: HighlightRect[];
  text: string;
  color: string;
  note: string;
  createdAt: string;
}

export interface Annotations {
  highlights: Highlight[];
}
