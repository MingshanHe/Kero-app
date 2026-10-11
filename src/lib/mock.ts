// In-memory backend used when the UI runs in a normal browser (`npm run dev`
// without Tauri). Lets the interface be developed and previewed quickly.
import { addDays, format, startOfDay } from "date-fns";
import type { Api } from "./api";
import type { AppInfo, CalEvent, CalendarInfo, SearchHit } from "./types";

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
  version: "0.1.0-mock",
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
  journalTemplate: (date) => delay(`# ${date}\n\n## 今日完成\n- \n\n## 遇到的问题\n- \n\n## 明日计划\n- [ ] \n`),
  journalRange: (start, end) =>
    delay([...journal.entries()].filter(([k]) => k >= start && k <= end).sort().map(([date, content]) => ({ date, content }))),
  weeklyRead: (key) => delay(weekly.get(key) ?? null),
  weeklyWrite: async (key, content) => void weekly.set(key, content),
  weeklyTemplate: (key) => delay(`# ${key} 周报\n\n## 本周进展\n- \n\n## 问题与思考\n- \n\n## 下周计划\n- [ ] \n`),

  search: async (query) => {
    const hits: SearchHit[] = [];
    for (const [key, body] of journal) {
      const i = body.indexOf(query);
      if (query && i >= 0) {
        const s = Math.max(0, i - 20);
        hits.push({
          kind: "journal",
          key,
          path: `journal/${key}.md`,
          snippet: (body.slice(s, i) + "\u0001" + query + "\u0002" + body.slice(i + query.length, i + 40)).replace(/\n/g, " "),
        });
      }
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

  pickFolder: async () => "/Users/demo/Dropbox/Kero-Data",
  confirm: async (message) => window.confirm(message),
  revealInFolder: async () => {},
  openUrl: async (url) => void window.open(url, "_blank"),
  onVaultChanged: async () => () => {},
  onVaultReady: async () => () => {},
};
