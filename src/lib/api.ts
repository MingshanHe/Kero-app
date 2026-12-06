import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import type {
  DataSize,
  SocialReply,
  SocialStatus,
  OverviewRecord,
  PluginInfo,
  TrashedModule,
  SyncProvider,
  AiChatInput,
  RadarAiInput,
  RadarAiOut,
  RadarSettingsInput,
  AiSettingsInput,
  PetConfig,
  BriefData,
  BulkPatch,
  Backlink,
  KGraph,
  Mention,
  CrashReport,
  AccountStatus,
  AddAccountInput,
  FeedbackInput,
  LatestRelease,
  UpdateProgress,
  UpdateStatus,
  AppInfo,
  CalEvent,
  CalendarInfo,
  ConflictFile,
  DayDoc,
  DeviceCode,
  NavigateTarget,
  RepoInfo,
  SyncStatus,
  FileEntry,
  ImportResult,
  MailListInput,
  MailListOutput,
  MailMessage,
  MailNewEvent,
  MailPrefs,
  MsInspected,
  MsStored,
  NewEvent,
  PathStatus,
  SourceText,
  ZipEntry,
  PaperMeta,
  Project,
  RecordFile,
  SearchHit,
  SendInput,
} from "./types";
import { mockApi } from "./mock";
// 1.5 shared Drive folder
import type { DriveFile, DriveKind, DrivePerson, DriveRole } from "./drive";

/** Something you did that earns the pet a reward (see lib/pet/engine.ts Activity). */

/** Kero Pro in this App Store: price per `periodValue` × `periodUnit`, and a free trial (trialValue 0 = none). */
export interface StoreProduct {
  available: boolean;
  price: string;
  name: string;
  periodValue: number;
  periodUnit: "day" | "week" | "month" | "year";
  trialValue: number;
  trialUnit: "" | "day" | "week" | "month" | "year";
}
export interface PetActivity {
  key: string;
  kind: "journal" | "focus" | "task" | "paper" | "submit" | "accepted";
  label: string;
  minutes?: number;
  at: string;
}

/** Kero's endpoint for the browser extension, and the extension that last talked to it. */
export interface ConnectorStatus {
  /** 0 = not listening. */
  port: number;
  lastOrigin: string;
  lastClient: string;
  /** "" = 1.0 (which didn't send its version) or nothing connected since Kero started. */
  lastVersion: string;
  /** RFC 3339, "" = nothing connected since Kero started. */
  lastAt: string;
}

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);
/** The iPhone app (its own page, mobile.html), also when it is previewed in a desktop browser. */
export const isPhone = typeof location !== "undefined" && /mobile\.html$/.test(location.pathname);

export type Unlisten = () => void;
export type TemplateKind = "daily" | "weekly";

export interface Api {
  getAppInfo(): Promise<AppInfo>;
  setDataDir(path: string): Promise<AppInfo>;
  setGoogleClient(clientId: string, clientSecret: string): Promise<AppInfo>;
  setCalendarHidden(key: string, hidden: boolean): Promise<AppInfo>;
  setUiPrefs(prefs: Record<string, unknown>): Promise<AppInfo>;

  journalRead(date: string): Promise<string | null>;
  journalWrite(date: string, content: string): Promise<void>;
  journalMonth(month: string): Promise<string[]>;
  journalTemplate(date: string, lang: string): Promise<string>;
  journalRange(start: string, end: string): Promise<DayDoc[]>;
  weeklyRead(key: string): Promise<string | null>;
  weeklyWrite(key: string, content: string): Promise<void>;
  weeklyTemplate(key: string, lang: string): Promise<string>;

  templateRead(kind: TemplateKind): Promise<string>;
  templateWrite(kind: TemplateKind, content: string): Promise<void>;
  templateDefault(kind: TemplateKind, lang: string): Promise<string>;

  search(query: string): Promise<SearchHit[]>;
  listConflicts(): Promise<ConflictFile[]>;
  readConflict(rel: string): Promise<string>;
  resolveConflict(rel: string, action: "append" | "discard"): Promise<void>;

  googleAddAccount(input?: AddAccountInput): Promise<AppInfo>;
  googleReauthAccount(email: string): Promise<AppInfo>;
  googleAccountStatus(): Promise<AccountStatus[]>;
  googleRemoveAccount(email: string): Promise<AppInfo>;
  calendarList(): Promise<CalendarInfo[]>;
  calendarEvents(timeMin: string, timeMax: string): Promise<CalEvent[]>;
  calendarCreateEvent(input: NewEvent): Promise<CalEvent>;
  /** Change some fields of an event (timed: RFC 3339 start / end). */
  calendarPatchEvent(input: { account: string; calendarId: string; eventId: string; title?: string; start?: string; end?: string; description?: string }): Promise<void>;
  calendarDeleteEvent(account: string, calendarId: string, eventId: string): Promise<void>;
  /** Make a new calendar in an account; returns its id. */
  calendarCreateCalendar(account: string, summary: string, timeZone?: string): Promise<string>;
  // 1.5 shared Drive folder: a project's folder on Google Drive. `account` is a signed-in Google account's address.
  /** Ask Google for the Drive permission of an account (it is not part of signing in); the app info with its new permissions. */
  googleDriveGrant(account: string): Promise<AppInfo>;
  /** A new folder at the top of the account's Drive. */
  driveFolderCreate(account: string, name: string): Promise<DriveFile>;
  /** An existing folder (from a pasted link): fails when the account cannot open it. */
  driveFolderGet(account: string, folderId: string): Promise<DriveFile>;
  /** What is in a folder: subfolders first, then files, newest first. */
  driveList(account: string, folderId: string): Promise<DriveFile[]>;
  /** A new Google Doc, Sheet, Slides file or subfolder. */
  driveCreate(account: string, folderId: string, kind: DriveKind, name: string): Promise<DriveFile>;
  /** Upload a file from this computer (its full path). */
  driveUpload(account: string, folderId: string, path: string): Promise<DriveFile>;
  driveRename(account: string, fileId: string, name: string): Promise<DriveFile>;
  /** Move to Drive's trash (Google keeps it 30 days). */
  driveTrash(account: string, fileId: string): Promise<void>;
  /** Everyone who has access to a file or folder. */
  drivePermissions(account: string, fileId: string): Promise<DrivePerson[]>;
  /** Invite a Google account; Google mails the invitation with `message` in it. */
  driveInvite(account: string, fileId: string, email: string, role: DriveRole, message?: string): Promise<DrivePerson>;
  driveSetRole(account: string, fileId: string, permissionId: string, role: DriveRole): Promise<DrivePerson>;
  driveUnshare(account: string, fileId: string, permissionId: string): Promise<void>;

