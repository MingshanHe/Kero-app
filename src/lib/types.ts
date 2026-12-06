export interface GoogleAccount {
  email: string;
  name?: string | null;
  picture?: string | null;
  color: string;
  scopes?: string[];
  /** OAuth client this account signed in with ("" = default client). */
  clientId?: string;
}

export interface AccountStatus {
  email: string;
  ok: boolean;
  /** "" | "expired" | "client" | "admin" | "scopes" | "credential" | "network" | "other" */
  kind: string;
  message: string;
  ownClient: boolean;
}

export interface AddAccountInput {
  clientId?: string;
  clientSecret?: string;
  loginHint?: string;
}

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

export interface AppInfo {
  dataDir: string | null;
  /** Signing in to Google is possible: your own OAuth client or the one built into this build. */
  hasGoogleClient: boolean;
  /** This build has Kero's own Google sign-in (no OAuth client to fill in). */
  googleBuiltin: boolean;
  /** You filled in your own OAuth client (new sign-ins use it). */
  googleOwnClient: boolean;
  googleClientId: string;
  accounts: GoogleAccount[];
  hiddenCalendars: string[];
  ui: Record<string, unknown> | null;
  ai: AiConfig;
  /** The paper radar's models (and optionally its own AI service). */
  radar: RadarAiConfig;
  github: GithubConfig;
  /** GitHub sign-in built into this build: "web" (one tap on GitHub's page), "device" (a code to type) or "" (none). */
  githubBuiltin: "" | "device" | "web";
  cloud: CloudConfig;
  /** This build has its own Dropbox / OneDrive app registration. */
  cloudBuiltin: { dropbox: boolean; onedrive: boolean };
  widget: WidgetConfig;
  pet: PetConfig;
  license: LicenseStatus;
  update: UpdateConfig;
  mail: MailPrefs;
  feedback: FeedbackInfo;
  /** "macos" | "windows" | "linux" */
  platform: string;
  version: string;
}

/** New-mail check in the background (per computer). */
export interface MailPrefs {
  /** Desktop notifications for new mail. */
  notify: boolean;
  /** Minutes between checks. */
  intervalMin: number;
}

/** Sent by the background check when new mail arrived. */
export interface MailNewEvent {
  /** New messages in the inbox. */
  count: number;
  /** How many of them are in groups with notifications on. */
  notify: number;
  accounts: string[];
}

export interface CrashReport {
  /** Tracking id, e.g. "K-20261011-2215-3fa9" */
  id: string;
  /** "panic" (internal error) | "exit" (ended unexpectedly) */
  kind: "panic" | "exit";
  at: string;
  version: string;
  summary: string;
  details: string;
}

export interface UpdateConfig {
  autoCheck: boolean;
  skipVersion: string;
}

export interface UpdateAsset {
  url: string;
  sha256: string;
  size: number;
}

export interface LatestRelease {
  version: string;
  date: string;
  /** Markdown */
  notes: string;
  mac: UpdateAsset;
  windows: UpdateAsset;
}

export interface UpdateStatus {
  current: string;
  available: boolean;
  latest: LatestRelease | null;
  checkedAt: string | null;
  error: string | null;
  skipped: boolean;
}

export interface UpdateProgress {
  downloaded: number;
  total: number;
  phase: "download" | "install";
}

export interface FeedbackInfo {
  /** Reports can be sent straight from the app. */
  direct: boolean;
  issuesUrl: string;
}

export interface FeedbackInput {
  kind: "feature" | "bug" | "other";
  title: string;
  body: string;
  email: string;
  includeDiagnostics: boolean;
}

export interface LicenseStatus {
  /** "unchecked" (no store configured in this build) | "active" | "trial" | "expired" | "offline" | "beta" | "free" (App Store build without Pro) */
  state: "unchecked" | "active" | "trial" | "expired" | "offline" | "beta" | "free";
  /** App Store build of the iPhone app: Pro is an in-app purchase, never a link to buy elsewhere. */
  store: boolean;
  /** Pro comes from the App Store subscription on this Apple ID. */
  apple: boolean;
  /** End of the subscription period paid for (it renews then unless cancelled). */
  appleExpires: string | null;
  /** Beta build: Kero's own license server, one computer per key. */
  beta: boolean;
  /** The whole app is unavailable until a valid key is entered (beta). */
  locked: boolean;
  /** Why the last beta key stopped working: "revoked" | "other_device" | "invalid" | "" */
  notice: string;
  pro: boolean;
  trialDaysLeft: number;
  email: string;
  name: string;
  product: string;
  keyHint: string;
  activationLimit?: number | null;
  activationUsage?: number | null;
  deviceName: string;
  lastValidated?: string | null;
  buyUrl: string;
}

