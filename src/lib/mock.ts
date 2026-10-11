// In-memory backend used when the UI runs in a normal browser (`npm run dev`
// without Tauri). Lets the interface be developed and previewed quickly.
import { addDays, format, startOfDay } from "date-fns";
import type { Api } from "./api";
import type { AppInfo, CalEvent, CalendarInfo, PaperMeta, SearchHit } from "./types";
import { SAMPLE_PDF_BASE64 } from "./samplePdf";

const today = startOfDay(new Date());
const d = (offset: number) => format(addDays(today, offset), "yyyy-MM-dd");

const journal = new Map<string, string>([
  [
    d(-1),
    `# ${d(-1)}\n\n## 今日完成\n- 整理强化学习实验数据，跑完第 3 组 baseline\n- 精读 PPO 论文第 4 节\n\n## 遇到的问题\n- 仿真环境 reward 曲线震荡，需要检查归一化\n\n## 明日计划\n- [ ] 和导师讨论实验设计\n- [x] 更新周报\n`,
  ],
  [
    d(-3),
    `# ${d(-3)}\n\n## 今日完成\n- 组会汇报\n- 修改投稿论文的 Related Work\n`,
  ],
]);
const weekly = new Map<string, string>();
let info: AppInfo = {
  dataDir: "/Users/demo/Dropbox/Kero-Data",
  hasGoogleClient: true,
  googleClientId: "1234567890-demo.apps.googleusercontent.com",
  accounts: [
    { email: "hemingshan1999@gmail.com", name: "Mingshan", color: "#4f7cff" },
    { email: "mingshan@lab.example.ac.jp", name: "Lab", color: "#2fa36b" },
  ],
  hiddenCalendars: [],
  ui: null,
  version: "0.2.0-mock",
};

const calendars: CalendarInfo[] = [
  { account: info.accounts[0].email, id: "primary-a", summary: "个人", color: "#4f7cff", primary: true, accessRole: "owner", hidden: false },
  { account: info.accounts[0].email, id: "holidays", summary: "日本の祝日", color: "#9aa0a6", primary: false, accessRole: "reader", hidden: false },
  { account: info.accounts[1].email, id: "primary-b", summary: "实验室", color: "#2fa36b", primary: true, accessRole: "owner", hidden: false },
  { account: info.accounts[1].email, id: "seminar", summary: "研讨会", color: "#f2a33a", primary: false, accessRole: "writer", hidden: false },
];

function at(offset: number, h: number, m = 0) {
  const t = addDays(today, offset);
  t.setHours(h, m, 0, 0);
  return t.toISOString();
}

let events: CalEvent[] = [
  { id: "1", account: calendars[2].account, calendarId: "primary-b", title: "组会", start: at(0, 10), end: at(0, 11, 30), allDay: false, color: "#2fa36b", location: "S2-301" },
  { id: "2", account: calendars[0].account, calendarId: "primary-a", title: "和导师 1on1", start: at(0, 14), end: at(0, 14, 45), allDay: false, color: "#4f7cff" },
  { id: "3", account: calendars[3].account, calendarId: "seminar", title: "RL Reading Group", start: at(1, 16), end: at(1, 17, 30), allDay: false, color: "#f2a33a" },
  { id: "4", account: calendars[0].account, calendarId: "primary-a", title: "IROS 截稿", start: d(4), end: d(5), allDay: true, color: "#4f7cff" },
  { id: "5", account: calendars[2].account, calendarId: "primary-b", title: "实验平台维护", start: at(2, 9), end: at(2, 12), allDay: false, color: "#2fa36b" },
  { id: "6", account: calendars[1].account, calendarId: "holidays", title: "体育の日", start: d(-6), end: d(-5), allDay: true, color: "#9aa0a6" },
  { id: "7", account: calendars[0].account, calendarId: "primary-a", title: "论文修改", start: at(0, 10, 30), end: at(0, 12), allDay: false, color: "#4f7cff" },
];

const TEMPLATES: Record<string, string> = {
  daily: "# {{date}} {{weekday}}\n\n## 今日完成\n- \n\n## 遇到的问题\n- \n\n## 明日计划\n- [ ] \n",
  weekly: "# {{week}} 周报（{{start}} ~ {{end}}）\n\n## 本周进展\n- \n\n## 问题与思考\n- \n\n## 下周计划\n- [ ] \n",
};
const templates = new Map<string, string>(Object.entries(TEMPLATES));

const blankPaper = (p: Partial<PaperMeta>): PaperMeta => ({
  id: "", title: "", authors: [], year: null, venue: "", entryType: "article", volume: "", issue: "", pages: "",
  publisher: "", doi: "", arxiv: "", url: "", abstract: "", tags: [], collections: [], status: "unread",
  favorite: false, addedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), pdf: null, sha256: "",
  originalName: "", ...p,
});