  libraryList(): Promise<PaperMeta[]>;
  libraryImport(paths: string[]): Promise<ImportResult>;
  libraryCreate(meta: PaperMeta): Promise<PaperMeta>;
  libraryUpdate(meta: PaperMeta): Promise<PaperMeta>;
  libraryBulkUpdate(ids: string[], patch: BulkPatch): Promise<PaperMeta[]>;
  libraryDelete(id: string): Promise<void>;
  paperAttachPdf(id: string, path: string): Promise<PaperMeta>;
  paperPdf(id: string): Promise<ArrayBuffer>;
  paperPdfPath(id: string): Promise<string | null>;
  paperAnnotationsRead(id: string): Promise<string>;
  paperAnnotationsWrite(id: string, content: string): Promise<void>;
  paperNotesRead(id: string): Promise<string | null>;
  paperNotesWrite(id: string, content: string): Promise<void>;
  collectionsRead(): Promise<string>;
  collectionsWrite(content: string): Promise<void>;
  lookupMetadata(query: string): Promise<PaperMeta>;

  gmailList(input: MailListInput): Promise<MailListOutput>;
  gmailUnreadCounts(): Promise<Record<string, number>>;
  gmailThread(account: string, threadId: string): Promise<MailMessage[]>;
  gmailModify(account: string, threadId: string, add: string[], remove: string[]): Promise<void>;
  gmailTrash(account: string, threadId: string): Promise<void>;
  gmailSend(input: SendInput): Promise<void>;
  /** The signature set in Gmail for an address (HTML). */
  gmailSignature(account: string): Promise<string>;
  gmailSaveAttachment(account: string, messageId: string, attachmentId: string, path: string): Promise<void>;
  /** Save a mail attachment into an attachment folder of the data folder; returns "assets/<file>". */
  gmailAttachmentToAsset(account: string, messageId: string, attachmentId: string, dir: string, filename: string): Promise<string>;