/** The desktop pet's window on this computer. */
export interface PetConfig {
  enabled: boolean;
  top: boolean;
  size: number;
  sticker: boolean;
  walk: boolean;
  reminders: boolean;
  x?: number | null;
  y?: number | null;
}

export interface WidgetConfig {
  enabled: boolean;
  level: "bottom" | "normal" | "top";
  effect: "blur" | "none" | "mica";
  opacity: number;
  allSpaces: boolean;
  x?: number | null;
  y?: number | null;
  width?: number | null;
  height?: number | null;
  layout: unknown;
}

/** Sent from the overview to the main window. */
export interface NavigateTarget {
  view: ViewId;
  jump?: { kind: JumpTarget["kind"]; key: string };
}

export interface GithubConfig {
  clientId: string;
  connected: boolean;
  login: string;
  avatar: string;
  /** "owner/name" */
  repo: string;
  branch: string;
  autoSync: boolean;
  intervalMin: number;
  syncPdfs: boolean;
  deviceName: string;
}

export type SyncProvider = "github" | "onedrive" | "dropbox";

/** Data-folder sync through OneDrive / Dropbox (options shared with GitHub live in GithubConfig). */
export interface CloudConfig {
  /** "" = GitHub. */
  provider: SyncProvider | "";
  connected: boolean;
  accountProvider: string;
  account: string;
  folder: string;
  dropboxAppKey: string;
  onedriveClientId: string;
}

/** Changes applied to several papers at once. */
export interface BulkPatch {
  addCollections?: string[];
  removeCollections?: string[];
  favorite?: boolean;
  status?: string;
}

export interface RepoInfo {
  fullName: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  /** KB */
  size: number;
  canPush: boolean;
  updatedAt: string;
}

export interface SocialStatus {
  signedIn: boolean;
  login: string;
  /** The Kero GitHub App is set up in this build. */
  ready: boolean;
  repo: string;
}

export interface SocialReply {
  status: number;
  etag: string;
  body: unknown;
  /** API requests left this hour (-1 = unknown). */
  remaining: number;
}

export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface SyncReport {
  downloaded: number;
  uploaded: number;
  deletedLocal: number;
  deletedRemote: number;
  conflicts: string[];
  skipped: string[];
  pending: number;
  commit: string;
  warning?: string | null;
}

export interface SyncStatus {
  state: "off" | "idle" | "syncing" | "error";
  phase?: "checking" | "downloading" | "uploading" | null;
  lastSync?: string | null;
  report?: SyncReport | null;
  error?: string | null;
  // 1.5 sync safeguards: the last run left something for the user to decide.
  waiting?: SyncWaiting | null;
}

// 1.5 sync safeguards
export interface SyncWaiting {
  /** "deletions": too many files would be deleted. "empty": the cloud folder lost everything. */
  reason: "deletions" | "empty";
  /** Files that would be deleted on this device ("empty": files this device has synced before). */
  deleteLocal: number;
  /** Files that would be deleted in the cloud. */
  deleteRemote: number;
}

export interface AiConfig {
  /** "openai" (OpenAI-compatible), "anthropic" (Claude) or "" (older settings: by the address). */
  provider: string;
  baseUrl: string;
  model: string;
  /** The desktop pet's chat model ("" = the assistant's). */
  petModel: string;
  /** The model that draws pet avatars ("" = the assistant's). */
  avatarModel: string;
  hasKey: boolean;
  allowGoogle: boolean;
  autoBrief: boolean;
}

/** The paper radar's AI (per computer). Empty models: score ↔ report, then the assistant's. */
export interface RadarAiConfig {
  /** Use its own service below instead of the assistant's. */
  own: boolean;
  provider: string;
  baseUrl: string;
  hasKey: boolean;
  scoreModel: string;
  reportModel: string;
  /** "" = word vectors on this computer. */
  embedModel: string;
}