let papers: PaperMeta[] = [
  blankPaper({
    id: "p-20261011-a1b2c3d4", title: "Proximal Policy Optimization Algorithms",
    authors: ["John Schulman", "Filip Wolski", "Prafulla Dhariwal", "Alec Radford", "Oleg Klimov"], year: 2017,
    venue: "arXiv", entryType: "preprint", arxiv: "1707.06347", url: "https://arxiv.org/abs/1707.06347",
    abstract: "We propose a new family of policy gradient methods for reinforcement learning.",
    tags: ["强化学习", "policy gradient"], collections: ["c-rl"], status: "reading", favorite: true, pdf: "paper.pdf",
    addedAt: at(-1, 9),
  }),
  blankPaper({
    id: "p-20261009-e5f6a7b8", title: "Deep learning", authors: ["Yann LeCun", "Yoshua Bengio", "Geoffrey Hinton"],
    year: 2015, venue: "Nature", volume: "521", issue: "7553", pages: "436-444", doi: "10.1038/nature14539",
    tags: ["survey"], status: "read", pdf: "paper.pdf", addedAt: at(-3, 9),
  }),
  blankPaper({
    id: "p-20261005-c9d0e1f2", title: "Soft Actor-Critic: Off-Policy Maximum Entropy Deep Reinforcement Learning with a Stochastic Actor",
    authors: ["Tuomas Haarnoja", "Aurick Zhou", "Pieter Abbeel", "Sergey Levine"], year: 2018, venue: "ICML",
    entryType: "inproceedings", tags: ["强化学习"], collections: ["c-rl"], pdf: null, addedAt: at(-6, 9),
  }),
];
let collections = JSON.stringify([{ id: "c-rl", name: "强化学习" }, { id: "c-thesis", name: "毕业论文" }]);
const annotations = new Map<string, string>([
  [
    "p-20261011-a1b2c3d4",
    JSON.stringify({
      highlights: [
        { id: "h1", page: 1, rects: [{ x: 0.118, y: 0.268, w: 0.62, h: 0.022 }], text: "We propose a new family of policy gradient methods for reinforcement learning",
          color: "#ffd84d", note: "核心贡献", createdAt: new Date().toISOString() },
      ],
    }),
  ],
]);
const notes = new Map<string, string>([["p-20261011-a1b2c3d4", "# 阅读笔记\n\n- clipped surrogate objective\n"]]);