  recordsList(dir: string): Promise<RecordFile[]>;
  recordSave(dir: string, record: RecordFile): Promise<void>;
  /** Change some front-matter fields ("exp.status" for a field inside an object; null removes). */
  recordPatch(dir: string, id: string, patch: Record<string, unknown>): Promise<void>;
  /** Tasks and experiments of all active projects, without their text. */
  overview(): Promise<OverviewRecord[]>;
  recordDelete(dir: string, id: string): Promise<void>;
  projectsList(): Promise<Project[]>;
  projectSave(project: Project): Promise<void>;
  projectDelete(id: string): Promise<void>;
  projectNotesRead(id: string): Promise<string>;
  assetWrite(dir: string, name: string, base64: string): Promise<string>;
  /**
   * iPhone: make sure a paper's PDF is on the phone. The phone's sync skips PDFs, so this
   * downloads library/<id>/paper.pdf from the sync remote when it is missing. False: the
   * paper has no PDF anywhere (or sync is off).
   */
  libraryPdfFetch(id: string): Promise<boolean>;
  /**
   * Create or replace a plugin written on this device (the phone's AI-made plugins): its files
   * go to plugins/<id>/ in the data folder and it is added to plugins/installed.json, enabled.
   * `files` must hold a valid kero-plugin.json.
   */
  pluginSaveFiles(id: string, files: { path: string; content: string }[]): Promise<void>;
  /** iPhone: hand a file of the data folder ("expenses/e-1/assets/receipt.jpg") to the share sheet. */
  shareFile(rel: string): Promise<void>;
  /** iPhone: hand a text file made on the spot (a CSV export) to the share sheet. */
  shareText(name: string, content: string): Promise<void>;
  /** Copy a file from disk into an asset folder; returns "assets/<file>". */
  assetImport(dir: string, path: string): Promise<string>;
  /** An image file from disk into an asset folder, shrunk natively when big. */
  assetImportImage(dir: string, path: string): Promise<string>;
  /** Pasted image bytes into an asset folder (raw transfer, no base64), shrunk natively when big. */
  assetWriteImage(dir: string, name: string, bytes: Uint8Array): Promise<string>;
  /** Copy a textbook / slides file into "courses/<id>/files"; returns [file name, size]. */
  fileImport(dir: string, path: string): Promise<[string, number]>;
  assetBytes(dir: string, name: string): Promise<ArrayBuffer>;
  assetTrash(dir: string, name: string): Promise<void>;
  /** Open a file in the data folder with its default app (or show it in Finder / Explorer). */
  openDataFile(path: string, reveal: boolean): Promise<void>;
  fileReadBase64(path: string): Promise<string>;
  paperBacklinks(id: string): Promise<Backlink[]>;
  graphData(): Promise<KGraph>;
  /** Notes that mention a node's title without linking to it. */
  graphMentions(id: string): Promise<Mention[]>;
  /** Turn the first plain mention of `phrase` in a note into a link; false when none was found. */
  graphLinkMention(path: string, phrase: string, href: string): Promise<boolean>;
  dataRead(rel: string): Promise<string>;
  dataWrite(rel: string, content: string): Promise<void>;
  dataAppend(rel: string, line: string): Promise<void>;
  // 1.5 report: projects/<pid>/reports/ holds report.json, report.html and a dated copy per edition.
  /** A report file's text ("" when it does not exist yet). */
  reportRead(pid: string, name: string): Promise<string>;
  reportWrite(pid: string, name: string, content: string): Promise<void>;
  /** Move a report file (an edition's dated copy) to the trash. */
  reportDelete(pid: string, name: string): Promise<void>;
  /** How much data a built-in module has (before deleting it). */
  moduleDataSize(module: string): Promise<DataSize>;
  /** Move a module's folders to the trash (kept 30 days). */
  moduleDeleteData(module: string): Promise<TrashedModule>;
  moduleTrashList(): Promise<TrashedModule[]>;
  moduleRestore(id: string): Promise<TrashedModule>;
  /** Installed plugins and the ones loaded from development folders. */
  pluginsList(): Promise<PluginInfo[]>;
  /** A text file of a plugin (code, view, theme, pets). */
  pluginFile(id: string, path: string): Promise<string>;
  pluginInstallFile(path: string): Promise<unknown>;
  pluginUninstall(id: string, deleteData: boolean): Promise<void>;
  pluginSetState(id: string, enabled: boolean, granted: string[]): Promise<void>;
  pluginStorageRead(id: string): Promise<string>;
  pluginStorageWrite(id: string, content: string): Promise<void>;
  pluginFetch(id: string, req: { url: string; method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; headers: Record<string, string>; body: string }>;
  pluginSecretGet(id: string, key: string): Promise<string | null>;
  pluginSecretSet(id: string, key: string, value: string): Promise<void>;
  pluginDevAdd(path: string): Promise<unknown>;
  pluginDevRemove(path: string): Promise<void>;
  /** A development folder changed (the plugin's id). */
  onPluginDevChanged(cb: (id: string) => void): Promise<Unlisten>;
  /** Pick a plugin .zip. */
  pickZip(title: string): Promise<string | null>;
  /** The plugin directory's index.json (GitHub, or the jsDelivr mirror). */
  pluginIndexFetch(): Promise<string>;
  /** Install from GitHub: a checked release (url + sha256 from the directory) or a repository's latest plugin.zip. */
  pluginInstallGithub(repo: string, url?: string, sha256?: string, id?: string): Promise<unknown>;
  /** The main window is alive (code plugins running or not); see plugins.rs. */
  pluginHeartbeat(running: boolean): Promise<void>;
  /** Whether the window hung last time while plugins ran (asked once at start). */
  pluginTakeSafeFlag(): Promise<boolean>;
  /** Write a new plugin from the template into an empty folder. */
  pluginScaffold(dir: string, files: Record<string, string>): Promise<void>;
  /** Let the desktop pet say something (from a plugin). */
  petSay(text: string): Promise<void>;
  onPetSay(cb: (text: string) => void): Promise<Unlisten>;
  /** Pet friends: signed in to the Kero GitHub App, and whether it is set up in this build. */
  socialStatus(): Promise<SocialStatus>;
  /** Device sign-in: opens github.com/login/device; show the user code. */
  socialLoginStart(): Promise<DeviceCode>;
  socialLoginPoll(deviceCode: string): Promise<{ status: "pending" | "slow_down" | "ok"; login: string }>;
  socialLogout(): Promise<void>;
  /** Sign out and delete social/ (friends, messages, the message key). */
  socialForget(): Promise<void>;
  /** A GitHub API call, only for Kero-Agent/pet-plaza and /user. */
  socialApi(method: string, path: string, body?: unknown, etag?: string): Promise<SocialReply>;
  socialPublicKey(): Promise<string>;
  /** Seal a message for a friend's public key ("kero1:…"). */
  socialSeal(to: string, text: string): Promise<string>;
  /** Open a sealed message: the sender's public key and the text. */
  socialOpen(sealed: string): Promise<{ from: string; text: string }>;
  /** A friend's pet came over: shown by the desktop pet. */
  socialGuest(guest: unknown): Promise<void>;
  onSocialGuest(cb: (guest: unknown) => void): Promise<Unlisten>;
  /** Friends studying with you right now (shown by the desktop pet). */
  socialBuddies(cards: unknown[]): Promise<void>;
  onSocialBuddies(cb: (cards: unknown[]) => void): Promise<Unlisten>;
  /** The pet plaza's public lists: homes.json, featured.json, events.json, blocklist.json. */
  socialPlazaFile(name: string): Promise<string>;
  /** Save a file the user picked a place for; data is base64 (a PNG photo). */
  saveBase64File(path: string, data: string): Promise<void>;
  /** The desktop pet treated a guest (the main window sends it). */
  socialTreat(req: { guest: string; item: string }): Promise<void>;
  onSocialTreat(cb: (req: { guest: string; item: string }) => void): Promise<Unlisten>;
  cacheRead(name: string): Promise<string>;
  cacheWrite(name: string, content: string): Promise<void>;
  researchFetch(url: string, apiKey?: string): Promise<string>;
  /** A journal's RSS / Atom table of contents (https, not the local network). */
  researchFeed(url: string): Promise<string>;
  /** Semantic Scholar's recommendations (the one research call with a body). */
  researchPost(url: string, body: unknown): Promise<string>;
  radarSetConfig(input: RadarSettingsInput): Promise<AppInfo>;
  radarKeys(): Promise<{ openalex: boolean; s2: boolean }>;
  radarKeySet(name: "openalex" | "s2", key: string): Promise<{ openalex: boolean; s2: boolean }>;
  radarAi(input: RadarAiInput): Promise<RadarAiOut>;
  radarEmbed(texts: string[]): Promise<number[][]>;
  /** Delete the radar's day files older than `keepDays`. */
  radarPrune(keepDays: number): Promise<number>;
  /** Download an arXiv PDF into a library entry. */
  paperFetchArxivPdf(id: string, arxiv: string): Promise<PaperMeta>;
  /** ccf-deadlines' conference list as JSON. */
  confDeadlinesFetch(): Promise<string>;
  notify(title: string, body: string): Promise<void>;
  trayStatus(text: string): Promise<void>;
  focusSoundsDir(): Promise<string>;
  focusSoundImport(path: string): Promise<string>;
  /** A built-in focus sound, downloaded once and cached; its local path ("" in the preview). */
  focusSoundCached(name: string): Promise<string>;
  audioList(dir: string): Promise<{ name: string; path: string }[]>;
  onQuickCapture(cb: () => void): Promise<Unlisten>;
  /** URL the web view can load for a local file (images, music). */
  fileUrl(path: string): string;
  pickImages(title: string): Promise<string[]>;
  projectNotesWrite(id: string, content: string): Promise<void>;
  submissionFiles(id: string): Promise<FileEntry[]>;
  submissionAttach(id: string, paths: string[]): Promise<void>;
  submissionOpenFile(id: string, name: string, reveal: boolean): Promise<void>;
  submissionRemoveFile(id: string, name: string): Promise<void>;

  /** What dropped / picked files are (kind, sha256, a folder's source files). */
  manuscriptInspect(paths: string[]): Promise<MsInspected[]>;
  /** Copy files into version `version` of a project paper (folders become zip snapshots). */
  manuscriptImport(pid: string, mid: string, version: number, items: { path: string; kind: string; name?: string }[]): Promise<MsStored[]>;
  /** A version's source from a GitHub repository archive. */
  manuscriptImportGithub(pid: string, mid: string, version: number, repo: string, gitRef: string): Promise<MsStored>;
  manuscriptVersionDelete(pid: string, mid: string, version: number): Promise<void>;
  manuscriptDiskUsage(pid: string, mid: string): Promise<number>;
  manuscriptZipList(pid: string, mid: string, version: number, name: string): Promise<ZipEntry[]>;
  manuscriptZipRead(pid: string, mid: string, version: number, name: string, entry: string): Promise<ArrayBuffer>;
  manuscriptSourceTexts(pid: string, mid: string, version: number, name: string): Promise<SourceText[]>;
  /** Linked local files: do they exist, when did they (a folder's sources) last change. */
  manuscriptPathStatus(paths: string[]): Promise<PathStatus[]>;

  /** Kero Connector: the port it listens on (0 = none) and the last extension that connected. */
  connectorStatus(): Promise<ConnectorStatus>;
  /** Write the browser extension into `<dir>/Kero-Connector`; returns that folder. */
  connectorExportExtension(dir: string): Promise<string>;
  connectorExtensionVersion(): Promise<string>;
  /** A paper saved from the browser extension (again with pdf = true once its PDF arrived). */
  onConnectorImported(cb: (e: { id: string; title: string; pdf: boolean; identify?: boolean }) => void): Promise<Unlisten>;

  aiSetConfig(input: AiSettingsInput): Promise<AppInfo>;
  aiModels(): Promise<string[]>;
  aiChat(input: AiChatInput): Promise<string>;
  aiCancel(requestId: string): Promise<void>;
  onAiStream(cb: (e: { id: string; delta: string }) => void): Promise<Unlisten>;
  onAiTool(cb: (e: { id: string; name: string; args: Record<string, unknown> }) => void): Promise<Unlisten>;
  /** A reply stopped early ("length": cut off by the length limit). */
  onAiStop(cb: (e: { id: string; reason: string }) => void): Promise<Unlisten>;
  briefData(date: string): Promise<BriefData>;
  briefRead(date: string): Promise<string | null>;
  briefWrite(date: string, content: string): Promise<void>;

  /** Sign in on GitHub's own page with the client built into Kero (AppInfo.githubBuiltin "web"). */
  githubLogin(): Promise<AppInfo>;
  /** The private repository this account keeps its Kero data in, when one can be told. */
  githubFindDataRepo(): Promise<RepoInfo | null>;
  /** Device-flow sign-in (clientId: your own OAuth App, "" = the one built into Kero). */
  githubDeviceStart(clientId: string): Promise<DeviceCode>;
  /** Open the page where the device-flow code is typed (a sheet over Kero on iPhone). */
  githubDeviceOpen(): Promise<void>;
  githubDevicePoll(deviceCode: string): Promise<{ status: "pending" | "slow_down" | "ok"; info?: AppInfo | null }>;
  githubSetToken(token: string): Promise<AppInfo>;
  githubDisconnect(): Promise<AppInfo>;
  githubRepos(): Promise<RepoInfo[]>;
  /** Read-only GitHub API for project repositories (path like "/repos/owner/name/commits?per_page=30"). */
  githubGet(path: string): Promise<unknown>;
  githubConnected(): Promise<boolean>;
  githubCreateRepo(name: string): Promise<RepoInfo>;
  githubConfigure(input: { repo: string; autoSync: boolean; intervalMin: number; syncPdfs: boolean; deviceName: string }): Promise<AppInfo>;
  /** Sign in to OneDrive / Dropbox for sync (clientId: your own app registration, "" = built in). */
  cloudConnect(provider: "onedrive" | "dropbox", clientId: string): Promise<AppInfo>;
  cloudDisconnect(): Promise<AppInfo>;
  /** Choose the sync service and the options all of them share. */
  syncSettings(input: { provider: SyncProvider; folder: string; autoSync: boolean; intervalMin: number; syncPdfs: boolean; deviceName: string }): Promise<AppInfo>;
  cloudWebUrl(): Promise<string>;
  widgetSetEnabled(enabled: boolean): Promise<AppInfo>;
  widgetConfigure(input: { level: string; effect: string; opacity: number; allSpaces: boolean }): Promise<AppInfo>;
  widgetSaveLayout(layout: unknown): Promise<void>;
  widgetSaveBounds(x: number, y: number, width: number, height: number): Promise<void>;
  widgetEdit(edit: boolean): Promise<void>;
  widgetOpenMain(target: NavigateTarget | null): Promise<void>;
  // desktop pet
  petConfigure(input: Partial<Pick<PetConfig, "enabled" | "top" | "size" | "sticker" | "walk" | "reminders">>): Promise<AppInfo>;
  petSavePosition(x: number, y: number): Promise<void>;
  petHideFor(minutes: number): Promise<void>;
  /** Areas of the pet window (logical px) that take the mouse; elsewhere clicks go through. */
  petHitRects(rects: { x: number; y: number; w: number; h: number }[]): Promise<void>;
  /** Research activity since then (RFC 3339) that earns the pet rewards. */
  petActivity(since: string): Promise<PetActivity[]>;
  /** Tell the other windows the pet changed. */
  petNotify(): Promise<void>;
  onPetChanged(cb: () => void): Promise<Unlisten>;
  onPetConfig(cb: () => void): Promise<Unlisten>;
  journalAppend(date: string, text: string): Promise<void>;
  taskSetDone(projectId: string, cardId: string, done: boolean): Promise<void>;
  onWidgetEdit(cb: (edit: boolean) => void): Promise<Unlisten>;
  onWidgetConfig(cb: () => void): Promise<Unlisten>;
  onNavigate(cb: (t: NavigateTarget) => void): Promise<Unlisten>;
  /** Current window moved or resized (logical px), debounced by the caller. */
  onWindowBounds(cb: (b: { x: number; y: number; width: number; height: number }) => void): Promise<Unlisten>;
  windowStartResize(): Promise<void>;
  licenseActivate(key: string): Promise<AppInfo>;
  /** Activate with the license issued to a Google account that is signed in, instead of typing the key. */
  licenseActivateGoogle(email: string): Promise<{ status: "ok" | "no_license" | "other_device" | "revoked" | "google" | "unavailable"; info: AppInfo }>;
  licenseRefresh(): Promise<AppInfo>;
  licenseDeactivate(): Promise<AppInfo>;
  /** App Store build: Kero Pro's price per period and the free trial this Apple ID can still have (available false before it is set up in App Store Connect). */
  storeProduct(): Promise<StoreProduct>;
  /** Subscribe to Kero Pro with Apple's sheet; "pending" waits for approval (Ask to Buy). */
  storePurchase(): Promise<{ status: "ok" | "cancelled" | "pending" | "failed"; error: string; info: AppInfo }>;
  /** Restore Purchases: ask the App Store again what this Apple ID owns. */
  storeRestore(): Promise<AppInfo>;
  /** Apple's sheet to change or cancel the subscription; then what this Apple ID has. */
  storeManage(): Promise<AppInfo>;
  onLicenseChanged(cb: (info: AppInfo) => void): Promise<Unlisten>;
  updateCheck(): Promise<UpdateStatus>;
  updateStatus(): Promise<UpdateStatus>;
  updateInstall(): Promise<void>;
  updatePrefs(input: { autoCheck: boolean; skipVersion?: string }): Promise<AppInfo>;
  mailSetPrefs(prefs: MailPrefs): Promise<AppInfo>;
  /** The mail view is open (no notifications while you're reading mail). */
  mailViewActive(active: boolean): Promise<void>;
  onMailNew(cb: (e: MailNewEvent) => void): Promise<Unlisten>;
  onUpdateAvailable(cb: (l: LatestRelease) => void): Promise<Unlisten>;
  onUpdateProgress(cb: (p: UpdateProgress) => void): Promise<Unlisten>;
  feedbackDiagnostics(): Promise<string>;
  diagPendingCrash(): Promise<CrashReport | null>;
  diagAckCrash(): Promise<void>;
  diagReport(crashId: string | null): Promise<string>;
  diagUptime(): Promise<number>;
  diagLogDir(): Promise<string>;
  diagLog(level: "error" | "warn" | "info", message: string): Promise<void>;
  feedbackSend(input: FeedbackInput): Promise<void>;
  feedbackIssueUrl(input: FeedbackInput): Promise<string>;
  syncNow(): Promise<SyncStatus>;
  syncStatus(): Promise<SyncStatus>;
  // 1.5 sync safeguards: answer a paused sync ("delete" needs the counts the user saw).
  syncResolve(input: { choice: "delete" | "keep"; deleteLocal: number; deleteRemote: number }): Promise<SyncStatus>;
  onSyncStatus(cb: (s: SyncStatus) => void): Promise<Unlisten>;

  pickFolder(title: string): Promise<string | null>;
  pickFiles(title: string): Promise<string[]>;
  saveAsDialog(title: string, defaultName: string): Promise<string | null>;
  pickPdfs(title: string, multiple: boolean): Promise<string[]>;
  saveFileDialog(title: string, defaultName: string): Promise<string | null>;
  saveTextFile(path: string, content: string): Promise<void>;
  confirm(message: string): Promise<boolean>;
  revealInFolder(path: string): Promise<void>;
  openUrl(url: string): Promise<void>;
  /** The system print dialog for this window (its "Save as PDF" makes the PDF). */
  printPage(): Promise<void>;
  onVaultChanged(cb: (paths: string[]) => void): Promise<Unlisten>;
  onVaultReady(cb: () => void): Promise<Unlisten>;
  /** Files dropped onto the window. `over` is true while dragging over it. */
  onFileDrop(cb: (e: { type: "over" | "drop" | "leave"; paths: string[]; x?: number; y?: number }) => void): Promise<Unlisten>;

  // iPhone only
  /** Notification permission ("granted" | "denied" | "prompt"); `request` asks when undecided. */
  mobileNotifyPermission(request: boolean): Promise<string>;
  /** Replace all pending reminders (soonest first; iOS keeps at most 64). */
  mobileSchedule(items: MobileReminder[]): Promise<{ scheduled: number; permission: string }>;
  /** What the home-screen widget shows (JSON). */
  mobileWidget(snapshot: string): Promise<void>;
  // 1.5 widgets
  /** What was tapped on the home-screen widgets since last asked (asking empties the list). */
  mobileWidgetActions(): Promise<WidgetAction[]>;
  /** When this install stops opening (Unix ms; 0 = no limit, e.g. TestFlight). */
  mobileInstallExpiry(): Promise<number>;
  /** Launched for screenshots with the sample data. */
  mobileLaunchSample(): Promise<boolean>;
}

// 1.5 widgets
/** One tap on a button of a home-screen widget, waiting for the app to do it. */
export interface WidgetAction {
  id: string;
  /** "feed" | "wash" | "play" | "pat" (the pet), "done" (a due item). */
  kind: string;
  /** When it was tapped (Unix ms). */
  at: number;
  /** "done": the due item's key. */
  key?: string;
}

/** A local notification for the iPhone app: once (`atMs`) or every week. */
export interface MobileReminder {
  id: number;
  title: string;
  body: string;
  atMs?: number;
  /** weekday 1 = Sunday … 7 = Saturday. */
  weekly?: { weekday: number; hour: number; minute: number };
}

const tauriApi: Api = {
  getAppInfo: () => invoke("get_app_info"),
  setDataDir: (path) => invoke("set_data_dir", { path }),
  setGoogleClient: (clientId, clientSecret) => invoke("set_google_client", { clientId, clientSecret }),
  setCalendarHidden: (key, hidden) => invoke("set_calendar_hidden", { key, hidden }),
  setUiPrefs: (prefs) => invoke("set_ui_prefs", { prefs }),

  journalRead: (date) => invoke("journal_read", { date }),
  journalWrite: (date, content) => invoke("journal_write", { date, content }),
  journalMonth: (month) => invoke("journal_month", { month }),
  journalTemplate: (date, lang) => invoke("journal_template", { date, lang }),
  journalRange: (start, end) => invoke("journal_range", { start, end }),
  weeklyRead: (key) => invoke("weekly_read", { key }),
  weeklyWrite: (key, content) => invoke("weekly_write", { key, content }),
  weeklyTemplate: (key, lang) => invoke("weekly_template", { key, lang }),

  templateRead: (kind) => invoke("template_read", { kind }),
  templateWrite: (kind, content) => invoke("template_write", { kind, content }),
  templateDefault: (kind, lang) => invoke("template_default", { kind, lang }),

  search: (query) => invoke("search", { query }),
  listConflicts: () => invoke("list_conflicts"),
  readConflict: (rel) => invoke("read_conflict", { rel }),
  resolveConflict: (rel, action) => invoke("resolve_conflict", { rel, action }),

  googleAddAccount: (input) => invoke("google_add_account", { input: input ?? null }),
  googleReauthAccount: (email) => invoke("google_reauth_account", { email }),
  googleAccountStatus: () => invoke("google_account_status"),
  googleRemoveAccount: (email) => invoke("google_remove_account", { email }),
  calendarList: () => invoke("calendar_list"),
  calendarEvents: (timeMin, timeMax) => invoke("calendar_events", { timeMin, timeMax }),
  calendarCreateEvent: (input) => invoke("calendar_create_event", { input }),
  calendarPatchEvent: (input) => invoke("calendar_patch_event", { input }),
  calendarDeleteEvent: (account, calendarId, eventId) => invoke("calendar_delete_event", { account, calendarId, eventId }),
  calendarCreateCalendar: (account, summary, timeZone) => invoke("calendar_create_calendar", { account, summary, timeZone }),
  // 1.5 shared Drive folder
  googleDriveGrant: (account) => invoke("google_drive_grant", { account }),
  driveFolderCreate: (account, name) => invoke("drive_folder_create", { account, name }),
  driveFolderGet: (account, folderId) => invoke("drive_folder_get", { account, folderId }),
  driveList: (account, folderId) => invoke("drive_list", { account, folderId }),
  driveCreate: (account, folderId, kind, name) => invoke("drive_create", { account, folderId, kind, name }),
  driveUpload: (account, folderId, path) => invoke("drive_upload", { account, folderId, path }),
  driveRename: (account, fileId, name) => invoke("drive_rename", { account, fileId, name }),
  driveTrash: (account, fileId) => invoke("drive_trash", { account, fileId }),
  drivePermissions: (account, fileId) => invoke("drive_permissions", { account, fileId }),
  driveInvite: (account, fileId, email, role, message) => invoke("drive_invite", { account, fileId, email, role, message: message ?? null }),
  driveSetRole: (account, fileId, permissionId, role) => invoke("drive_set_role", { account, fileId, permissionId, role }),
  driveUnshare: (account, fileId, permissionId) => invoke("drive_unshare", { account, fileId, permissionId }),

  libraryList: () => invoke("library_list"),
  libraryImport: (paths) => invoke("library_import", { paths }),
  libraryCreate: (meta) => invoke("library_create", { meta }),
  libraryUpdate: (meta) => invoke("library_update", { meta }),
  libraryBulkUpdate: (ids, patch) => invoke("library_bulk_update", { ids, patch }),
  libraryDelete: (id) => invoke("library_delete", { id }),
  paperAttachPdf: (id, path) => invoke("paper_attach_pdf", { id, path }),
  paperPdf: (id) => invoke("paper_pdf", { id }),
  paperPdfPath: (id) => invoke("paper_pdf_path", { id }),
  paperAnnotationsRead: (id) => invoke("paper_annotations_read", { id }),
  paperAnnotationsWrite: (id, content) => invoke("paper_annotations_write", { id, content }),
  paperNotesRead: (id) => invoke("paper_notes_read", { id }),
  paperNotesWrite: (id, content) => invoke("paper_notes_write", { id, content }),
  collectionsRead: () => invoke("library_collections_read"),
  collectionsWrite: (content) => invoke("library_collections_write", { content }),
  lookupMetadata: (query) => invoke("lookup_metadata", { query }),

  gmailList: (input) => invoke("gmail_list", { input }),
  gmailUnreadCounts: () => invoke("gmail_unread_counts"),
  gmailThread: (account, threadId) => invoke("gmail_thread", { account, threadId }),
  gmailModify: (account, threadId, add, remove) => invoke("gmail_modify", { account, threadId, add, remove }),
  gmailTrash: (account, threadId) => invoke("gmail_trash", { account, threadId }),
  gmailSend: (input) => invoke("gmail_send", { input }),
  gmailSignature: (account) => invoke("gmail_signature", { account }),
  gmailSaveAttachment: (account, messageId, attachmentId, path) =>
    invoke("gmail_save_attachment", { account, messageId, attachmentId, path }),
  gmailAttachmentToAsset: (account, messageId, attachmentId, dir, filename) =>
    invoke("gmail_attachment_to_asset", { account, messageId, attachmentId, dir, filename }),

  recordsList: (dir) => invoke("records_list", { dir }),
  recordSave: (dir, record) => invoke("record_save", { dir, record }),
  recordPatch: (dir, id, patch) => invoke("record_patch", { dir, id, patch }),
  overview: () => invoke("overview"),
  recordDelete: (dir, id) => invoke("record_delete", { dir, id }),
  projectsList: () => invoke("projects_list"),
  projectSave: (project) => invoke("project_save", { project }),
  projectDelete: (id) => invoke("project_delete", { id }),
  projectNotesRead: (id) => invoke("project_notes_read", { id }),
  assetWrite: (dir, name, base64) => invoke("asset_write", { dir, name, data: base64 }),
  libraryPdfFetch: (id) => invoke("library_pdf_fetch", { id }),
  pluginSaveFiles: (id, files) => invoke("plugin_save_files", { id, files }),
  shareFile: (rel) => invoke("share_file", { rel }),
  shareText: (name, content) => invoke("share_text", { name, content }),
  assetImport: (dir, path) => invoke("asset_import", { dir, path }),
  assetImportImage: (dir, path) => invoke("asset_import_image", { dir, path }),
  assetWriteImage: (dir, name, bytes) => invoke("asset_write_image", bytes, { headers: { "x-dir": encodeURIComponent(dir), "x-name": encodeURIComponent(name) } }),
  fileImport: (dir, path) => invoke("file_import", { dir, path }),
  assetBytes: (dir, name) => invoke("asset_bytes", { dir, name }),
  assetTrash: (dir, name) => invoke("asset_trash", { dir, name }),
  openDataFile: (path, reveal) => invoke("open_data_file", { path, reveal }),
  fileReadBase64: (path) => invoke("file_read_base64", { path }),
  paperBacklinks: (id) => invoke("paper_backlinks", { id }),
  graphData: () => invoke("graph_data"),
  graphMentions: (id) => invoke("graph_mentions", { id }),
  graphLinkMention: (path, phrase, href) => invoke("graph_link_mention", { path, phrase, href }),
  dataRead: (rel) => invoke("data_read", { rel }),
  dataWrite: (rel, content) => invoke("data_write", { rel, content }),
  dataAppend: (rel, line) => invoke("data_append", { rel, line }),
  // 1.5 report
  reportRead: (pid, name) => invoke("report_read", { pid, name }),
  reportWrite: (pid, name, content) => invoke("report_write", { pid, name, content }),
  reportDelete: (pid, name) => invoke("report_delete", { pid, name }),
  moduleDataSize: (module) => invoke("module_data_size", { module }),
  moduleDeleteData: (module) => invoke("module_delete_data", { module }),
  moduleTrashList: () => invoke("module_trash_list"),
  moduleRestore: (id) => invoke("module_restore", { id }),
  pluginsList: () => invoke("plugins_list"),
  pluginFile: (id, path) => invoke("plugin_file", { id, path }),
  pluginInstallFile: (path) => invoke("plugin_install_file", { path }),
  pluginUninstall: (id, deleteData) => invoke("plugin_uninstall", { id, deleteData }),
  pluginSetState: (id, enabled, granted) => invoke("plugin_set_state", { id, enabled, granted }),
  pluginStorageRead: (id) => invoke("plugin_storage_read", { id }),
  pluginStorageWrite: (id, content) => invoke("plugin_storage_write", { id, content }),
  pluginFetch: (id, req) => invoke("plugin_fetch", { id, req }),
  pluginSecretGet: (id, key) => invoke("plugin_secret_get", { id, key }),
  pluginSecretSet: (id, key, value) => invoke("plugin_secret_set", { id, key, value }),
  pluginDevAdd: (path) => invoke("plugin_dev_add", { path }),
  pluginDevRemove: (path) => invoke("plugin_dev_remove", { path }),
  onPluginDevChanged: (cb) => listen<string>("plugin-dev-changed", (e) => cb(e.payload)),
  pickZip: async (title) => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const res = await open({ multiple: false, title, filters: [{ name: "Kero plugin", extensions: ["zip"] }] });
    return typeof res === "string" ? res : null;
  },
  pluginIndexFetch: () => invoke("plugin_index_fetch"),
  pluginInstallGithub: (repo, url, sha256, id) => invoke("plugin_install_github", { repo, url: url ?? null, sha256: sha256 ?? null, id: id ?? null }),
  pluginHeartbeat: (running) => invoke("plugin_heartbeat", { running }),
  pluginTakeSafeFlag: () => invoke("plugin_take_safe_flag"),
  pluginScaffold: (dir, files) => invoke("plugin_scaffold", { dir, files }),
  petSay: (text) => emit("pet-say", text),
  onPetSay: (cb) => listen<string>("pet-say", (e) => cb(e.payload)),
  socialStatus: () => invoke("social_status"),
  socialLoginStart: () => invoke("social_login_start"),
  socialLoginPoll: (deviceCode) => invoke("social_login_poll", { deviceCode }),
  socialLogout: () => invoke("social_logout"),
  socialForget: () => invoke("social_forget"),
  socialApi: (method, path, body, etag) => invoke("social_api", { method, path, body: body ?? null, etag: etag ?? null }),
  socialPublicKey: () => invoke("social_public_key"),
  socialSeal: (to, text) => invoke("social_seal", { to, text }),
  socialOpen: (sealed) => invoke("social_open", { sealed }),
  socialGuest: (guest) => emit("social-guest", guest),
  onSocialGuest: (cb) => listen<unknown>("social-guest", (e) => cb(e.payload)),
  socialBuddies: (cards) => emit("social-buddies", cards),
  onSocialBuddies: (cb) => listen<unknown[]>("social-buddies", (e) => cb(Array.isArray(e.payload) ? e.payload : [])),
  socialPlazaFile: (name) => invoke("social_plaza_file", { name }),
  saveBase64File: (path, data) => invoke("save_base64_file", { path, data }),
  socialTreat: (req) => emit("social-treat", req),
  onSocialTreat: (cb) => listen<{ guest: string; item: string }>("social-treat", (e) => cb(e.payload)),
  cacheRead: (name) => invoke("cache_read", { name }),
  cacheWrite: (name, content) => invoke("cache_write", { name, content }),
  researchFetch: (url, apiKey) => invoke("research_fetch", { url, apiKey: apiKey ?? null }),
  researchFeed: (url) => invoke("research_feed", { url }),
  researchPost: (url, body) => invoke("research_post", { url, body }),
  radarSetConfig: (input) => invoke("radar_set_config", { input }),
  radarKeys: () => invoke("radar_keys"),
  radarKeySet: (name, key) => invoke("radar_key_set", { name, key }),
  radarAi: (input) => invoke("radar_ai", { input }),
  radarEmbed: (texts) => invoke("radar_embed", { texts }),
  radarPrune: (keepDays) => invoke("radar_prune", { keepDays }),
  paperFetchArxivPdf: (id, arxiv) => invoke("paper_fetch_arxiv_pdf", { id, arxiv }),
  confDeadlinesFetch: () => invoke("conf_deadlines_fetch"),
  notify: (title, body) => invoke("notify", { title, body }),
  trayStatus: (text) => invoke("tray_status", { text }),
  audioList: (dir) => invoke("audio_list", { dir }),
  focusSoundsDir: () => invoke("focus_sounds_dir"),
  focusSoundImport: (path) => invoke("focus_sound_import", { path }),
  focusSoundCached: (name) => invoke("focus_sound_cached", { name }),
  onQuickCapture: (cb) => listen("quick-capture", () => cb()),
  fileUrl: (path) => convertFileSrc(path),
  pickImages: async (title) => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const res = await open({ multiple: true, title, filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "heic"] }] });
    if (!res) return [];
    return Array.isArray(res) ? res : [res];
  },
  projectNotesWrite: (id, content) => invoke("project_notes_write", { id, content }),
  submissionFiles: (id) => invoke("submission_files", { id }),
  submissionAttach: (id, paths) => invoke("submission_attach", { id, paths }),
  submissionOpenFile: (id, name, reveal) => invoke("submission_open_file", { id, name, reveal }),
  submissionRemoveFile: (id, name) => invoke("submission_remove_file", { id, name }),
  manuscriptInspect: (paths) => invoke("manuscript_inspect", { paths }),
  manuscriptImport: (pid, mid, version, items) => invoke("manuscript_import", { pid, mid, version, items }),
  manuscriptImportGithub: (pid, mid, version, repo, gitRef) => invoke("manuscript_import_github", { pid, mid, version, repo, gitRef }),
  manuscriptVersionDelete: (pid, mid, version) => invoke("manuscript_version_delete", { pid, mid, version }),
  manuscriptDiskUsage: (pid, mid) => invoke("manuscript_disk_usage", { pid, mid }),
  manuscriptZipList: (pid, mid, version, name) => invoke("manuscript_zip_list", { pid, mid, version, name }),
  manuscriptZipRead: (pid, mid, version, name, entry) => invoke("manuscript_zip_read", { pid, mid, version, name, entry }),
  manuscriptSourceTexts: (pid, mid, version, name) => invoke("manuscript_source_texts", { pid, mid, version, name }),
  manuscriptPathStatus: (paths) => invoke("manuscript_path_status", { paths }),
  connectorStatus: () => invoke("connector_status"),
  connectorExportExtension: (dir) => invoke("connector_export_extension", { dir }),
  connectorExtensionVersion: () => invoke("connector_extension_version"),
  onConnectorImported: (cb) => listen<{ id: string; title: string; pdf: boolean; identify?: boolean }>("connector-imported", (e) => cb(e.payload)),

  aiSetConfig: (input) => invoke("ai_set_config", { input }),
  aiModels: () => invoke("ai_models"),
  aiChat: (input) => invoke("ai_chat", { input }),
  aiCancel: (requestId) => invoke("ai_cancel", { requestId }),
  onAiStream: (cb) => listen<{ id: string; delta: string }>("ai-stream", (e) => cb(e.payload)),
  onAiTool: (cb) => listen<{ id: string; name: string; args: Record<string, unknown> }>("ai-tool", (e) => cb(e.payload)),
  onAiStop: (cb) => listen<{ id: string; reason: string }>("ai-stop", (e) => cb(e.payload)),
  briefData: (date) => invoke("brief_data", { date }),
  briefRead: (date) => invoke("brief_read", { date }),
  briefWrite: (date, content) => invoke("brief_write", { date, content }),

  githubLogin: () => invoke("github_login"),
  githubFindDataRepo: () => invoke("github_find_data_repo"),
  githubDeviceStart: (clientId) => invoke("github_device_start", { clientId }),
  githubDeviceOpen: () => invoke("github_device_open"),
  githubDevicePoll: (deviceCode) => invoke("github_device_poll", { deviceCode }),
  githubSetToken: (token) => invoke("github_set_token", { token }),
  githubDisconnect: () => invoke("github_disconnect"),
  githubRepos: () => invoke("github_repos"),
  githubGet: (path) => invoke("github_get", { path }),
  githubConnected: () => invoke("github_connected"),
  githubCreateRepo: (name) => invoke("github_create_repo", { name }),
  githubConfigure: (input) => invoke("github_configure", { input }),
  cloudConnect: (provider, clientId) => invoke("cloud_connect", { provider, clientId }),
  cloudDisconnect: () => invoke("cloud_disconnect"),
  syncSettings: (input) => invoke("sync_settings", { input }),
  cloudWebUrl: () => invoke("cloud_web_url"),
  widgetSetEnabled: (enabled) => invoke("widget_set_enabled", { enabled }),
  widgetConfigure: (input) => invoke("widget_configure", { input }),
  widgetSaveLayout: (layout) => invoke("widget_save_layout", { layout }),
  widgetSaveBounds: (x, y, width, height) => invoke("widget_save_bounds", { x, y, width, height }),
  widgetEdit: (edit) => invoke("widget_edit", { edit }),
  widgetOpenMain: (target) => invoke("widget_open_main", { target }),
  petConfigure: (input) => invoke("pet_configure", { input }),
  petSavePosition: (x, y) => invoke("pet_save_position", { x, y }),
  petHideFor: (minutes) => invoke("pet_hide_for", { minutes }),
  petHitRects: (rects) => invoke("pet_hit_rects", { rects }),
  petActivity: (since) => invoke("pet_activity", { since }),
  petNotify: () => emit("pet-changed", {}),
  onPetChanged: (cb) => listen("pet-changed", () => cb()),
  onPetConfig: (cb) => listen("pet-config", () => cb()),
  journalAppend: (date, text) => invoke("journal_append", { date, text }),
  taskSetDone: (projectId, cardId, done) => invoke("task_set_done", { projectId, cardId, done }),
  onWidgetEdit: (cb) => listen<boolean>("widget-edit", (e) => cb(e.payload)),
  onWidgetConfig: (cb) => listen("widget-config", () => cb()),
  onNavigate: (cb) => listen<NavigateTarget>("navigate", (e) => cb(e.payload)),
  onWindowBounds: async (cb) => {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    const report = async () => {
      const f = await win.scaleFactor();
      const p = (await win.outerPosition()).toLogical(f);
      const s = (await win.innerSize()).toLogical(f);
      cb({ x: p.x, y: p.y, width: s.width, height: s.height });
    };
    const a = await win.onMoved(() => void report());
    const b = await win.onResized(() => void report());
    return () => {
      a();
      b();
    };
  },
  windowStartResize: async () => {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().startResizeDragging("SouthEast");
  },
  licenseActivate: (key) => invoke("license_activate", { key }),
  licenseActivateGoogle: (email) => invoke("license_activate_google", { email }),
  licenseRefresh: () => invoke("license_refresh"),
  licenseDeactivate: () => invoke("license_deactivate"),
  storeProduct: () => invoke("store_product"),
  storePurchase: () => invoke("store_purchase"),
  storeRestore: () => invoke("store_restore"),
  storeManage: () => invoke("store_manage"),
  onLicenseChanged: (cb) => listen<AppInfo>("license-changed", (e) => cb(e.payload)),
  updateCheck: () => invoke("update_check"),
  updateStatus: () => invoke("update_status"),
  updateInstall: () => invoke("update_install"),
  updatePrefs: (input) => invoke("update_prefs", { input }),
  mailSetPrefs: (prefs) => invoke("mail_set_prefs", { prefs }),
  mailViewActive: (active) => invoke("mail_view_active", { active }),
  onMailNew: (cb) => listen<MailNewEvent>("mail-new", (e) => cb(e.payload)),
  onUpdateAvailable: (cb) => listen<LatestRelease>("update-available", (e) => cb(e.payload)),
  onUpdateProgress: (cb) => listen<UpdateProgress>("update-progress", (e) => cb(e.payload)),
  feedbackDiagnostics: () => invoke("feedback_diagnostics"),
  diagPendingCrash: () => invoke("diag_pending_crash"),
  diagAckCrash: () => invoke("diag_ack_crash"),
  diagReport: (crashId) => invoke("diag_report", { crashId }),
  diagUptime: () => invoke("diag_uptime"),
  diagLogDir: () => invoke("diag_log_dir"),
  diagLog: (level, message) => invoke("diag_log", { level, message }),
  feedbackSend: (input) => invoke("feedback_send", { input }),
  feedbackIssueUrl: (input) => invoke("feedback_issue_url", { input }),
  syncNow: () => invoke("sync_now"),
  syncStatus: () => invoke("sync_status"),
  // 1.5 sync safeguards
  syncResolve: (input) => invoke("sync_resolve", { input }),
  onSyncStatus: (cb) => listen<SyncStatus>("sync-status", (e) => cb(e.payload)),

  pickFiles: async (title) => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const res = await open({ multiple: true, title });
    if (!res) return [];
    return Array.isArray(res) ? res : [res];
  },
  saveAsDialog: async (title, defaultName) => {
    const { save } = await import("@tauri-apps/plugin-dialog");
    return (await save({ title, defaultPath: defaultName })) ?? null;
  },
  pickFolder: async (title) => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const res = await open({ directory: true, multiple: false, title });
    return typeof res === "string" ? res : null;
  },
  pickPdfs: async (title, multiple) => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const res = await open({ multiple, title, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (!res) return [];
    return Array.isArray(res) ? res : [res];
  },
  saveFileDialog: async (title, defaultName) => {
    const { save } = await import("@tauri-apps/plugin-dialog");
    // The file type follows the suggested name (.bib, .csv, .svg, .keropet …).
    const ext = /\.([A-Za-z0-9]+)$/.exec(defaultName)?.[1]?.toLowerCase() ?? "bib";
    const res = await save({ title, defaultPath: defaultName, filters: [{ name: ext === "bib" ? "BibTeX" : ext.toUpperCase(), extensions: [ext] }] });
    return res ?? null;
  },
  saveTextFile: (path, content) => invoke("save_text_file", { path, content }),
  confirm: async (message) => {
    const { ask } = await import("@tauri-apps/plugin-dialog");
    return ask(message, { title: "Kero", kind: "warning" });
  },
  revealInFolder: async (path) => {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path);
  },
  openUrl: async (url) => {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  },
  // WKWebView ignores window.print(); macOS prints through the native web view instead.
  printPage: async () => (isMac ? invoke("print_page") : window.print()),
  mobileNotifyPermission: (request) => invoke("mobile_notify_permission", { request }),
  mobileSchedule: (items) => invoke("mobile_schedule", { items }),
  mobileWidget: (snapshot) => invoke("mobile_widget", { snapshot }),
  // 1.5 widgets
  mobileWidgetActions: () => invoke("mobile_widget_actions"),
  mobileInstallExpiry: () => invoke("mobile_install_expiry"),
  mobileLaunchSample: () => invoke("mobile_launch_sample"),
  onVaultChanged: (cb) => listen<string[]>("vault-changed", (e) => cb(e.payload)),
  onVaultReady: (cb) => listen("vault-ready", () => cb()),
  onFileDrop: async (cb) => {
    const { getCurrentWebview } = await import("@tauri-apps/api/webview");
    return getCurrentWebview().onDragDropEvent((e) => {
      const p = e.payload;
      // Physical pixels → CSS pixels, so the position works with elementFromPoint.
      const ratio = window.devicePixelRatio || 1;
      const pos = "position" in p && p.position ? { x: p.position.x / ratio, y: p.position.y / ratio } : {};
      if (p.type === "enter" || p.type === "over") cb({ type: "over", paths: "paths" in p ? p.paths : [], ...pos });
      else if (p.type === "drop") cb({ type: "drop", paths: p.paths, ...pos });
      else cb({ type: "leave", paths: [] });
    });
  },
};

/** Real backend inside the app; an in-memory mock when opened in a plain browser
 * (or when the iPhone app shows its sample data). */
let backend: Api = isTauri ? tauriApi : mockApi;
export const api: Api = new Proxy({} as Api, {
  get: (_t, key) => backend[key as keyof Api],
});

/** The real backend, also while the iPhone app shows its sample data. */
export const realApi: Api = isTauri ? tauriApi : mockApi;

/** The iPhone app's "sample data" mode switches to the in-memory backend. */
export function setSampleBackend(on: boolean) {
  backend = on || !isTauri ? mockApi : tauriApi;
}

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}