export interface RadarSettingsInput {
  own: boolean;
  provider: string;
  baseUrl: string;
  scoreModel: string;
  reportModel: string;
  embedModel: string;
  /** undefined = keep, "" = delete. */
  apiKey?: string | null;
}

export interface RadarAiInput {
  requestId: string;
  /** "score": scoring and summaries; "report": daily / weekly reports; "plan": a paragraph → directions. */
  task: "score" | "summary" | "report" | "plan";
  system: string;
  prompt: string;
  maxTokens?: number;
}

export interface RadarAiOut {
  text: string;
  model: string;
  input: number;
  output: number;
  cut: boolean;
}

export interface CalendarInfo {
  account: string;
  id: string;
  summary: string;
  color: string;
  primary: boolean;
  accessRole: string;
  hidden: boolean;
  /** Default notification times (minutes before). */
  defaultReminders?: number[];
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
  attendees?: string[];
  meetLink?: string | null;
  /** The series a repeating event belongs to. */
  recurringEventId?: string | null;
  /** Notification times in minutes before the start (Google "popup" reminders). */
  reminders?: number[];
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
  /** RRULE lines for a repeating event. */
  recurrence?: string[];
  /** IANA time zone (needed for repeating timed events). */
  timeZone?: string;
}

export interface SearchHit {
  kind: "journal" | "weekly" | "paper" | "paper-notes" | "paper-annotations" | "project" | "card" | "submission" | "page" | "idea" | "review" | "manuscript";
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

export type ViewId = "today" | "journal" | "calendar" | "library" | "mail" | "projects" | "board" | "courses" | "submissions" | "ideas" | "expenses" | "jobs" | "pet" | "settings" | `plugin:${string}`;

export interface JumpTarget {
  kind: "journal" | "weekly" | "paper" | "project" | "card" | "submission" | "page" | "idea" | "review" | "feeds" | "graph" | "expense" | "course" | "manuscript";
  key: string;
  nonce: number;
}

// ---------------------------------------------------------------- v0.8 workbench

export type PageStatus = "" | "idea" | "active" | "verified" | "dropped";
export type ExperimentStatus = "planned" | "running" | "done" | "failed";

export interface Experiment {
  goal: string;
  status: ExperimentStatus;
  /** The start day (YYYY-MM-DD). */
  date: string;
  /** Planned or actual last day (YYYY-MM-DD). */
  end?: string;
  params: Record<string, string>;
  data: string;
  commit: string;
  result: string;
  conclusion: string;
}

/** A to-do that came out of a meeting. */
export interface ActionItem {
  id: string;
  text: string;
  owner: string;
  due: string;
  done: boolean;
  /** Board card it was turned into ("" = none). */
  card: string;
}

/** Structured part of a meeting page (the discussion notes are the page body). */
export interface Meeting {
  date: string;
  start: string;
  end: string;
  /** "group" | "advisor" | "collab" | "other" or a custom name. */
  kind: string;
  attendees: string[];
  /** Room or video-call link. */
  place: string;
  agenda: string;
  decisions: string;
  actions: ActionItem[];
  /** Next meeting date. */
  next: string;
  /** Calendar event this meeting was created from ("account|calendarId|eventId"). */
  event: string;
}

/** A notebook page (projects/<pid>/pages/<id>.md). */
export type NoteType = "page" | "experiment" | "meeting";

export interface NotePage {
  id: string;
  title: string;
  /** Page or folder it sits in ("" = top of its notebook category). */
  parent: string;
  order: number;
  icon: string;
  status: PageStatus;
  /** "folder": only holds other notes (no text of its own). */
  type: NoteType | "folder";
  /** Notebook category of a top-level item: "pages" / "experiments" / "meetings" or a custom one's id
   *  (absent = the one for its type). */
  section?: string;
  /** How a folder orders what's inside it (absent = manual, by drag). */
  sort?: "manual" | "name" | "updated" | "date";
  exp?: Experiment;
  meet?: Meeting;
  createdAt: string;
  updatedAt: string;
  body: string;
}

export type IdeaStatus = "spark" | "think" | "testing" | "promoted" | "shelved";

/** An idea in the inbox (ideas/<id>.md). */
export interface Idea {
  id: string;
  title: string;
  status: IdeaStatus;
  tags: string[];
  papers: string[];
  promotedTo: string;
  createdAt: string;
  updatedAt: string;
  body: string;
}

export interface Backlink {
  kind: "page" | "idea";
  key: string;
  title: string;
}

// ---------------------------------------------------------------- v0.9 knowledge graph

export type KNodeKind = "paper" | "page" | "idea" | "journal" | "weekly" | "project" | "card" | "review" | "submission" | "tag" | "author";

export interface KNodeInfo {
  title?: string;
  /** ISO date or date-time. */
  created?: string;
  tags?: string[];
  authors?: string[];
  collections?: string[];
  status?: string;
  /** Project id (pages, cards, projects). */
  group?: string;
  /** Page type ("experiment"). */
  sub?: string;
  icon?: string;
  color?: string;
  year?: number | null;
  archived?: boolean;
}

export interface KNode {
  /** "paper:<id>", "page:<pid>/<pageId>", "journal:2026-10-13", … */
  id: string;
  kind: KNodeKind;
  info: KNodeInfo;
}

export interface KEdge {
  s: string;
  t: string;
  /** "link" | "parent" | "project" | "paper" | "promoted" | "cites" | "tag" | "author" */
  kind: string;
}

export interface KGraph {
  nodes: KNode[];
  edges: KEdge[];
}

export interface Mention {
  path: string;
  node: string;
  kind: string;
  title: string;
  phrase: string;
  snippet: string;
}

export interface FocusSession {
  /** Older entries have none. */
  id?: string;
  start: string;
  /** Real end time (pauses included); older entries: start + minutes. */
  end?: string;
  /** Minutes actually focused (pauses not counted). */
  minutes: number;
  label: string;
  projectId: string;
  kind: string;
  ref: string;
  /** Calendar category chosen for it. */
  category?: string;
  /** Marked an existing event done instead of making one ("account|calendar|event"). */
  attachedTo?: string;
  /** Continues an earlier session (one calendar event for both). */
  mergedInto?: string;
  /** Where it goes in the calendar: Google, Kero only, or nowhere. */
  cal?: "google" | "local" | "off";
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
  /** Journal ISSN (from Crossref), for matching its metrics. */
  issn?: string;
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
  /** Parent collection id (sub-collections); absent = top level. */
  parent?: string;
  /** Position among its siblings in the sidebar. */
  order?: number;
  /** Paper ids in your own order ("manual" sort inside this collection). */
  paperOrder?: string[];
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

// ---------------------------------------------------------------- mail

export interface ThreadSummary {
  account: string;
  id: string;
  subject: string;
  from: string;
  fromEmail: string;
  snippet: string;
  date: number;
  unread: boolean;
  starred: boolean;
  count: number;
  labels: string[];
  hasAttachment: boolean;
  /** To of the newest message. */
  to?: string;
  /** List-Id header (mailing lists). */
  list?: string;
  /** Has a List-Unsubscribe header (newsletters, notifications). */
  bulk?: boolean;
}

export interface MailListInput {
  accounts: string[];
  label: string | null;
  query: string;
  pageTokens: Record<string, string>;
}

export interface MailListOutput {
  threads: ThreadSummary[];
  nextPageTokens: Record<string, string>;
  errors: string[];
}

export interface MailAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface MailMessage {
  id: string;
  threadId: string;
  from: string;
  fromEmail: string;
  to: string;
  cc: string;
  date: number;
  subject: string;
  messageId: string;
  references: string;
  html: string | null;
  text: string | null;
  attachments: MailAttachment[];
  unread: boolean;
  labels: string[];
}

export interface SendInput {
  account: string;
  to: string;
  cc: string;
  bcc?: string;
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
  /** Files from disk (absolute paths). */
  attachments?: string[];
  /** Forwarding: the original message's attachments to send along. */
  forward?: { messageId: string; attachments: { id: string; filename: string; mimeType: string }[] };
}

// ---------------------------------------------------------------- records

export interface RecordFile {
  id: string;
  meta: Record<string, unknown>;
  body: string;
}

/** Where a column stands on the overview board: planned, in progress or done. */
export type ColumnKind = "plan" | "doing" | "done";

export interface Column {
  id: string;
  name: string;
  /** Set by hand in the column menu; otherwise guessed from the id and name (lib/plan). */
  kind?: ColumnKind;
}

export interface Project {
  id: string;
  name: string;
  color: string;
  description: string;
  columns: Column[];
  createdAt: string;
  archived?: boolean;
  /** Research question / direction the project is about. */
  question?: string;
  keywords?: string[];
  /** Papers linked to the project as a whole (cards can link more). */
  papers?: string[];
  /** GitHub repository with the project's code ("owner/name"). */
  repo?: string;
  // 1.5 shared Drive folder
  /**
   * The project's shared folder on Google Drive, and the Google account that opens it.
   * `linkOnly`: a folder somebody else made, of which Kero only keeps the link (`account` is "").
   */
  drive?: { account: string; folderId: string; name: string; url: string; linkOnly?: true };
  /** Order of the notebook categories (built-in ones and custom ones' ids). */
  nbSections?: string[];
  /** Custom notebook categories (they can hold pages, experiments and meetings together). */
  nbGroups?: NbGroup[];
  /** Own names for the built-in categories. */
  nbNames?: Partial<Record<NbSection, string>>;
  /** Built-in categories the user hid (their notes are kept). */
  nbHidden?: NbSection[];
  /** The research story as a flowchart. */
  story?: StoryGraph;
  /** Questions about the research, answered for yourself / a defense. */
  defense?: DefenseItem[];
}

export type NbSection = "pages" | "experiments" | "meetings";

export interface NbGroup {
  id: string;
  name: string;
  icon?: string;
}

export type StoryKind = "background" | "gap" | "question" | "hypothesis" | "method" | "experiment" | "result" | "impact" | "note";

export interface StoryNode {
  id: string;
  x: number;
  y: number;
  kind: StoryKind;
  text: string;
  /** A notebook page this step points to (older files; see `pages`). */
  page?: string;
  /** Notebook pages (or folders: everything in them) this step points to. */
  pages?: string[];
  /** Library papers this step points to. */
  papers?: string[];
  /** The project's own papers this step points to ("<mid>" or "<mid>@<version>"). */
  manuscripts?: string[];
  /** Your own labels ("chapter 3", "to verify"). */
  tags?: string[];
}

export type StorySide = "top" | "right" | "bottom" | "left";

export interface StoryEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  /** Sides of the boxes the arrow leaves / enters (absent = picked from where the boxes are). */
  fromSide?: StorySide;
  toSide?: StorySide;
  /** Dashed = "maybe", "to verify". */
  style?: "solid" | "dashed";
  /** forward (default) →, both ↔, none — (just related). */
  dir?: "forward" | "both" | "none";
}

export interface StoryGraph {
  nodes: StoryNode[];
  edges: StoryEdge[];
  /** How arrows are drawn: rounded right angles (default), curves or straight lines. */
  line?: "orth" | "curve" | "straight";
}

export type DefenseKind = "core" | "reviewer" | "committee" | "self";
export type DefenseStatus = "open" | "draft" | "ready";

export interface DefenseItem {
  id: string;
  q: string;
  a: string;
  kind: DefenseKind;
  status: DefenseStatus;
  updatedAt: string;
}

export interface CardSource {
  type: "mail";
  account: string;
  threadId: string;
  subject: string;
}

export interface Card {
  id: string;
  title: string;
  column: string;
  order: number;
  /** Planned start day (YYYY-MM-DD); the end is `due`. */
  start?: string;
  due: string;
  /** The day it was moved to a "done" column (set automatically). */
  doneAt?: string;
  labels: string[];
  papers: string[];
  createdAt: string;
  updatedAt: string;
  source?: CardSource;
  body: string;
}

export type SubmissionStatus =
  | "drafting"
  | "submitted"
  | "under_review"
  | "major_revision"
  | "minor_revision"
  | "accepted"
  | "rejected"
  | "withdrawn";

export interface HistoryEntry {
  /** Stable id (rows keep their place and focus while a date is edited); older files have none. */
  id?: string;
  /** When this status started. */
  date: string;
  status: SubmissionStatus;
  note: string;
  /** When it ended; empty = when the next status starts (or still going). */
  end?: string;
  /** The version of the linked paper this step is about (submitted version, R1…). */
  version?: number;
}

export interface ReviewItem {
  id: string;
  reviewer: string;
  comment: string;
  response: string;
  done: boolean;
}

export interface Submission {
  id: string;
  title: string;
  venue: string;
  status: SubmissionStatus;
  manuscriptId: string;
  submittedAt: string;
  deadline: string;
  decisionAt: string;
  papers: string[];
  projectId: string;
  /** The project paper this is ("<projectId>/<manuscriptId>"); its versions are the manuscript files. */
  manuscript?: string;
  coauthors: string[];
  history: HistoryEntry[];
  reviews: ReviewItem[];
  createdAt: string;
  updatedAt: string;
  body: string;
}

export interface FileEntry {
  name: string;
  size: number;
  modified: string;
}

/** A dropped / picked file before it becomes part of a paper version. */
export interface MsInspected {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  files: number;
  sha256: string;
  kind: "pdf" | "source" | "word" | "zip" | "folder" | "other";
  modified: number;
}

export interface MsStored {
  name: string;
  size: number;
  sha256: string;
  kind: string;
  files: number;
}

export interface ZipEntry {
  path: string;
  size: number;
  crc: number;
}

export interface SourceText {
  path: string;
  text: string;
}

export interface PathStatus {
  path: string;
  exists: boolean;
  isDir: boolean;
  modified: number;
  size: number;
}

// ---------------------------------------------------------------- AI

export interface ChatImage {
  /** A data URL ("data:image/png;base64,…"). */
  data: string;
  name?: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  images?: ChatImage[];
}

export type AiPurpose = "assistant" | "pet" | "avatar";

export interface AiChatInput {
  requestId: string;
  messages: ChatMessage[];
  tools: boolean;
  context?: string;
  /** Which model: the assistant's (default), the pet's or the avatar painter's. */
  purpose?: AiPurpose;
  /** Instead of the assistant's system prompt. */
  system?: string;
}

export interface AiSettingsInput {
  provider: string;
  baseUrl: string;
  model: string;
  petModel: string;
  avatarModel: string;
  allowGoogle: boolean;
  autoBrief: boolean;
  apiKey?: string | null;
}

export interface TaskInfo {
  projectId: string;
  project: string;
  id: string;
  title: string;
  column: string;
  done: boolean;
  inProgress: boolean;
  due: string;
  labels: string[];
  updatedAt: string;
}

export interface SubmissionInfo {
  id: string;
  title: string;
  venue: string;
  status: SubmissionStatus;
  deadline: string;
  openReviews: number;
  totalReviews: number;
}

export interface BriefData {
  date: string;
  events: CalEvent[];
  eventsError: string | null;
  unread: ThreadSummary[];
  tasksOverdue: TaskInfo[];
  tasksDue: TaskInfo[];
  tasksDoing: TaskInfo[];
  submissions: SubmissionInfo[];
  reading: PaperMeta[];
  yesterdayPlan: string;
  journalToday: boolean;
}

/** Files and bytes a built-in module keeps in the data folder. */
export interface DataSize {
  files: number;
  bytes: number;
}

/** A module's data moved to the trash (kept 30 days, can be restored). */
export interface TrashedModule {
  id: string;
  module: string;
  /** RFC 3339. */
  at: string;
  files: number;
  bytes: number;
  dirs: string[];
}

/** A task (dir "cards") or experiment page (dir "pages") of a project, without its text. */
export interface OverviewRecord {
  project: string;
  dir: "cards" | "pages";
  id: string;
  meta: Record<string, unknown>;
}

/** A plugin as the app knows it (lib/plugins): installed in the data folder or loaded from a development folder. */
export interface PluginInfo {
  id: string;
  source: "installed" | "dev";
  /** The folder its code is in. */
  path: string;
  /** kero-plugin.json as written (checked by lib/plugins/manifest). */
  manifest: unknown;
  enabled: boolean;
  granted: string[];
  sha256: string;
  repo: string;
  installedAt: string;
}