function samplePdf(): ArrayBuffer {
  const bin = atob(SAMPLE_PDF_BASE64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

const delay = <T,>(v: T, ms = 60) => new Promise<T>((r) => setTimeout(() => r(v), ms));

export const mockApi: Api = {
  getAppInfo: () => delay({ ...info }),
  setDataDir: async (path) => ((info = { ...info, dataDir: path }), delay({ ...info })),
  setGoogleClient: async (clientId) => ((info = { ...info, googleClientId: clientId, hasGoogleClient: true }), delay({ ...info })),
  setCalendarHidden: async (key, hidden) => {
    info = { ...info, hiddenCalendars: hidden ? [...info.hiddenCalendars, key] : info.hiddenCalendars.filter((k) => k !== key) };
    return delay({ ...info });
  },

  journalRead: (date) => delay(journal.get(date) ?? null),
  journalWrite: async (date, content) => void journal.set(date, content),
  journalMonth: (month) => delay([...journal.keys()].filter((k) => k.startsWith(month)).sort()),
  journalTemplate: (date) => delay((templates.get("daily") ?? "").replace("{{date}}", date).replace("{{weekday}}", "")),
  journalRange: (start, end) =>
    delay([...journal.entries()].filter(([k]) => k >= start && k <= end).sort().map(([date, content]) => ({ date, content }))),
  weeklyRead: (key) => delay(weekly.get(key) ?? null),
  weeklyWrite: async (key, content) => void weekly.set(key, content),
  weeklyTemplate: (key) => delay((templates.get("weekly") ?? "").replace("{{week}}", key).replace("{{start}}", "").replace("{{end}}", "")),
  setUiPrefs: async (prefs) => ((info = { ...info, ui: prefs }), delay({ ...info })),
  templateRead: (kind) => delay(templates.get(kind) ?? ""),
  templateWrite: async (kind, content) => void templates.set(kind, content),
  templateDefault: (kind) => delay(TEMPLATES[kind]),

  search: async (query) => {
    const hits: SearchHit[] = [];
    for (const [key, body] of journal) {
      const i = body.indexOf(query);
      if (query && i >= 0) {
        const s = Math.max(0, i - 20);
        hits.push({
          kind: "journal",
          key,
          title: key,
          path: `journal/${key}.md`,
          snippet: (body.slice(s, i) + "\u0001" + query + "\u0002" + body.slice(i + query.length, i + 40)).replace(/\n/g, " "),
        });
      }
    }
    for (const p of papers) {
      const hay = `${p.title} ${p.authors.join(" ")} ${p.tags.join(" ")}`;
      const i = hay.toLowerCase().indexOf(query.toLowerCase());
      if (query && i >= 0) hits.push({ kind: "paper", key: p.id, title: p.title, path: `library/${p.id}/meta.json`,
        snippet: hay.slice(Math.max(0, i - 20), i) + "\u0001" + hay.slice(i, i + query.length) + "\u0002" + hay.slice(i + query.length, i + 60) });
    }
    return delay(hits);
  },
  listConflicts: () => delay([]),
  readConflict: () => delay(""),
  resolveConflict: async () => {},

  googleAddAccount: () => delay({ ...info }, 600),
  googleRemoveAccount: async (email) => ((info = { ...info, accounts: info.accounts.filter((a) => a.email !== email) }), delay({ ...info })),
  calendarList: () => delay(calendars.map((c) => ({ ...c, hidden: info.hiddenCalendars.includes(`${c.account}|${c.id}`) }))),
  calendarEvents: (timeMin, timeMax) =>
    delay(
      events.filter(
        (e) =>
          !info.hiddenCalendars.includes(`${e.account}|${e.calendarId}`) &&
          new Date(e.end.length === 10 ? e.end + "T00:00" : e.end) > new Date(timeMin) &&
          new Date(e.start.length === 10 ? e.start + "T00:00" : e.start) < new Date(timeMax),
      ),
    ),
  calendarCreateEvent: async (input) => {
    const cal = calendars.find((c) => c.id === input.calendarId);
    const ev: CalEvent = { ...input, id: String(Math.random()), color: cal?.color ?? "#4f7cff" };
    events = [...events, ev];
    return delay(ev);
  },

  libraryList: () => delay([...papers]),
  libraryImport: async (paths) => {
    const added = paths.map((p, i) =>
      blankPaper({ id: `p-new-${Date.now()}-${i}`, title: p.split("/").pop()?.replace(/\.pdf$/i, "") ?? "Untitled", pdf: "paper.pdf" }),
    );
    papers = [...added, ...papers];
    return delay({ added, duplicates: [], errors: [] });
  },
  libraryCreate: async (meta) => {
    const m = { ...meta, id: `p-new-${Date.now()}`, addedAt: new Date().toISOString(), pdf: null };
    papers = [m, ...papers];
    return delay(m);
  },
  libraryUpdate: async (meta) => {
    const m = { ...meta, updatedAt: new Date().toISOString() };
    papers = papers.map((p) => (p.id === m.id ? m : p));
    return delay(m);
  },
  libraryDelete: async (id) => void (papers = papers.filter((p) => p.id !== id)),
  paperAttachPdf: async (id) => {
    papers = papers.map((p) => (p.id === id ? { ...p, pdf: "paper.pdf" } : p));
    return delay(papers.find((p) => p.id === id)!);
  },
  paperPdf: async () => delay(samplePdf()),
  paperPdfPath: async (id) => `/Users/demo/Dropbox/Kero-Data/library/${id}/paper.pdf`,
  paperAnnotationsRead: (id) => delay(annotations.get(id) ?? '{"highlights":[]}'),
  paperAnnotationsWrite: async (id, content) => void annotations.set(id, content),
  paperNotesRead: (id) => delay(notes.get(id) ?? null),
  paperNotesWrite: async (id, content) => void notes.set(id, content),
  collectionsRead: () => delay(collections),
  collectionsWrite: async (content) => void (collections = content),
  lookupMetadata: async (query) =>
    delay(blankPaper({ title: "Attention Is All You Need", authors: ["Ashish Vaswani", "Noam Shazeer"], year: 2017, venue: "NeurIPS", doi: query }), 400),

  pickFolder: async () => "/Users/demo/Dropbox/Kero-Data",
  pickPdfs: async () => ["/Users/demo/Downloads/sample-paper.pdf"],
  saveFileDialog: async (_t, name) => `/Users/demo/Downloads/${name}`,
  saveTextFile: async () => {},
  onFileDrop: async () => () => {},
  confirm: async (message) => window.confirm(message),
  revealInFolder: async () => {},
  openUrl: async (url) => void window.open(url, "_blank"),
  onVaultChanged: async () => () => {},
  onVaultReady: async () => () => {},
};
