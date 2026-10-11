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
  kind: "journal" | "weekly";
  key: string;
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
  kind: "journal" | "weekly";
  key: string;
  nonce: number;
}
