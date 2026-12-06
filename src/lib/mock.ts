// In-memory backend used when the UI runs in a normal browser (`npm run dev`
// without Tauri). Lets the interface be developed and previewed quickly.
import { addDays, format, startOfDay } from "date-fns";
import type { Api } from "./api";
import type { AppInfo, RepoInfo, SyncStatus, CalEvent, CalendarInfo, KEdge, KNode, MailMessage, PaperMeta, PluginInfo, Project, RecordFile, SearchHit, ThreadSummary, TrashedModule } from "./types";
import { checkDataPath } from "./dataPaths";
import { makeSocialMock } from "./socialMock";
import { makeRadarMock, radarFetch, scholarAlertThread } from "./radarMock";
// 1.5 shared Drive folder
import { DRIVE_SCOPE, makeDriveMock } from "./drive";
import { GMAIL_SCOPE } from "./types";
import { SAMPLE_PDF_BASE64 } from "./samplePdf";
import { occurrences, parseRRule } from "./rrule";

// Demo content follows the browser language (used for screenshots).
const MOCK_LANG = (() => {
  const q = typeof location !== "undefined" ? new URLSearchParams(location.search).get("lang") : null;
  const n = (q || (typeof navigator !== "undefined" ? navigator.language : "zh")).toLowerCase();
  return n.startsWith("ja") ? "ja" : n.startsWith("en") ? "en" : n.startsWith("ko") ? "ko" : "zh";
})();
// Korean previews use the English sample content unless a Korean one is given.
const L = (zh: string, en: string, ja: string, ko?: string) => (MOCK_LANG === "en" ? en : MOCK_LANG === "ja" ? ja : MOCK_LANG === "ko" ? ko ?? en : zh);

const today = startOfDay(new Date());
const d = (offset: number) => format(addDays(today, offset), "yyyy-MM-dd");

const journal = new Map<string, string>([
  [
    d(-1),
    L(`# ${d(-1)}\n\n## 今日完成\n- 整理强化学习实验数据，跑完第 3 组 baseline\n- 精读 PPO 论文第 4 节\n\n## 遇到的问题\n- 仿真环境 reward 曲线震荡，需要检查归一化\n\n## 明日计划\n- [ ] 和导师讨论实验设计\n- [x] 更新周报\n`, `# ${d(-1)}\n\n## Done today\n- Cleaned up the RL experiment data, finished baseline run #3\n- Close reading of the PPO paper, section 4\n\n## Problems\n- Reward curve oscillates in simulation — check normalization\n\n## Plan for tomorrow\n- [ ] Discuss the experiment design with my advisor\n- [x] Update the weekly report\n`, `# ${d(-1)}\n\n## 今日やったこと\n- 強化学習の実験データを整理、baseline 第 3 組を完了\n- PPO 論文の 4 章を精読\n\n## 課題\n- シミュレーションの報酬曲線が振動、正規化を確認\n\n## 明日の予定\n- [ ] 指導教員と実験設計を相談\n- [x] 週報を更新\n`),
  ],
  [
    d(-3),
    L(`# ${d(-3)}\n\n## 今日完成\n- 组会汇报\n- 修改投稿论文的 Related Work\n`, `# ${d(-3)}\n\n## Done today\n- Lab meeting presentation\n- Revised Related Work of the submission\n`, `# ${d(-3)}\n\n## 今日やったこと\n- ゼミ発表\n- 投稿論文の Related Work を修正\n`),
  ],
]);
// 1.5 plan tab: last week's report (key like "2026-W48", as weekKey in lib/dates.ts makes it), so the phone's week page has one to show
const weekly = new Map<string, string>([
  [
    format(addDays(today, -7), "RRRR-'W'II"),
    L(
      "# 周报\n\n## 本周进展\n- 跑完 3 组 baseline，成功率 71%\n- 稳定性奖励的第一版实验已经开始\n\n## 遇到的问题\n- 仿真环境 reward 曲线震荡，怀疑归一化有问题\n\n## 下周计划\n- [ ] 和导师确认实验设计\n- [ ] 写 Related Work\n",
      "# Weekly report\n\n## Progress\n- Finished 3 baseline runs, 71% success\n- Started the first stability-reward experiment\n\n## Problems\n- Reward curve oscillates in simulation; normalization suspected\n\n## Next week\n- [ ] Confirm the experiment design with my advisor\n- [ ] Write Related Work\n",
      "# 週報\n\n## 今週の進捗\n- baseline を 3 組完了、成功率 71%\n- 安定性報酬の最初の実験を開始\n\n## 課題\n- シミュレーションの報酬曲線が振動、正規化を疑う\n\n## 来週の予定\n- [ ] 指導教員と実験設計を確認\n- [ ] Related Work を書く\n",
    ),
  ],
]);
let info: AppInfo = {
  dataDir: "/Users/demo/Kero-Data",
  hasGoogleClient: true,
  googleBuiltin: true,
  googleOwnClient: false,
  googleClientId: "",
  accounts: [
    { email: "mingshan.demo@gmail.com", name: "Mingshan", color: "#4f7cff", scopes: [GMAIL_SCOPE] },
    { email: "mingshan@lab.example.ac.jp", name: "Lab", color: "#2fa36b", scopes: [GMAIL_SCOPE] },
  ],
  hiddenCalendars: [],
  ui: null,
  ai: { provider: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-5-mini", petModel: "", avatarModel: "", hasKey: true, allowGoogle: true, autoBrief: false },
  radar: { own: false, provider: "openai", baseUrl: "https://api.openai.com/v1", hasKey: false, scoreModel: "", reportModel: "", embedModel: "" },
  github: { clientId: "", connected: false, login: "", avatar: "", repo: "", branch: "", autoSync: true, intervalMin: 10, syncPdfs: true, deviceName: "MacBook-Pro" },
  cloud: { provider: "", connected: false, accountProvider: "", account: "", folder: "Kero Data", dropboxAppKey: "", onedriveClientId: "" },
  githubBuiltin: "web",
  cloudBuiltin: { dropbox: true, onedrive: true },
  widget: { enabled: false, level: "bottom", effect: "blur", opacity: 0.72, allSpaces: true, layout: null },
  pet: { enabled: false, top: true, size: 1, sticker: true, walk: false, reminders: true },
  platform: "macos",
  license: { state: "active", pro: true, trialDaysLeft: 0, email: "mingshan.demo@gmail.com", name: "Mingshan", product: "Kero Pro · 3 devices", keyHint: "38b1…4d51", activationLimit: 3, activationUsage: 2, deviceName: "Kero · MacBook-Pro", lastValidated: new Date().toISOString(), buyUrl: "https://mingshanhe.github.io/Kero-app/#pricing", beta: false, locked: false, notice: "", store: false, apple: false, appleExpires: null },
  update: { autoCheck: true, skipVersion: "" },
  mail: { notify: true, intervalMin: 3 },
  feedback: { direct: true, issuesUrl: "https://github.com/MingshanHe/kero-feedback/issues" },
  version: "1.1.0",
};

// Preview the beta lock screen: ?beta=1 (add &notice=revoked for a revoked key).
if (typeof location !== "undefined" && /[?&]beta=1/.test(location.search)) {
  const notice = (location.search.match(/notice=(\w+)/) || [])[1] || "";
  info = { ...info, license: { ...info.license, state: "beta", beta: true, locked: true, pro: false, notice, product: "", keyHint: "", email: "", name: "" } };
}

// Preview the App Store build without Pro: ?appstore=1.
if (typeof location !== "undefined" && /[?&]appstore=1/.test(location.search)) {
  info = { ...info, license: { ...info.license, state: "free", store: true, apple: false, pro: false, buyUrl: "", product: "", keyHint: "", email: "", name: "", deviceName: "", activationLimit: null, activationUsage: null, lastValidated: null } };
}

const projectNotes: Record<string, string> = {};
const dataFiles: Record<string, string> = {};
// 1.5 report: projects/<pid>/reports/<name>, keyed "<pid>/<name>" (names as in report.rs).
const reportFiles: Record<string, string> = {};
function checkReportFile(name: string): void {
  if (!/^report(\.json|\.html|-\d[\d-]{8,12}\d\.html)$/.test(name)) throw new Error(`不允许的文件：${name}`);
}
// The iPhone app's preview and its sample data come with a pet that hatched three weeks ago
// (the desktop preview starts without one, to show the egg).
if (typeof location !== "undefined" && /mobile\.html$/.test(location.pathname)) {
  const ago = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  dataFiles["pet/profile.json"] = JSON.stringify({ v: 1, name: "Kero", avatar: "pixel", personality: "", created: ago(24), sleepFrom: 0, sleepTo: 7 });
  dataFiles["pet/state.json"] = JSON.stringify({
    v: 1,
    born: ago(24),
    hatched: ago(21),
    pattern: "stars",
    seed: 7,
    species: "cat",
    boost: 0,
    at: now.toISOString(),
    stats: { hunger: 58, clean: 76, mood: 84, energy: 70, health: 96 },
    asleep: false,
    sick: 0,
    dead: null,
    exp: 640,
    coins: 320,
    attrs: { int: 14, str: 8, charm: 9 },
    affinity: 40,
    items: { cookie: 3, onigiri: 2, soap: 2 },
    outfit: {},
    away: null,
    awards: {},
    day: { date: today, coins: 0 },
    pats: 12,
    lastPat: "",
    updatedAt: now.toISOString(),
  });
}
// 1.5 today: the iPhone preview's dashboard needs something to count. Focus sessions of the last
// ten days (focus/YYYY/MM.jsonl, as lib/focus.ts logs them, kept off the calendar) and a paper
// radar with three days of papers (feeds/profile.json and feeds/days/<date>.json, as
// lib/radar/model.ts reads them). Only on the phone: the desktop preview stays as it was.
if (typeof location !== "undefined" && /mobile\.html$/.test(location.pathname)) {
  const two = (n: number) => String(n).padStart(2, "0");
  const dayAt = (daysAgo: number, hour: number, min = 0) => {
    const x = new Date();
    x.setDate(x.getDate() - daysAgo);
    x.setHours(hour, min, 0, 0);
    return x;
  };
  const dateOf = (x: Date) => `${x.getFullYear()}-${two(x.getMonth() + 1)}-${two(x.getDate())}`;
  const labels = [
    L("写 Related Work", "Write Related Work", "Related Work を書く", "Related Work 작성"),
    L("整理 baseline 实验数据", "Clean up baseline data", "baseline データの整理", "baseline 데이터 정리"),
    L("读论文", "Reading papers", "論文を読む", "논문 읽기"),
  ];
  // Minutes of each session of a day, today first; one day off.
  const focusDays: number[][] = [[50], [50, 50, 25], [90, 50], [50, 25], [100, 50, 50], [50], [], [75, 50], [50, 50, 25], [90], [50, 50]];
  focusDays.forEach((list, daysAgo) =>
    list.forEach((minutes, i) => {
      const start = dayAt(daysAgo, [9, 14, 16][i], 30);
      const end = new Date(start.getTime() + minutes * 60_000);
      if (end.getTime() > Date.now()) return;
      const rel = `focus/${start.getFullYear()}/${two(start.getMonth() + 1)}.jsonl`;
      const entry = { id: `f-sample-${daysAgo}-${i}`, start: start.toISOString(), end: end.toISOString(), minutes, label: labels[(daysAgo + i) % labels.length], projectId: "pr-grasp", kind: "", ref: "", cal: "off" };
      dataFiles[rel] = `${dataFiles[rel] ?? ""}${JSON.stringify(entry)}\n`;
    }),
  );

  const dirId = "dir-grasp";
  dataFiles["feeds/profile.json"] = JSON.stringify({
    v: 1,
    about: "",
    updated: dayAt(12, 9).toISOString(),
    directions: [
      { id: dirId, name: L("机器人抓取", "Robot grasping", "ロボット把持", "로봇 파지"), desc: "", weight: 1, cats: ["cs.RO"], must: [], plus: ["grasp", "tactile"], exclude: [], authors: [], seeds: { collections: [], tags: [], mine: false } },
    ],
  });
  // [days ago, the AI's score, title, one-line summary]
  const radarPapers: [number, number, string, string][] = [
    [0, 9, "Tactile-Guided Regrasping of Unknown Objects with Soft Fingers", L("用指尖触觉判断抓取是否稳定，不稳就重新抓。", "Fingertip touch decides whether a grasp holds, and regrasps when it does not.", "指先の触覚で把持の安定性を判断し、不安定なら持ち直す。")],
    [0, 7, "A Benchmark for Sim-to-Real Transfer in Dexterous Grasping", L("一套比较灵巧手抓取从仿真到真机效果的基准。", "A benchmark that compares dexterous grasping in simulation and on real hands.", "器用な把持のシミュレーションと実機の差を比べるベンチマーク。")],
    [0, 5, "Vision-Language Priors for Grasp Affordance Prediction", L("用图文模型的先验预测物体哪里好抓。", "Uses vision-language priors to predict where an object can be grasped.", "視覚言語モデルの事前知識で把持しやすい場所を予測する。")],
    [1, 8, "Learning Grasp Stability from Force-Torque Histories", L("从力和力矩的历史学习抓取稳定性。", "Learns grasp stability from the history of forces and torques.", "力とトルクの履歴から把持の安定性を学習する。")],
    [1, 6, "Diffusion Policies for Cluttered Bin Picking", L("用扩散策略在杂乱的料箱里抓取。", "Diffusion policies for picking from cluttered bins.", "拡散方策で乱雑な箱からピッキングする。")],
    [2, 8, "Slip Detection with Event-Based Tactile Sensors", L("用事件型触觉传感器检测打滑。", "Detects slip with event-based tactile sensors.", "イベント型触覚センサーで滑りを検出する。")],
    [2, 4, "Compliant Gripper Design via Differentiable Simulation", L("用可微仿真设计柔性夹爪。", "Designs compliant grippers with differentiable simulation.", "微分可能シミュレーションで柔軟グリッパーを設計する。")],
  ];
  [0, 1, 2].forEach((daysAgo) => {
    const found = dayAt(daysAgo, 7);
    const date = dateOf(found);
    const papers = radarPapers
      .filter((p) => p[0] === daysAgo)
      .map(([, score, title, sum], i) => ({
        key: `sample:radar-${daysAgo}-${i}`, title, authors: ["A. Sample", "B. Example"], year: found.getFullYear(), abstract: "", url: "", arxiv: "", doi: "", venue: "arXiv", date,
        src: ["arxiv:cs.RO"], d: { [dirId]: { l: score / 10, ai: score, f: score } }, sum, sl: MOCK_LANG, found: found.toISOString(),
      }));
    dataFiles[`feeds/days/${date}.json`] = JSON.stringify({ v: 1, date, runs: [], fetched: 42 - daysAgo * 6, papers, reports: {} });
  });
}
const mockTrash: TrashedModule[] = [];

// Preview: a sample code plugin and a theme pack, to try the plugin pages.
const mockPluginFiles: Record<string, string> = {
  "research-stats/main.js": `kero.commands.register("count", async () => {
  const tasks = await kero.tasks.list();
  const doing = tasks.filter((t) => t.state === "doing").length;
  await kero.ui.toast(doing + " tasks in progress, " + tasks.length + " in all");
});
kero.on("task.done", (t) => kero.pet.say("Done: " + t.title + "!"));
console.log("research-stats ready");`,
  "research-stats/views/stats.js": `(async () => {
  const app = document.getElementById("app");
  app.innerHTML = "<h1>Research stats</h1><p class='muted'>Tasks per project, from kero.tasks.list().</p><div class='card'><table id='t'><tr><th>Project</th><th>Planned</th><th>In progress</th><th>Done</th></tr></table></div><button class='primary' id='b'>Count again</button>";
  const draw = async () => {
    const [projects, tasks] = await Promise.all([kero.projects.list(), kero.tasks.list()]);
    const t = document.getElementById("t");
    t.querySelectorAll("tr.r").forEach((r) => r.remove());
    for (const p of projects) {
      const n = (s) => tasks.filter((x) => x.projectId === p.id && x.state === s).length;
      const tr = document.createElement("tr");
      tr.className = "r";
      tr.innerHTML = "<td>" + p.name + "</td><td>" + n("plan") + "</td><td>" + n("doing") + "</td><td>" + n("done") + "</td>";
      t.appendChild(tr);
    }
  };
  document.getElementById("b").onclick = () => draw().then(() => kero.ui.toast("Updated"));
  await draw();
})();`,
  "research-stats/views/card.js": `(async () => {
  const tasks = await kero.tasks.list();
  const doing = tasks.filter((t) => t.state === "doing");
  document.getElementById("app").innerHTML = "<b style='font-size:22px'>" + doing.length + "</b> <span class='muted'>tasks in progress</span><div class='small muted'>" + doing.slice(0, 2).map((t) => t.title).join(" · ") + "</div>";
})();`,
  "forest-theme/theme.json": JSON.stringify({
    light: { "--bg": "#f3f6f1", "--panel": "#ffffff", "--side": "#e8eee4", "--border": "#d9e2d3", "--text": "#1e2a1f", "--muted": "#5d6b5e", "--accent": "#3f7d4f" },
    dark: { "--bg": "#151b16", "--panel": "#1c241d", "--side": "#121813", "--border": "#2c382d", "--text": "#e3ece2", "--muted": "#9aab99", "--accent": "#6fb57f" },
  }),
};
let mockPlugins: PluginInfo[] = [
  {
    id: "research-stats",
    source: "dev",
    path: "~/code/kero-research-stats",
    manifest: {
      id: "research-stats",
      name: { zh: "研究统计", en: "Research stats" },
      version: "0.1.0",
      minKero: "1.1.0",
      kind: "code",
      author: "kero-agent",
      description: { zh: "每个项目的任务统计，今天页卡片和一个命令。", en: "Task counts per project, a Today card and a command." },
      main: "main.js",
      permissions: ["read:projects", "pet"],
      contributes: {
        commands: [{ id: "count", title: { zh: "数一数进行中的任务", en: "Count tasks in progress" } }],
        views: [{ id: "stats", title: { zh: "研究统计", en: "Research stats" }, entry: "views/stats.js" }],
        todayCards: [{ id: "doing", title: { zh: "进行中", en: "In progress" }, entry: "views/card.js", height: 86 }],
      },
    },
    enabled: false,
    granted: [],
    sha256: "",
    repo: "",
    installedAt: "",
  },
  {
    id: "forest-theme",
    source: "installed",
    path: "plugins/forest-theme",
    manifest: { id: "forest-theme", name: { zh: "森林", en: "Forest" }, version: "1.0.0", kind: "theme", author: "kero-agent", description: { zh: "低饱和的绿色，适合长时间读论文。", en: "Soft greens for long reading sessions." } },
    enabled: true,
    granted: ["storage"],
    sha256: "",
    repo: "Kero-Agent/kero-theme-pack",
    installedAt: new Date().toISOString(),
  },
];
const mockPluginStore: Record<string, string> = {};

const mockLatest = {
  version: "0.7.1",
  date: "2026-10-20",
  notes: "### New in 0.7.1\n- Send feature requests and bug reports from Kero (Help → Feedback)\n- Free in-app updates with notifications\n- Faster library search",
  mac: { url: "Kero-mac-universal.dmg", sha256: "", size: 14_800_000 },
  windows: { url: "Kero-windows-x64-setup.exe", sha256: "", size: 9_600_000 },
};
let mockUpdate: import("./types").UpdateStatus = { current: "0.7.0", available: false, latest: null, checkedAt: null, error: null, skipped: false };
const progressListeners = new Set<(p: import("./types").UpdateProgress) => void>();

const calendars: CalendarInfo[] = [
  { account: info.accounts[0].email, id: "primary-a", summary: L("个人", "Personal", "個人"), color: "#4f7cff", primary: true, accessRole: "owner", hidden: false, defaultReminders: [10] },
  { account: info.accounts[0].email, id: "ja.japanese#holiday@group.v.calendar.google.com", summary: "日本の祝日", color: "#9aa0a6", primary: false, accessRole: "reader", hidden: false },
  { account: info.accounts[1].email, id: "primary-b", summary: L("实验室", "Lab", "研究室"), color: "#2fa36b", primary: true, accessRole: "owner", hidden: false },
  { account: info.accounts[1].email, id: "seminar", summary: L("研讨会", "Seminars", "セミナー"), color: "#f2a33a", primary: false, accessRole: "writer", hidden: false },
];

function at(offset: number, h: number, m = 0) {
  const t = addDays(today, offset);
  t.setHours(h, m, 0, 0);
  return t.toISOString();
}

// Preview-only stand-ins for OpenAlex sources (sample numbers, not real metrics).
const oaSrc = (id: string, name: string, type: string, citedness: number, h: number, alt: string[] = []) => ({
  id: `https://openalex.org/${id}`,
  display_name: name,
  abbreviated_title: alt[0] ?? null,
  alternate_titles: alt,
  issn_l: null,
  type,
  homepage_url: null,
  host_organization_name: type === "journal" ? "Sample Publisher" : null,
  works_count: 1000,
  summary_stats: { "2yr_mean_citedness": citedness, h_index: h },
});
/** Made-up OpenAlex answers for the academic homepage in the preview. */
function mockOpenAlex(url: string): unknown {
  const me = {
    id: "https://openalex.org/A5000000001",
    display_name: "Mingshan He",
    orcid: "https://orcid.org/0000-0002-0000-0001",
    works_count: 14,
    cited_by_count: 1238,
    summary_stats: { h_index: 15, i10_index: 20 },
    last_known_institutions: [{ display_name: "The University of Tokyo" }],
    counts_by_year: [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026].map((year, i) => ({ year, cited_by_count: [12, 30, 64, 120, 190, 300, 410, 112][i] })),
  };
  const w = (n: number, title: string, venue: string, year: number, cites: number, authors = ["Mingshan He", "Aiko Tanaka"]) => ({
    id: `https://openalex.org/W90000000${n}`,
    display_name: title,
    publication_year: year,
    publication_date: `${year}-0${(n % 9) + 1}-15`,
    doi: `https://doi.org/10.1109/mock.${year}.${n}`,
    cited_by_count: cites,
    primary_location: { source: { display_name: venue } },
    authorships: authors.map((a) => ({ author: { id: a === "Mingshan He" ? me.id : `https://openalex.org/A5${n}`, display_name: a } })),
  });
  const mine = [
    w(1, "Learning Diverse and Stable Grasps", "IEEE Robotics and Automation Letters", 2023, 87),
    w(2, "Tactile Pretraining for Dexterous Hands", "Conference on Robot Learning", 2024, 41),
    w(3, "Sim-to-Real Transfer of In-Hand Rotation", "ICRA", 2022, 230),
    w(4, "A Survey of Robotic Grasp Synthesis", "IJRR", 2021, 512),
  ];
  const others = [
    w(5, "Diffusion Policies for Contact-Rich Assembly", "RSS", 2026, 3, ["Cheng Chi", "Shuran Song"]),
    w(6, "Foundation Models for Dexterous Manipulation", "arXiv", 2026, 12, ["Yuke Zhu", "Linxi Fan"]),
    w(7, "Visuo-Tactile Grasp Refinement", "IROS", 2025, 9, ["Wenzhen Yuan"]),
  ];
  if (url.includes("/authors?search=")) return { results: [me, { ...me, id: "https://openalex.org/A5000000002", display_name: "M. He", works_count: 3, cited_by_count: 20, last_known_institutions: [{ display_name: "Another University" }] }] };
  if (url.includes("/authors/")) return me;
  if (url.includes("filter=author.id:A5000000001")) return { results: mine };
  if (url.includes("filter=author.id:")) return { results: others.slice(0, 2) };
  if (url.includes("filter=cites:")) {
    // Citing papers of the last months, newest first, each citing one or two of "mine".
    const titles = ["Tactile Foundation Models for In-Hand Manipulation", "Grasp Anything with Diffusion", "Sim-to-Real Dexterity at Scale", "A Benchmark for Visuo-Tactile Grasping", "Learning Stable Grasps from Human Video", "Self-Supervised Tactile Representations", "Contact-Rich Rotation with Soft Fingers", "Dexterous Hands: A Review"];
    const day = (k: number) => new Date(Date.now() - k * 86400e3).toISOString().slice(0, 10);
    const citing = titles.map((title, i) => ({
      ...w(10 + i, title, ["RA-L", "CoRL", "ICRA", "arXiv", "T-RO", "RSS", "IROS", "IJRR"][i], 2026, i, i === 2 ? ["Mingshan He", "Kenji Sato"] : ["Lin Wu", "Sara Kim"]),
      publication_date: day(3 + i * 11),
      referenced_works: [mine[i % mine.length].id, ...(i % 3 === 0 ? [mine[(i + 1) % mine.length].id] : []), "https://openalex.org/W1"],
    }));
    return { results: citing };
  }
  if (url.includes("?select=id,related_works")) return { id: mine[0].id, related_works: others.map((o) => o.id) };
  if (url.includes("filter=openalex:")) return { results: others };
  return { results: [] };
}

const MOCK_SOURCES: { keys: string[]; src: ReturnType<typeof oaSrc> }[] = [
  { keys: ["ijrr", "international journal of robotics research"], src: oaSrc("S1", "The International Journal of Robotics Research", "journal", 7.1, 190) },
  { keys: ["ra-l", "ra l", "robotics and automation letters"], src: oaSrc("S2", "IEEE Robotics and Automation Letters", "journal", 4.6, 120, ["IEEE RA-L", "RA-L"]) },
  { keys: ["jmlr", "journal of machine learning research"], src: oaSrc("S3", "Journal of Machine Learning Research", "journal", 5.2, 240, ["JMLR"]) },
  { keys: ["nature"], src: oaSrc("S4", "Nature", "journal", 38.5, 1300) },
  { keys: ["neurips", "neural information processing"], src: oaSrc("S5", "Neural Information Processing Systems", "conference", 9.8, 400, ["NeurIPS", "NIPS"]) },
  { keys: ["icml", "international conference on machine learning"], src: oaSrc("S6", "International Conference on Machine Learning", "conference", 8.3, 380, ["ICML"]) },
  { keys: ["corl", "conference on robot learning"], src: oaSrc("S7", "Conference on Robot Learning", "conference", 6.4, 90, ["CoRL"]) },
  { keys: ["t-ro", "transactions on robotics"], src: oaSrc("S8", "IEEE Transactions on Robotics", "journal", 8.9, 210) },
  { keys: ["science robotics"], src: oaSrc("S9", "Science Robotics", "journal", 24.1, 120) },
];

/** Sample events; a repeating one keeps its rule and is expanded when listed, as Google does. */
type MockEvent = CalEvent & { recurrence?: string[]; timeZone?: string; exdates?: string[] };
function expandSeries(e: MockEvent, until: Date): CalEvent[] {
  const local = (v: string) => new Date(v.length === 10 ? `${v}T00:00` : v);
  const start = local(e.start);
  const r = parseRRule(e.recurrence?.[0] ?? "", start);
  if (!r) return [e];
  const dur = local(e.end).getTime() - start.getTime();
  const out: CalEvent[] = [];
  for (const d of occurrences(r, start, 400, until)) {
    const key = format(d, "yyyyMMdd");
    if (e.exdates?.includes(key)) continue;
    const s = new Date(d);
    if (!e.allDay) s.setHours(start.getHours(), start.getMinutes(), 0, 0);
    const en = new Date(s.getTime() + dur);
    const f = (x: Date) => (e.allDay ? format(x, "yyyy-MM-dd") : format(x, "yyyy-MM-dd'T'HH:mm:ssxxx"));
    const { recurrence: _r, exdates: _x, timeZone: _z, ...rest } = e;
    out.push({ ...rest, id: `${e.id}_${key}`, recurringEventId: e.id, start: f(s), end: f(en) });
  }
  return out;
}

let events: MockEvent[] = [
  { id: "1", account: calendars[2].account, calendarId: "primary-b", title: L("组会", "Lab meeting", "ゼミ"), start: at(0, 10), end: at(0, 11, 30), allDay: false, color: "#2fa36b", location: "S2-301", reminders: [10],
    attendees: [L("田中 先生", "Prof. Tanaka", "田中 先生"), "Mingshan He", L("佐藤", "Sato", "佐藤")], meetLink: "https://meet.google.com/abc-defg-hij" },
  { id: "2", account: calendars[0].account, calendarId: "primary-a", title: L("和导师 1on1", "1:1 with advisor", "指導教員と面談"), start: at(0, 14), end: at(0, 14, 45), allDay: false, color: "#4f7cff", reminders: [10, 60] },
  { id: "3", account: calendars[3].account, calendarId: "seminar", title: "RL Reading Group", start: at(1, 16), end: at(1, 17, 30), allDay: false, color: "#f2a33a" },
  { id: "4", account: calendars[0].account, calendarId: "primary-a", title: L("IROS 截稿", "IROS deadline", "IROS 締切"), start: d(4), end: d(5), allDay: true, color: "#4f7cff" },
  { id: "5", account: calendars[2].account, calendarId: "primary-b", title: L("实验平台维护", "Robot platform maintenance", "実験装置メンテナンス"), start: at(2, 9), end: at(2, 12), allDay: false, color: "#2fa36b" },
  { id: "6", account: calendars[1].account, calendarId: "ja.japanese#holiday@group.v.calendar.google.com", title: "体育の日", start: d(-6), end: d(-5), allDay: true, color: "#9aa0a6" },
  { id: "7", account: calendars[0].account, calendarId: "primary-a", title: L("论文修改", "Paper revision", "論文修正"), start: at(0, 10, 30), end: at(0, 12), allDay: false, color: "#4f7cff" },
  // Over several days: a conference (all day) and a trip with times.
  { id: "8", account: calendars[0].account, calendarId: "primary-a", title: L("学会 · ICRA 2027", "Conference · ICRA 2027", "学会 · ICRA 2027", "학회 · ICRA 2027"), start: d(9), end: d(12), allDay: true, color: "#8b5cf6" },
  { id: "9", account: calendars[2].account, calendarId: "primary-b", title: L("合作实验出差", "Trip: joint experiment", "共同実験の出張", "공동 실험 출장"), start: at(-1, 13), end: at(1, 17), allDay: false, color: "#2fa36b", location: "Kyoto" },
  // Earlier this week, for the time statistics.
  ...[-1, -2, -3, -4, -5, -6, -7, -8].flatMap((o): CalEvent[] => [
    { id: `w${o}`, account: calendars[2].account, calendarId: "primary-b", title: L("实验：抓取数据采集", "Experiment: grasp data", "実験：把持データ収集", "실험: 파지 데이터 수집"), start: at(o, 9, 30), end: at(o, 12 - (o % 2)), allDay: false, color: "#2fa36b" },
    { id: `p${o}`, account: calendars[0].account, calendarId: "primary-a", title: L("写论文", "Paper writing", "論文執筆", "논문 작성"), start: at(o, 14), end: at(o, o % 3 === 0 ? 17 : 16), allDay: false, color: "#4f7cff" },
    ...(o % 2 === 0
      ? [{ id: `g${o}`, account: calendars[0].account, calendarId: "primary-a", title: L("健身房", "Gym", "ジム", "헬스장"), start: at(o, 19), end: at(o, 20), allDay: false, color: "#4f7cff", recurringEventId: "gym" }]
      : [{ id: `r${o}`, account: calendars[0].account, calendarId: "primary-a", title: L("读论文", "Reading papers", "論文を読む", "논문 읽기"), start: at(o, 20), end: at(o, 21, 30), allDay: false, color: "#4f7cff" }]),
  ]),
];

const TEMPLATES: Record<string, string> = {
  daily: L(
    "# {{date}} {{weekday}}\n\n## 今日完成\n- \n\n## 遇到的问题\n- \n\n## 明日计划\n- [ ] \n",
    "# {{date}} {{weekday}}\n\n## Done today\n- \n\n## Problems\n- \n\n## Plan for tomorrow\n- [ ] \n\n## Notes\n",
    "# {{date}} {{weekday}}\n\n## 今日やったこと\n- \n\n## 課題\n- \n\n## 明日の予定\n- [ ] \n\n## メモ\n",
  ),
  weekly: L(
    "# {{week}} 周报（{{start}} ~ {{end}}）\n\n## 本周进展\n- \n\n## 问题与思考\n- \n\n## 下周计划\n- [ ] \n",
    "# Weekly report {{week}} ({{start}} – {{end}})\n\n## Progress\n- \n\n## Problems & thoughts\n- \n\n## Plan for next week\n- [ ] \n",
    "# {{week}} 週報（{{start}} 〜 {{end}}）\n\n## 今週の進捗\n- \n\n## 課題・考察\n- \n\n## 来週の予定\n- [ ] \n",
  ),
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
    tags: [L("强化学习", "reinforcement learning", "強化学習"), "policy gradient"], collections: ["c-rl"], status: "reading", favorite: true, pdf: "paper.pdf",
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
    entryType: "inproceedings", tags: [L("强化学习", "reinforcement learning", "強化学習")], collections: ["c-rl"], pdf: null, addedAt: at(-6, 9),
  }),
  blankPaper({
    id: "p-20261003-a0b1c2d3", title: "Attention Is All You Need", authors: ["Ashish Vaswani", "Noam Shazeer", "Niki Parmar", "Jakob Uszkoreit", "Llion Jones"],
    year: 2017, venue: "NeurIPS", entryType: "inproceedings", tags: ["transformer"], status: "read", pdf: "paper.pdf", addedAt: at(-8, 9),
  }),
  blankPaper({
    id: "p-20260928-b4c5d6e7", title: "Learning Dexterous In-Hand Manipulation", authors: ["OpenAI", "Marcin Andrychowicz", "Bowen Baker"],
    year: 2020, venue: "IJRR", tags: [L("抓取", "grasping", "把持"), L("强化学习", "reinforcement learning", "強化学習")], collections: ["c-grasp", "c-rl"], pdf: "paper.pdf", addedAt: at(-13, 9),
  }),
  blankPaper({
    id: "p-20260920-f8a9b0c1", title: "Dex-Net 2.0: Deep Learning to Plan Robust Grasps with Synthetic Point Clouds", authors: ["Jeffrey Mahler", "Jacky Liang", "Sherdil Niyaz", "Ken Goldberg"],
    year: 2017, venue: "RSS", entryType: "inproceedings", tags: [L("抓取", "grasping", "把持")], collections: ["c-tactile", "c-thesis"], pdf: "paper.pdf", addedAt: at(-21, 9),
  }),
  blankPaper({
    id: "p-20260915-trpo", title: "Trust Region Policy Optimization", authors: ["John Schulman", "Sergey Levine", "Philipp Moritz", "Michael Jordan", "Pieter Abbeel"],
    year: 2015, venue: "ICML", entryType: "inproceedings", collections: ["c-rl"], status: "read", addedAt: at(-26, 9),
  }),
  blankPaper({
    id: "p-20260912-visuo", title: "End-to-End Training of Deep Visuomotor Policies", authors: ["Sergey Levine", "Chelsea Finn", "Trevor Darrell", "Pieter Abbeel"],
    year: 2016, venue: "JMLR", collections: ["c-rl", "c-thesis"], addedAt: at(-29, 9),
  }),
  blankPaper({
    id: "p-20260910-handeye", title: "Learning Hand-Eye Coordination for Robotic Grasping with Deep Learning and Large-Scale Data Collection", authors: ["Sergey Levine", "Peter Pastor", "Alex Krizhevsky", "Deirdre Quillen"],
    year: 2018, venue: "IJRR", collections: ["c-grasp", "c-thesis"], status: "reading", addedAt: at(-31, 9),
  }),
  blankPaper({
    id: "p-20260908-qtopt", title: "QT-Opt: Scalable Deep Reinforcement Learning for Vision-Based Robotic Manipulation", authors: ["Dmitry Kalashnikov", "Alex Irpan", "Peter Pastor", "Deirdre Quillen", "Sergey Levine"],
    year: 2018, venue: "CoRL", entryType: "inproceedings", collections: ["c-grasp", "c-rl"], addedAt: at(-33, 9),
  }),
];
// Reference lists for the paper graph (as fetched from Semantic Scholar).
{
  const ref = (title: string) => ({ key: "", title, year: null, authors: [], arxiv: "", doi: "", url: "", venue: "" });
  const refs: Record<string, string[]> = {
    "p-20261011-a1b2c3d4": ["Trust Region Policy Optimization"],
    "p-20261005-c9d0e1f2": ["Proximal Policy Optimization Algorithms", "Trust Region Policy Optimization", "End-to-End Training of Deep Visuomotor Policies"],
    "p-20260928-b4c5d6e7": ["Proximal Policy Optimization Algorithms", "Learning Hand-Eye Coordination for Robotic Grasping with Deep Learning and Large-Scale Data Collection"],
    "p-20260920-f8a9b0c1": ["Learning Hand-Eye Coordination for Robotic Grasping with Deep Learning and Large-Scale Data Collection"],
    "p-20260912-visuo": ["Trust Region Policy Optimization"],
    "p-20260910-handeye": ["End-to-End Training of Deep Visuomotor Policies"],
    "p-20260908-qtopt": ["Learning Hand-Eye Coordination for Robotic Grasping with Deep Learning and Large-Scale Data Collection", "Dex-Net 2.0: Deep Learning to Plan Robust Grasps with Synthetic Point Clouds", "Soft Actor-Critic: Off-Policy Maximum Entropy Deep Reinforcement Learning with a Stochastic Actor"],
  };
  // Time categories for the calendar statistics.
  const acctA = calendars[0].account;
  const acctB = calendars[2].account;
  dataFiles["calendar/categories.json"] = JSON.stringify({
    categories: [
      { id: "work", name: L("工作", "Work", "仕事", "업무"), color: "#2a78d6", emoji: "💼" },
      { id: "study", name: L("学习", "Study", "勉強", "공부"), color: "#eb6834", emoji: "📚" },
      { id: "research", name: L("研究", "Research", "研究", "연구"), color: "#1baf7a", emoji: "🔬" },
      { id: "meeting", name: L("会议", "Meetings", "会議", "회의"), color: "#eda100", emoji: "👥" },
      { id: "sport", name: L("运动", "Exercise", "運動", "운동"), color: "#e87ba4", emoji: "🏃" },
      { id: "life", name: L("生活", "Life", "生活", "생활"), color: "#008300", emoji: "🏠" },
      { id: "rest", name: L("休息", "Rest", "休憩", "휴식"), color: "#6250d6", emoji: "☕" },
    ],
    calendarDefaults: { [`${acctA}|primary-a`]: "work", [`${acctB}|primary-b`]: "research", [`${acctB}|seminar`]: "study" },
    rules: [
      { match: L("读论文", "Reading", "読む", "읽기"), category: "study" },
      { match: L("组会", "meeting", "ゼミ", "미팅"), category: "meeting" },
    ],
    series: { [`${acctA}|primary-a|gym`]: "sport" },
    autoDone: true,
  });
  const month = new Date().toISOString().slice(0, 7);
  dataFiles[`calendar/marks/${month}.json`] = JSON.stringify({ [`${acctA}|primary-a|r-3`]: { done: false } });
  dataFiles["cache:graph.json"] = JSON.stringify({ v: 1, refs: Object.fromEntries(Object.entries(refs).map(([id, list]) => [id, { at: new Date().toISOString(), refs: list.map(ref) }])) });
}
let collections = JSON.stringify([
  { id: "c-robot", name: L("机器人学习", "Robot learning", "ロボット学習", "로봇 학습"), order: 0 },
  { id: "c-rl", name: L("强化学习", "Reinforcement learning", "強化学習", "강화학습"), parent: "c-robot", order: 0 },
  { id: "c-grasp", name: L("抓取", "Grasping", "把持", "파지"), parent: "c-robot", order: 10 },
  { id: "c-tactile", name: L("触觉抓取", "Tactile grasping", "触覚把持", "촉각 파지"), parent: "c-grasp", order: 0 },
  { id: "c-thesis", name: L("毕业论文", "Thesis", "博士論文", "학위논문"), order: 10 },
]);
const annotations = new Map<string, string>([
  [
    "p-20261011-a1b2c3d4",
    JSON.stringify({
      highlights: [
        { id: "h1", page: 1, rects: [{ x: 0.117, y: 0.24, w: 0.652, h: 0.018 }], text: "We propose a new family of policy gradient methods for reinforcement learning",
          color: "#ffd84d", note: L("核心贡献", "Key contribution", "主な貢献"), createdAt: new Date().toISOString() },
      ],
    }),
  ],
]);
const notes = new Map<string, string>([["p-20261011-a1b2c3d4", L("# 阅读笔记\n\n- clipped surrogate objective\n", "# Reading notes\n\n- clipped surrogate objective\n", "# 読書ノート\n\n- clipped surrogate objective\n")]]);

const now = Date.now();
let threads: ThreadSummary[] = [
  { account: "mingshan@lab.example.ac.jp", id: "t1", subject: L("Re: 下周组会安排", "Re: Next week's lab meeting", "Re: 来週のゼミについて"), from: "田中 先生", fromEmail: "tanaka@lab.example.ac.jp",
    snippet: "何さん、来週のゼミは水曜日 10:00 からに変更します。発表資料を前日までに共有してください。", date: now - 35 * 60e3,
    unread: true, starred: false, count: 3, labels: ["INBOX", "UNREAD"], hasAttachment: false },
  { account: "mingshan.demo@gmail.com", id: "t2", subject: "[IROS 2027] Submission #1432 received", from: "IROS 2027 PaperCept",
    fromEmail: "noreply@papercept.net", snippet: "Thank you for submitting your paper 'Learning Diverse and Stable Grasps' to IROS 2027.",
    date: now - 3 * 3600e3, unread: false, starred: true, count: 1, labels: ["INBOX", "STARRED"], hasAttachment: true },
  { account: "mingshan.demo@gmail.com", id: "t3", subject: "arXiv daily: cs.RO new submissions", from: "arXiv",
    fromEmail: "no-reply@arxiv.org", snippet: "New submissions for Mon, 12 Oct 26 — 48 papers in Robotics", date: now - 26 * 3600e3,
    unread: true, starred: false, count: 1, labels: ["INBOX", "UNREAD"], hasAttachment: false },
  { account: "mingshan@lab.example.ac.jp", id: "t4", subject: L("实验平台使用申请", "Robot platform booking request", "実験装置の利用申請"), from: "Lab Admin", fromEmail: "admin@lab.example.ac.jp",
    snippet: "Your reservation for the motion-capture room on Oct 14 is confirmed.", date: now - 50 * 3600e3,
    unread: false, starred: false, count: 2, labels: ["INBOX"], hasAttachment: false },
  { account: "mingshan.demo@gmail.com", id: "t5", subject: L("周末想一起去爬山吗？", "Hiking this weekend?", "週末ハイキング行かない？"), from: "Lin Wei",
    fromEmail: "linwei.home@gmail.com", snippet: L("天气预报说周六晴天，高尾山怎么样？", "Saturday looks sunny — how about Mt. Takao?", "土曜は晴れらしいよ。高尾山はどう？"), date: now - 80 * 60e3,
    unread: true, starred: false, count: 1, labels: ["INBOX", "UNREAD", "CATEGORY_PERSONAL"], hasAttachment: false },
  { account: "mingshan.demo@gmail.com", id: "t6", subject: "New citations to my articles", from: "Google Scholar Alerts",
    fromEmail: "scholaralerts-noreply@google.com", snippet: "Learning Diverse and Stable Grasps — cited by 3 new articles", date: now - 5 * 3600e3,
    unread: true, starred: false, count: 1, labels: ["INBOX", "UNREAD", "CATEGORY_UPDATES"], hasAttachment: false, bulk: true },
  { account: "mingshan.demo@gmail.com", id: "t7", subject: "[MingshanHe/Kero-app] Run failed: Build - main", from: "GitHub",
    fromEmail: "notifications@github.com", snippet: "Build: All jobs have failed. View workflow run", date: now - 7 * 3600e3,
    unread: true, starred: false, count: 1, labels: ["INBOX", "UNREAD", "CATEGORY_UPDATES"], hasAttachment: false, bulk: true },
  { account: "mingshan.demo@gmail.com", id: "t8", subject: L("您的云录制已可查看", "Cloud recording is now available", "クラウドレコーディングが利用可能です"), from: "Zoom",
    fromEmail: "no-reply@zoom.us", snippet: "Lab meeting — recording is now available", date: now - 20 * 3600e3,
    unread: false, starred: false, count: 1, labels: ["INBOX", "CATEGORY_UPDATES"], hasAttachment: false },
  { account: "mingshan.demo@gmail.com", id: "t9", subject: L("限时特惠：全场 7 折", "Flash sale: 30% off everything", "タイムセール：全品30%オフ"), from: "Amazon",
    fromEmail: "store-news@amazon.co.jp", snippet: "Deals picked for you", date: now - 9 * 3600e3,
    unread: true, starred: false, count: 1, labels: ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"], hasAttachment: false, bulk: true },
  { account: "mingshan@lab.example.ac.jp", id: "t10", subject: L("新品上市", "New arrivals for autumn", "秋の新作入荷"), from: "UNIQLO",
    fromEmail: "news@mail.uniqlo.com", snippet: "Heattech is back", date: now - 30 * 3600e3,
    unread: true, starred: false, count: 1, labels: ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"], hasAttachment: false, bulk: true },
  { account: "mingshan.demo@gmail.com", id: "t11", subject: "You appeared in 12 searches this week", from: "LinkedIn",
    fromEmail: "notifications-noreply@linkedin.com", snippet: "See who's looking at your profile", date: now - 28 * 3600e3,
    unread: true, starred: false, count: 1, labels: ["INBOX", "UNREAD", "CATEGORY_SOCIAL"], hasAttachment: false, bulk: true },
];
const mailMessages: Record<string, MailMessage[]> = {
  t1: [
    { id: "m1", threadId: "t1", from: "田中 先生", fromEmail: "tanaka@lab.example.ac.jp", to: "mingshan@lab.example.ac.jp", cc: "",
      date: now - 2 * 86400e3, subject: L("下周组会安排", "Next week's lab meeting", "来週のゼミについて"), messageId: "<m1@lab>", references: "", html: null,
      text: "何さん\n\n来週のゼミについて相談させてください。\n\n田中", attachments: [], unread: false, labels: ["INBOX"] },
    { id: "m2", threadId: "t1", from: "Mingshan", fromEmail: "mingshan@lab.example.ac.jp", to: "tanaka@lab.example.ac.jp", cc: "",
      date: now - 86400e3, subject: L("Re: 下周组会安排", "Re: Next week's lab meeting", "Re: 来週のゼミについて"), messageId: "<m2@lab>", references: "<m1@lab>", html: null,
      text: "田中先生\n\n承知しました。水曜日でも大丈夫です。\n\n何", attachments: [], unread: false, labels: ["SENT"] },
    { id: "m3", threadId: "t1", from: "田中 先生", fromEmail: "tanaka@lab.example.ac.jp", to: "mingshan@lab.example.ac.jp", cc: "",
      date: now - 35 * 60e3, subject: L("Re: 下周组会安排", "Re: Next week's lab meeting", "Re: 来週のゼミについて"), messageId: "<m3@lab>", references: "<m1@lab> <m2@lab>",
      html: "<div style='font-family:sans-serif'><p>何さん、</p><p>来週のゼミは<b>水曜日 10:00</b> からに変更します。発表資料を前日までに共有してください。</p><p>よろしくお願いします。<br>田中</p><img src='https://example.com/track.png' width=1 height=1></div>",
      text: null, attachments: [], unread: true, labels: ["INBOX", "UNREAD"] },
  ],
  t2: [
    { id: "m4", threadId: "t2", from: "IROS 2027 PaperCept", fromEmail: "noreply@papercept.net", to: "mingshan.demo@gmail.com", cc: "",
      date: now - 3 * 3600e3, subject: "[IROS 2027] Submission #1432 received", messageId: "<m4@pc>", references: "",
      html: "<p>Dear Mingshan He,</p><p>Thank you for submitting your paper <i>Learning Diverse and Stable Grasps</i> to IROS 2027. Your submission number is <b>1432</b>.</p><p><a href='https://ras.papercept.net'>PaperCept</a></p>",
      text: null, attachments: [{ id: "a1", filename: "receipt.pdf", mimeType: "application/pdf", size: 48213 }], unread: false, labels: ["INBOX", "STARRED"] },
  ],
};

const records = new Map<string, RecordFile[]>([
  ["projects/pr-grasp/cards", [
    { id: "c-1", meta: { title: L("整理 baseline 实验数据", "Clean up baseline experiment data", "baseline 実験データの整理"), column: "doing", order: 1000, start: new Date(now - 3 * 86400e3).toISOString().slice(0, 10), due: new Date(now + 2 * 86400e3).toISOString().slice(0, 10), labels: [L("实验", "experiment", "実験")], papers: [], createdAt: new Date().toISOString() }, body: L("- 第 3 组数据\n- 画 reward 曲线", "- run #3 data\n- plot reward curves", "- 第 3 組のデータ\n- 報酬曲線を描く") },
    { id: "c-2", meta: { title: L("写 Related Work", "Write Related Work", "Related Work を書く"), column: "todo", order: 1000, start: new Date(now + 1 * 86400e3).toISOString().slice(0, 10), due: new Date(now + 4 * 86400e3).toISOString().slice(0, 10), labels: [L("论文", "paper", "論文")], papers: ["p-20261011-a1b2c3d4"], createdAt: new Date().toISOString() }, body: "" },
    { id: "c-3", meta: { title: L("和导师确认实验设计", "Confirm experiment design with advisor", "指導教員と実験設計を確認"), column: "todo", order: 2000, due: "", labels: [], papers: [], createdAt: new Date().toISOString() }, body: "" },
    { id: "c-4", meta: { title: L("搭建仿真环境", "Set up the simulator", "シミュレータの構築"), column: "done", order: 1000, start: new Date(now - 14 * 86400e3).toISOString().slice(0, 10), due: new Date(now - 7 * 86400e3).toISOString().slice(0, 10), doneAt: new Date(now - 6 * 86400e3).toISOString().slice(0, 10), labels: [L("实验", "experiment", "実験")], papers: [], createdAt: new Date().toISOString() }, body: "" },
    // 1.5 plan tab: a task labelled as a milestone, due in a few days
    { id: "c-5", meta: { title: L("完成全部对比实验", "Finish all comparison experiments", "比較実験をすべて終える"), column: "todo", order: 3000, due: new Date(now + 3 * 86400e3).toISOString().slice(0, 10), labels: [L("里程碑", "milestone", "マイルストーン")], papers: [], createdAt: new Date().toISOString() }, body: "" },
  ]],
  ["submissions", [
    { id: "s-iros", meta: { title: "Learning Diverse and Stable Grasps", venue: "IROS 2027", status: "under_review", manuscriptId: "1432",
      submittedAt: new Date(now - 3 * 86400e3).toISOString().slice(0, 10), deadline: "", decisionAt: "", papers: [], projectId: "pr-grasp",
      coauthors: ["Taro Tanaka"], history: [{ date: new Date(now - 20 * 86400e3).toISOString().slice(0, 10), status: "drafting", note: "" },
      { date: new Date(now - 3 * 86400e3).toISOString().slice(0, 10), status: "submitted", note: "" },
      { date: new Date(now - 2 * 86400e3).toISOString().slice(0, 10), status: "under_review", note: "" }],
      reviews: [], createdAt: new Date().toISOString() }, body: L("投稿系统：PaperCept", "Submission system: PaperCept", "投稿システム：PaperCept") },
    { id: "s-ral", meta: { title: "Sensor-Based Spatial Intelligence for Soft Robots", venue: "IEEE RA-L", status: "major_revision", manuscriptId: "RA-L 26-0815",
      submittedAt: "2026-07-02", deadline: new Date(now + 9 * 86400e3).toISOString().slice(0, 10), decisionAt: "2026-09-28", papers: [], projectId: "",
      coauthors: [], history: [{ date: "2026-07-02", status: "submitted", note: "" }, { date: "2026-09-28", status: "major_revision", note: "3 reviewers" }],
      reviews: [{ id: "r1", reviewer: "R1", comment: "The ablation study is insufficient.", response: "Added Sec. V-C with 3 ablations.", done: true },
        { id: "r2", reviewer: "R2", comment: "Please compare with recent tactile methods.", response: "", done: false }], createdAt: new Date().toISOString() }, body: "" },
  ]],
]);

// Project notebook: a page, an experiment and two meetings with action items.
{
  const d = (days: number) => new Date(now - days * 86400e3).toISOString().slice(0, 10);
  const ts = new Date(now).toISOString();
  const page = (id: string, meta: Record<string, unknown>, body = ""): RecordFile => ({ id, body, meta: { parent: "", order: 0, icon: "", status: "", type: "page", createdAt: ts, updatedAt: ts, ...meta } });
  const act = (id: string, text: string, owner: string, due: string, done = false, card = "") => ({ id, text, owner, due, done, card });
  records.set("projects/pr-grasp/manuscripts", [
    {
      id: "ms-grasp",
      body: L("## 写作计划\n\n- 10/25 前补完消融实验\n- 投稿前请导师再看一遍引言\n", "## Plan\n\n- Finish the ablation by 10/25\n- Ask the advisor to read the introduction once more before submitting\n", "## 計画\n\n- 10/25 までにアブレーション\n- 投稿前に序論をもう一度見てもらう\n", "## 계획\n\n- 10/25까지 ablation\n- 투고 전 서론 다시 검토\n"),
      meta: {
        title: "Learning Stable Grasps from Tactile Feedback",
        venue: "IROS 2027",
        status: "revising",
        authors: ["Mingshan He", "Alex Chen", "Yuki Tanaka"],
        overleaf: "https://www.overleaf.com/project/0000000000000000000000",
        order: 1000,
        createdAt: "2026-09-20T10:00:00Z",
        updatedAt: "2026-10-20T10:00:00Z",
        versions: [
          {
            n: 1,
            label: L("初稿", "First draft", "初稿", "초고"),
            date: "2026-10-05",
            notes: L("第一版完整稿，给导师看。", "First complete draft, for the advisor.", "最初の完成稿。指導教員へ。", "첫 완성 원고, 지도교수 검토용."),
            files: [
              { name: "paper-v1.pdf", size: 6512, sha256: "a1", kind: "pdf" },
              { name: "overleaf-source.zip", size: 48_200, sha256: "a2", kind: "source" },
            ],
            createdAt: "2026-10-05T10:00:00Z",
          },
          {
            n: 2,
            label: L("投稿版", "Submitted version", "投稿版", "투고본"),
            date: "2026-10-20",
            notes: L("按导师意见改了摘要和引言，补了漂移补偿的方法段落，新增训练数据量的图；删掉了 RNN 的段落。", "Abstract and introduction revised after the advisor's comments, a paragraph on drift compensation, a new figure on training-set size; the RNN paragraph removed.", "指導教員のコメントで要旨と序論を修正、ドリフト補正の段落と学習データ量の図を追加、RNN の段落を削除。", "지도교수 의견으로 초록과 서론 수정, 드리프트 보정 단락과 학습 데이터 양 그림 추가, RNN 단락 삭제."),
            files: [
              { name: "paper-v2.pdf", size: 7163, sha256: "b1", kind: "pdf" },
              { name: "overleaf-source.zip", size: 51_900, sha256: "b2", kind: "source" },
              { name: "supplement.pdf", size: 1_240_000, sha256: "b3", kind: "supp" },
            ],
            marks: ["submitted"],
            commit: "9f3c2ab",
            createdAt: "2026-10-20T10:00:00Z",
          },
        ],
      },
    },
  ]);
  dataFiles["projects/pr-grasp/manuscripts/ms-grasp/v1/review.json"] = JSON.stringify({
    highlights: [],
    questions: [
      {
        id: "q1", who: L("导师", "Advisor", "指導教員", "지도교수"), status: "done", createdAt: "2026-10-06T09:00:00Z", updatedAt: "2026-10-08T09:00:00Z",
        text: L("这里要引用相关工作，说明它们为什么不够。", "Cite related work here and say why it falls short.", "ここで関連研究を引用し、何が足りないか書くこと。", "여기서 관련 연구를 인용하고 왜 부족한지 쓰세요."),
        reply: L("加了 [3]、[4] 两篇。", "Added [3] and [4].", "[3]、[4] を追加。", "[3], [4] 추가."),
        anchor: { page: 1, quote: "detects slip after it starts, using vibration or shear patterns", rects: [{ x: 0.218, y: 0.462, w: 0.258, h: 0.013 }, { x: 0.098, y: 0.477, w: 0.179, h: 0.013 }] },
      },
      {
        id: "q2", who: "Alex", status: "open", createdAt: "2026-10-07T09:00:00Z", updatedAt: "2026-10-07T09:00:00Z",
        text: L("结论太短了，能不能说说失败的情况？", "The conclusion is very short — can it mention the failure cases?", "結論が短すぎる。失敗例にも触れられる？", "결론이 너무 짧아요. 실패 사례도 언급할 수 있을까요?"),
        reply: "",
        anchor: { page: 2, quote: "Predicting slip a few tens of milliseconds early is enough", rects: [{ x: 0.098, y: 0.273, w: 0.377, h: 0.013 }] },
      },
    ],
  });
  dataFiles["projects/pr-grasp/manuscripts/ms-grasp/v2/review.json"] = JSON.stringify({
    highlights: [],
    questions: [
      {
        id: "q2-v2", who: "Alex", status: "open", from: { v: 1, id: "q2" }, createdAt: "2026-10-07T09:00:00Z", updatedAt: "2026-10-20T09:00:00Z",
        text: L("结论太短了，能不能说说失败的情况？", "The conclusion is very short — can it mention the failure cases?", "結論が短すぎる。失敗例にも触れられる？", "결론이 너무 짧아요. 실패 사례도 언급할 수 있을까요?"),
        reply: "",
        anchor: { page: 2, quote: "Predicting slip a few tens of milliseconds early is enough", rects: [{ x: 0.098, y: 0.492, w: 0.377, h: 0.013 }] },
      },
      {
        id: "q3", who: "R1", status: "open", createdAt: "2026-10-21T09:00:00Z", updatedAt: "2026-10-21T09:00:00Z",
        text: L("图 1 的误差条呢？", "Where are the error bars in Fig. 1?", "図 1 のエラーバーは？", "그림 1의 오차 막대는요?"),
        reply: "",
        anchor: { page: 1, quote: "", area: true, rects: [{ x: 0.53, y: 0.365, w: 0.385, h: 0.15 }] },
      },
    ],
  });
  records.set("projects/pr-grasp/pages", [
    page("pg-plan", { title: L("研究计划", "Research plan", "研究計画"), order: 0, status: "active" }, L("## 目标\n\n在 IROS 2027 前完成抓取稳定性实验。\n\n稳定性指标定义为 $s = \\frac{F_n}{\\mu F_t}$。", "## Goal\n\nFinish the grasp-stability experiments before IROS 2027.\n\nThe stability score is $s = \\frac{F_n}{\\mu F_t}$.", "## 目標\n\nIROS 2027 までに把持安定性の実験を終える。\n\n安定性指標は $s = \\frac{F_n}{\\mu F_t}$ とする。")),
    page("ex-3", { title: L("Baseline 第 3 组", "Baseline run #3", "Baseline 第 3 組"), order: 10, type: "experiment", icon: "🧪",
      exp: { status: "done", date: d(5), end: d(3), goal: L("复现 baseline", "Reproduce the baseline", "baseline の再現"), params: { lr: "3e-4", seed: "3" }, data: "~/runs/b3", commit: "", result: "success 71%", conclusion: "" } }),
    page("ex-4", { title: L("加入稳定性奖励", "With the stability reward", "安定性報酬あり", "안정성 보상 추가"), order: 20, type: "experiment", icon: "🧪",
      exp: { status: "running", date: d(1), end: d(-6), goal: L("验证稳定性奖励能否提高新物体成功率", "Does the stability reward help on unseen objects?", "安定性報酬で未知物体の成功率が上がるか", "안정성 보상이 새 물체 성공률을 높이는지"), params: { lr: "3e-4", w_s: "0.5" }, data: "~/runs/s1", commit: "", result: L("初步：84%", "Preliminary: 84%", "暫定：84%", "잠정: 84%"), conclusion: "" } }),
    // A folder of ablation runs, and a custom category "Writing" with a draft and a folder.
    page("fd-abl", { title: L("消融实验", "Ablations", "アブレーション", "어블레이션"), order: 25, type: "folder", section: "experiments" }),
    page("fd-paper", { title: L("IROS 投稿", "IROS paper", "IROS 投稿", "IROS 투고"), order: 0, type: "folder", icon: "📝", section: "g-write" }),
    page("pg-intro", { title: L("引言草稿", "Introduction draft", "序論の草稿", "서론 초안"), parent: "fd-paper", order: 0, status: "active" }, L("## 引言\n\n家用机器人需要稳稳抓住各种日常物品……", "## Introduction\n\nHome robots need to hold everyday objects firmly…", "## 序論\n\n家庭用ロボットは日用品をしっかりつかむ必要がある…")),
    page("pg-fig", { title: L("图表清单", "Figure list", "図表リスト", "그림 목록"), parent: "fd-paper", order: 10 }),
    page("pg-related", { title: L("相关工作笔记", "Related work notes", "関連研究メモ", "관련 연구 메모"), order: 10, section: "g-write" }),
    page("ex-5", { title: L("摩擦系数消融", "Friction ablation", "摩擦係数のアブレーション", "마찰 계수 어블레이션"), parent: "fd-abl", order: 30, type: "experiment", icon: "🧪",
      exp: { status: "planned", date: d(-3), end: d(-10), goal: L("μ 估计误差 ±30% 时的鲁棒性", "Robustness when μ is off by ±30%", "μ の推定誤差 ±30% での頑健性", "μ 추정 오차 ±30%에서의 견고성"), params: {}, data: "", commit: "", result: "", conclusion: "" } }),
    page("mt-1", { title: L("组会：baseline 汇报", "Lab meeting: baseline results", "ゼミ：baseline の報告"), order: 20, type: "meeting", icon: "📅",
      meet: { date: d(7), start: "10:00", end: "11:30", kind: "group", attendees: [L("田中 先生", "Prof. Tanaka", "田中 先生"), "Mingshan He", L("佐藤", "Sato", "佐藤")], place: "S2-301",
        agenda: L("baseline 结果\n下一步实验", "Baseline results\nNext experiments", "baseline の結果\n次の実験"), decisions: L("先固定归一化方式，再做消融。", "Fix the normalization first, then run the ablations.", "正規化を先に固定し、その後アブレーションを行う。"),
        actions: [act("a1", L("整理第 3 组数据", "Clean up run #3 data", "第 3 組のデータ整理"), "Mingshan He", d(4), true, "c-1"), act("a2", L("调研最新的触觉方法", "Survey recent tactile methods", "最新の触覚手法を調査"), L("佐藤", "Sato", "佐藤"), d(1))], next: d(0), event: "" } },
      L("## 上周进展\n\n- 完成 3 组 baseline\n\n## 问题与讨论\n\n- reward 曲线震荡\n", "## Progress since last week\n\n- Finished 3 baseline runs\n\n## Questions and discussion\n\n- The reward curve oscillates\n", "## 先週の進捗\n\n- baseline を 3 組完了\n\n## 課題・議論\n\n- 報酬曲線が振動する\n")),
    page("mt-2", { title: L("导师面谈：实验设计", "Advisor: experiment design", "面談：実験設計"), order: 10, type: "meeting", icon: "📅",
      meet: { date: d(2), start: "14:00", end: "14:45", kind: "advisor", attendees: [L("田中 先生", "Prof. Tanaka", "田中 先生")], place: "https://meet.google.com/abc-defg-hij",
        agenda: "", decisions: L("消融实验加入摩擦系数。", "Add the friction coefficient to the ablations.", "アブレーションに摩擦係数を加える。"),
        actions: [act("a3", L("写 Related Work 初稿", "Draft Related Work", "Related Work の初稿"), "Mingshan He", d(-4)), act("a4", L("准备下次组会的幻灯片", "Slides for the next lab meeting", "次回ゼミのスライド"), "Mingshan He", d(-1))], next: "", event: "" } }, ""),
  ]);
}

// Courses: a robotics lecture with notes, a textbook and assignments, and a seminar.
{
  const d = (days: number) => new Date(now - days * 86400e3).toISOString().slice(0, 10);
  const ts = new Date(now).toISOString();
  records.set("courses", [
    { id: "co-robot", body: L("期末考试 50%，作业 30%，小测 20%。", "Final exam 50%, homework 30%, quizzes 20%.", "期末試験 50%、課題 30%、小テスト 20%。"),
      meta: { name: L("机器人学", "Robotics", "ロボット工学"), code: "MEC.R401", teacher: L("田中 先生", "Prof. Tanaka", "田中 先生"), term: L("2026 秋", "Fall 2026", "2026 年度後期"), color: "#3b82f6",
        slots: [{ day: 2, start: "10:45", end: "12:25", room: "W9-321" }, { day: 4, start: "13:30", end: "15:10", room: "W9-321" }], startDate: d(30), endDate: d(-60), credits: "2", url: "",
        papers: ["p-20261011-a1b2c3d4"], books: [{ file: "20261001-090000-craig.pdf", title: L("机器人学导论（Craig）", "Introduction to Robotics (Craig)", "ロボティクス入門（Craig）"), size: 28_400_000, page: 87, addedAt: ts }],
        archived: false, createdAt: ts, updatedAt: ts } },
    { id: "co-seminar", body: "",
      meta: { name: L("机器学习研讨", "Machine Learning Seminar", "機械学習ゼミ"), code: "", teacher: "", term: L("2026 秋", "Fall 2026", "2026 年度後期"), color: "#22a06b",
        slots: [{ day: 5, start: "16:00", end: "17:30", room: "S2-301" }], startDate: d(30), endDate: d(-60), credits: "1", url: "", papers: [], books: [], archived: false, createdAt: ts, updatedAt: ts } },
  ]);
  // The first class: the first Tuesday on or after the start date.
  let first = new Date(now - 30 * 86400e3);
  while (first.getDay() !== 2) first = new Date(first.getTime() + 86400e3);
  const firstDay = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}-${String(first.getDate()).padStart(2, "0")}`;
  records.set("courses/co-robot/pages", [
    { id: "cp-1", body: L("## 齐次变换\n\n$$T = \\begin{bmatrix} R & p \\\\ 0 & 1 \\end{bmatrix}$$\n\n- 旋转矩阵满足 $R^\\top R = I$\n", "## Homogeneous transforms\n\n$$T = \\begin{bmatrix} R & p \\\\ 0 & 1 \\end{bmatrix}$$\n\n- Rotation matrices satisfy $R^\\top R = I$\n", "## 同次変換\n\n$$T = \\begin{bmatrix} R & p \\\\ 0 & 1 \\end{bmatrix}$$\n\n- 回転行列は $R^\\top R = I$ を満たす\n"),
      meta: { title: L("第 1 讲", "Lecture 1", "第 1 回"), date: firstDay, order: 0, createdAt: ts, updatedAt: ts } },
  ]);
  records.set("courses/co-robot/tasks", [
    { id: "ct-1", body: "", meta: { title: L("作业 3：逆运动学", "HW 3: inverse kinematics", "課題 3：逆運動学"), kind: "assignment", due: d(-3), time: "23:59", status: "doing", score: "", weight: "10%", createdAt: ts, updatedAt: ts } },
    { id: "ct-2", body: "", meta: { title: L("期中考试", "Midterm", "中間試験"), kind: "exam", due: d(-12), time: "10:45", status: "todo", score: "", weight: "20%", createdAt: ts, updatedAt: ts } },
    { id: "ct-3", body: "", meta: { title: L("作业 2", "HW 2", "課題 2"), kind: "assignment", due: d(6), time: "", status: "graded", score: "92", weight: "10%", createdAt: ts, updatedAt: ts } },
  ]);
}

// Reimbursements (expenses/): a few purchases in different states.
{
  const d = (days: number) => new Date(now - days * 86400e3).toISOString().slice(0, 10);
  const doc = (name: string, done: boolean, files: { path: string; name: string }[] = []) => ({ name, done, files });
  const exp = (id: string, meta: Record<string, unknown>, body = ""): RecordFile => ({
    id,
    body,
    meta: { vendor: "", currency: "JPY", paidBy: "me", category: "consumables", project: "", fund: "", status: "draft", submittedAt: "", approvedAt: "", paidAt: "", received: null, claim: "", items: [], createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), ...meta },
  });
  records.set("expenses", [
    exp("e-1", { title: L("1.5 mL 离心管 ×500", "1.5 mL tubes ×500", "1.5 mL チューブ ×500"), vendor: "MonotaRO", date: d(2), amount: 4380, project: "pr-grasp", fund: L("科研费（基盘 C）", "Grant (Kiban C)", "科研費（基盤C）"),
      docs: [doc(L("领收书（領収書）", "Receipt", "領収書"), true, [{ path: "assets/receipt.pdf", name: "領収書_monotaro.pdf" }]), doc(L("纳品书（納品書）", "Delivery note", "納品書"), false), doc(L("付款凭证（信用卡明细等）", "Proof of payment", "支払いの証明"), false)] }),
    exp("e-2", { title: L("力传感器 Nano17", "Force sensor Nano17", "力覚センサ Nano17"), vendor: "ATI", date: d(9), amount: 286000, paidBy: "lab", category: "equipment", project: "pr-grasp", fund: L("研究室经费", "Lab budget", "研究室予算"), status: "submitted", submittedAt: d(6),
      docs: [doc(L("报价单（見積書）", "Quote", "見積書"), true, [{ path: "assets/quote.pdf", name: "quote_ATI.pdf" }]), doc(L("纳品书（納品書）", "Delivery note", "納品書"), true), doc(L("请求书（請求書）", "Invoice", "請求書"), false)] }),
    exp("e-3", { title: L("3D 打印耗材 PLA ×4", "PLA filament ×4", "PLA フィラメント ×4"), vendor: "Amazon.co.jp", date: d(14), amount: 9960, project: "pr-grasp", fund: L("科研费（基盘 C）", "Grant (Kiban C)", "科研費（基盤C）"), status: "approved", submittedAt: d(10), approvedAt: d(3), claim: "2026-10-03",
      items: [{ name: "PLA 1.75mm 1kg", qty: 4, price: 2490 }], docs: [doc(L("领收书（領収書）", "Receipt", "領収書"), true), doc(L("纳品书（納品書）", "Delivery note", "納品書"), true), doc(L("付款凭证（信用卡明细等）", "Proof of payment", "支払いの証明"), true)] }),
    exp("e-4", { title: L("IROS 2027 注册费", "IROS 2027 registration", "IROS 2027 参加費"), vendor: "IROS 2027", date: d(30), amount: 98000, category: "conference", fund: L("科研费（基盘 C）", "Grant (Kiban C)", "科研費（基盤C）"), status: "paid", submittedAt: d(27), paidAt: d(12), received: 98000, claim: "2026-09-12",
      docs: [doc(L("领收书（領収書）", "Receipt", "領収書"), true), doc(L("付款凭证（信用卡明细等）", "Proof of payment", "支払いの証明"), true)] }),
    exp("e-5", { title: L("实验用手套 M ×10 盒", "Nitrile gloves M ×10", "ニトリル手袋 M ×10"), vendor: "ASONE", date: d(40), amount: 6500, status: "rejected", submittedAt: d(35), notes: "",
      docs: [doc(L("领收书（領収書）", "Receipt", "領収書"), false), doc(L("纳品书（納品書）", "Delivery note", "納品書"), true)] }, L("财务处：领收书抬头要写大学全称，重新开。", "Office: the receipt must be addressed to the university's full name.", "事務：領収書の宛名を大学の正式名称で再発行してください。")),
    exp("e-6", { title: L("参考书《Probabilistic Robotics》", "Probabilistic Robotics (book)", "書籍『Probabilistic Robotics』"), vendor: "Amazon.co.jp", date: d(50), amount: 7800, category: "books", status: "self",
      docs: [doc(L("领收书（領収書）", "Receipt", "領収書"), false)] }),
  ]);
}

let projects: Project[] = [
  { id: "pr-grasp", name: L("抓取稳定性研究", "Stable grasping", "把持安定性の研究", "파지 안정성 연구"), color: "#2a9d6a", description: L("IROS 2027 投稿", "IROS 2027 submission", "IROS 2027 投稿", "IROS 2027 투고"), createdAt: "2026-09-01",
    columns: [{ id: "todo", name: L("待办", "To do", "未着手", "할 일") }, { id: "doing", name: L("进行中", "Doing", "進行中", "진행 중") }, { id: "done", name: L("完成", "Done", "完了", "완료") }],
    question: L("接触力的稳定性指标能否指导抓取学习，让机器人稳稳抓住没见过的物体？", "Can a contact-force stability score guide grasp learning, so robots hold objects they have never seen?", "接触力の安定性指標で把持学習を導き、未知の物体をしっかりつかめるか？", "접촉력 안정성 지표로 파지 학습을 이끌어, 처음 보는 물체도 안정적으로 잡을 수 있을까?"),
    keywords: ["grasping", "reinforcement learning", "contact force"],
    nbGroups: [{ id: "g-write", name: L("写作", "Writing", "執筆", "글쓰기") }],
    story: {
      nodes: [
        { id: "sn1", kind: "background", x: 0, y: 0, text: L("家用和物流机器人需要稳稳抓住形状各异的日常物品", "Home and logistics robots must hold everyday objects of every shape", "家庭・物流ロボットは形の異なる日用品を確実につかむ必要がある", "가정·물류 로봇은 모양이 제각각인 일상 물건을 안정적으로 잡아야 한다") },
        { id: "sn2", kind: "gap", x: 250, y: 0, text: L("现有规划只看几何，忽略摩擦与接触力，换个物体就滑落", "Planners look only at geometry and ignore friction and contact force, so grasps slip on new objects", "既存手法は形状だけを見て摩擦や接触力を無視し、物体が変わると滑り落ちる", "기존 방법은 형상만 보고 마찰과 접촉력을 무시해 물체가 바뀌면 미끄러진다") },
        { id: "sn3", kind: "question", x: 500, y: 0, text: L("接触力稳定性能否指导抓取学习？", "Can contact-force stability guide grasp learning?", "接触力の安定性で把持学習を導けるか？", "접촉력 안정성으로 파지 학습을 이끌 수 있을까?") },
        { id: "sn4", kind: "hypothesis", x: 750, y: 0, text: L("把 s = Fn/(μFt) 加入奖励，新物体成功率会提高", "Adding s = Fn/(μFt) to the reward raises success on unseen objects", "s = Fn/(μFt) を報酬に加えると未知物体での成功率が上がる", "s = Fn/(μFt)를 보상에 넣으면 새 물체 성공률이 오른다") },
        { id: "sn5", kind: "method", x: 750, y: 190, text: L("仿真中用稳定性奖励训练 RL 策略，再到真机验证", "Train an RL policy with the stability reward in simulation, then test on the real robot", "シミュレーションで安定性報酬つき RL 方策を学習し、実機で検証", "시뮬레이션에서 안정성 보상으로 RL 정책을 학습하고 실제 로봇으로 검증") },
        { id: "sn6", kind: "experiment", x: 500, y: 190, page: "ex-4", text: L("Baseline 第 3 组 vs. 加入稳定性奖励", "Baseline run #3 vs. the stability reward", "Baseline 第 3 組 vs. 安定性報酬あり", "Baseline 3차 vs. 안정성 보상 추가") },
        { id: "sn7", kind: "result", x: 250, y: 190, text: L("新物体成功率 71% → 84%（初步）", "Success on unseen objects 71% → 84% (preliminary)", "未知物体の成功率 71% → 84%（暫定）", "새 물체 성공률 71% → 84% (잠정)") },
        { id: "sn8", kind: "impact", x: 0, y: 190, text: L("机器人在家庭和仓库里更可靠，掉落和损坏更少", "More reliable robots in homes and warehouses, with fewer drops and breakages", "家庭や倉庫でより信頼でき、落下や破損が減る", "가정과 창고에서 더 믿을 수 있고 떨어뜨림과 파손이 줄어든다") },
      ],
      edges: [
        { id: "se1", from: "sn1", to: "sn2" },
        { id: "se2", from: "sn2", to: "sn3" },
        { id: "se3", from: "sn3", to: "sn4" },
        { id: "se4", from: "sn4", to: "sn5", label: L("验证", "tests", "検証", "검증") },
        { id: "se5", from: "sn5", to: "sn6" },
        { id: "se6", from: "sn6", to: "sn7" },
        { id: "se7", from: "sn7", to: "sn8", label: L("所以", "so", "だから", "그래서") },
      ],
    },
    defense: [
      { id: "dq1", kind: "core", status: "ready", updatedAt: "2026-10-12T09:00:00Z",
        q: L("这项研究解决的核心问题是什么？为什么重要？", "What core problem does this work solve, and why does it matter?", "この研究が解く核心的な問題は何か？なぜ重要か？", "이 연구가 해결하는 핵심 문제는 무엇이고 왜 중요한가?"),
        a: L("机器人抓取没见过的物体时容易滑落。我们把接触力的稳定性指标放进学习目标，让策略学会“抓得稳”，而不只是“抓得到”。初步实验中新物体成功率从 71% 提高到 84%。", "Robots drop objects they have not seen before. We put a contact-force stability score into the learning objective so the policy learns to hold firmly, not just to reach. In early runs, success on unseen objects rose from 71% to 84%.", "ロボットは未知の物体を落としやすい。接触力の安定性指標を学習目標に入れ、「つかめる」だけでなく「しっかり保持できる」方策を学ばせる。初期実験で未知物体の成功率が 71% から 84% に向上した。", "로봇은 처음 보는 물체를 떨어뜨리기 쉽다. 접촉력 안정성 지표를 학습 목표에 넣어 정책이 '잡는 것'뿐 아니라 '안정적으로 쥐는 것'을 배우게 했다. 초기 실험에서 새 물체 성공률이 71%에서 84%로 올랐다.") },
      { id: "dq2", kind: "reviewer", status: "draft", updatedAt: "2026-10-13T09:00:00Z",
        q: L("和基于几何的抓取方法相比，你的贡献是什么？", "What is your contribution compared with geometry-based grasp planners?", "形状ベースの把持手法と比べて、あなたの貢献は何か？", "형상 기반 파지 방법과 비교해 당신의 기여는 무엇인가?"),
        a: L("几何方法给出可行的抓取位姿，但不考虑执行时的力。我们的方法……（待补充对比实验）", "Geometry-based methods give feasible poses but ignore forces during execution. Ours… (comparison still to add)", "形状ベースの手法は実行可能な姿勢を出すが、実行時の力を考慮しない。本手法は……（比較実験を追加予定）", "형상 기반 방법은 가능한 자세를 주지만 실행 중의 힘은 고려하지 않는다. 우리 방법은… (비교 실험 추가 예정)") },
      { id: "dq3", kind: "committee", status: "open", updatedAt: "2026-10-13T09:00:00Z", a: "",
        q: L("真机上接触力如何测量？传感器误差会不会影响结论？", "How do you measure contact force on the real robot, and could sensor error change the conclusion?", "実機で接触力をどう測るのか？センサ誤差は結論に影響しないか？", "실제 로봇에서 접촉력을 어떻게 측정하나? 센서 오차가 결론에 영향을 주지 않나?") },
      { id: "dq4", kind: "self", status: "open", updatedAt: "2026-10-13T09:00:00Z", a: "",
        q: L("如果摩擦系数估计不准，方法还成立吗？", "Does the method still hold if the friction coefficient is misestimated?", "摩擦係数の推定がずれても手法は成り立つか？", "마찰 계수 추정이 틀려도 방법이 성립하나?") },
    ] },
  { id: "pr-tactile", name: L("触觉传感器标定", "Tactile sensor calibration", "触覚センサの校正", "촉각 센서 보정"), color: "#6250d6", description: "", createdAt: "2026-10-01",
    // 1.5 shared Drive folder: a folder a collaborator made, kept as a link only.
    drive: { account: "", folderId: "1kEroPreviewLabSharedFolder0xYz", name: L("传感器标定 共享资料", "Sensor calibration (lab share)", "センサ校正 共有資料", "센서 보정 공유 자료"), url: "https://drive.google.com/drive/folders/1kEroPreviewLabSharedFolder0xYz", linkOnly: true },
    columns: [{ id: "todo", name: L("待办", "To do", "未着手", "할 일") }, { id: "done", name: L("完成", "Done", "完了", "완료") }] },
];

type Listener<T> = (e: T) => void;
const aiStreamListeners = new Set<Listener<{ id: string; delta: string }>>();
const aiToolListeners = new Set<Listener<{ id: string; name: string; args: Record<string, unknown> }>>();
const cancelled = new Set<string>();

// 1.5 report: what the pretend AI writes for the sample project, in the format lib/report.ts reads
// (a "TITLE:" line, then "## [id]" sections). It writes in the language the system prompt names
// ("Write in English, …"); an update (the material speaks of "the last report") gets a later period.
function reportPick(system?: string): (zh: string, en: string, ja: string, ko: string) => string {
  const s = system ?? "";
  const lang = /Write in English/.test(s) ? "en" : /Write in Japanese/.test(s) ? "ja" : /Write in Korean/.test(s) ? "ko" : /Write in Simplified Chinese/.test(s) ? "zh" : MOCK_LANG;
  return (zh, en, ja, ko) => (lang === "en" ? en : lang === "ja" ? ja : lang === "ko" ? ko : zh);
}

function mockReportEdition(system: string | undefined, update: boolean): string {
  const pick = reportPick(system);
  if (update)
    return pick(
      "TITLE: 稳定性奖励结果确认，摩擦系数消融开始\n\n## [summary]\n上次报告之后，稳定性奖励实验跑完了，3 个种子的平均成功率是 83%，和初步结果一致。摩擦系数消融已经开始，Related Work 写了初稿。\n\n## [experiments]\n- **加入稳定性奖励**（进行中 → 完成）：3 个种子平均 83%\n- **摩擦系数消融**（计划中 → 进行中）：先测 μ 偏小 30% 的情况\n\n## [tasks]\n- **已完成**：整理 baseline 实验数据\n- **进行中**：写 Related Work（初稿已完成）\n\n## [next]\n- 跑完摩擦系数消融的另一半（μ 偏大 30%）\n- 请导师看 Related Work 初稿\n",
      "TITLE: Stability reward confirmed, friction ablation started\n\n## [summary]\nSince the last report the stability-reward run finished: 83% success on average over 3 seeds, in line with the preliminary result. The friction ablation has started, and Related Work has a first draft.\n\n## [experiments]\n- **With the stability reward** (running → done): 83% on average over 3 seeds\n- **Friction ablation** (planned → running): μ 30% too low first\n\n## [tasks]\n- **Finished**: clean up the baseline experiment data\n- **In progress**: write Related Work (first draft done)\n\n## [next]\n- Run the other half of the friction ablation (μ 30% too high)\n- Ask the advisor to read the Related Work draft\n",
      "TITLE: 安定性報酬の結果を確認、摩擦係数のアブレーションを開始\n\n## [summary]\n前回のレポート以降、安定性報酬の実験が終わり、3 シードの平均成功率は 83% で暫定結果と一致しました。摩擦係数のアブレーションを開始し、Related Work の初稿ができました。\n\n## [experiments]\n- **安定性報酬あり**（実行中 → 完了）：3 シード平均 83%\n- **摩擦係数のアブレーション**（計画中 → 実行中）：まず μ が 30% 小さい場合\n\n## [tasks]\n- **完了**：baseline 実験データの整理\n- **進行中**：Related Work を書く（初稿完了）\n\n## [next]\n- 摩擦係数のアブレーションの残り半分（μ が 30% 大きい場合）\n- 指導教員に Related Work の初稿を見てもらう\n",
      "TITLE: 안정성 보상 결과 확인, 마찰 계수 어블레이션 시작\n\n## [summary]\n지난 보고서 이후 안정성 보상 실험을 마쳤고, 시드 3개의 평균 성공률은 83%로 잠정 결과와 일치합니다. 마찰 계수 어블레이션을 시작했고 Related Work 초안을 썼습니다.\n\n## [experiments]\n- **안정성 보상 추가**(진행 중 → 완료): 시드 3개 평균 83%\n- **마찰 계수 어블레이션**(계획 → 진행 중): 먼저 μ가 30% 작은 경우\n\n## [tasks]\n- **완료**: baseline 실험 데이터 정리\n- **진행 중**: Related Work 작성(초안 완료)\n\n## [next]\n- 마찰 계수 어블레이션의 나머지 절반(μ가 30% 큰 경우)\n- 지도교수님께 Related Work 초안 검토 요청\n",
    );
  return pick(
    "TITLE: baseline 复现完成，稳定性奖励初见效果\n\n## [summary]\n这段时间完成了 baseline 的复现（第 3 组成功率 71%），加入稳定性奖励的实验正在进行，初步结果为 84%。和导师确认了实验设计，决定在消融实验里加入摩擦系数。\n\n## [tasks]\n- **已完成**：搭建仿真环境\n- **进行中**：整理 baseline 实验数据\n- **待开始**：写 Related Work、和导师确认实验设计\n\n## [experiments]\n- **Baseline 第 3 组**（完成）：lr=3e-4，seed=3，成功率 71%\n- **加入稳定性奖励**（进行中）：w_s=0.5，初步 84%\n- **摩擦系数消融**（计划中）：检验 μ 估计误差 ±30% 时的鲁棒性\n\n## [meetings]\n- **组会**：先固定归一化方式，再做消融\n- **导师面谈**：消融实验加入摩擦系数\n- 还没完成的待办：调研最新的触觉方法、写 Related Work 初稿、准备下次组会的幻灯片\n\n## [risks]\n- reward 曲线震荡，怀疑和归一化有关，还没有定位\n\n## [next]\n- 跑完稳定性奖励实验，确认 84% 是否稳定\n- 开始摩擦系数消融\n- 写 Related Work 初稿\n",
    "TITLE: Baseline reproduced, first signs from the stability reward\n\n## [summary]\nThe baseline is reproduced (run #3 reaches 71% success) and the run with the stability reward is under way, with a preliminary 84%. The experiment design was settled with the advisor: the ablations will include the friction coefficient.\n\n## [tasks]\n- **Finished**: set up the simulator\n- **In progress**: clean up the baseline experiment data\n- **Not started**: write Related Work, confirm the experiment design with the advisor\n\n## [experiments]\n- **Baseline run #3** (done): lr=3e-4, seed=3, success 71%\n- **With the stability reward** (running): w_s=0.5, preliminary 84%\n- **Friction ablation** (planned): robustness when μ is off by ±30%\n\n## [meetings]\n- **Lab meeting**: fix the normalization first, then run the ablations\n- **Advisor**: add the friction coefficient to the ablations\n- Still open: survey recent tactile methods, draft Related Work, slides for the next lab meeting\n\n## [risks]\n- The reward curve oscillates; normalization is suspected but not confirmed\n\n## [next]\n- Finish the stability-reward run and check that 84% holds\n- Start the friction ablation\n- Draft Related Work\n",
    "TITLE: baseline を再現、安定性報酬に最初の手応え\n\n## [summary]\nbaseline の再現が終わり（第 3 組の成功率 71%）、安定性報酬を加えた実験が進行中で、暫定結果は 84% です。指導教員と実験設計を確認し、アブレーションに摩擦係数を加えることにしました。\n\n## [tasks]\n- **完了**：シミュレータの構築\n- **進行中**：baseline 実験データの整理\n- **未着手**：Related Work を書く、指導教員と実験設計を確認\n\n## [experiments]\n- **Baseline 第 3 組**（完了）：lr=3e-4、seed=3、成功率 71%\n- **安定性報酬あり**（実行中）：w_s=0.5、暫定 84%\n- **摩擦係数のアブレーション**（計画中）：μ の推定誤差 ±30% での頑健性\n\n## [meetings]\n- **ゼミ**：正規化を先に固定し、その後アブレーションを行う\n- **面談**：アブレーションに摩擦係数を加える\n- 未完了：最新の触覚手法の調査、Related Work の初稿、次回ゼミのスライド\n\n## [risks]\n- 報酬曲線が振動する。正規化が疑われるが未確認\n\n## [next]\n- 安定性報酬の実験を終え、84% が安定するか確認\n- 摩擦係数のアブレーションを開始\n- Related Work の初稿を書く\n",
    "TITLE: baseline 재현 완료, 안정성 보상의 첫 성과\n\n## [summary]\nbaseline 재현을 마쳤고(3차 성공률 71%), 안정성 보상을 넣은 실험이 진행 중이며 잠정 결과는 84%입니다. 지도교수님과 실험 설계를 확인했고, 어블레이션에 마찰 계수를 넣기로 했습니다.\n\n## [tasks]\n- **완료**: 시뮬레이터 구축\n- **진행 중**: baseline 실험 데이터 정리\n- **시작 전**: Related Work 작성, 지도교수님과 실험 설계 확인\n\n## [experiments]\n- **Baseline 3차**(완료): lr=3e-4, seed=3, 성공률 71%\n- **안정성 보상 추가**(진행 중): w_s=0.5, 잠정 84%\n- **마찰 계수 어블레이션**(계획): μ 추정 오차 ±30%에서의 견고성\n\n## [meetings]\n- **랩 미팅**: 정규화를 먼저 고정한 뒤 어블레이션 진행\n- **지도교수 면담**: 어블레이션에 마찰 계수 추가\n- 아직 남은 일: 최신 촉각 방법 조사, Related Work 초안, 다음 랩 미팅 슬라이드\n\n## [risks]\n- reward 곡선이 진동함. 정규화 문제로 의심되지만 확인되지 않음\n\n## [next]\n- 안정성 보상 실험을 마치고 84%가 유지되는지 확인\n- 마찰 계수 어블레이션 시작\n- Related Work 초안 작성\n",
  );
}

function mockReportDigest(system: string | undefined): string {
  return reportPick(system)(
    "- baseline 复现完成：第 3 组成功率 71%\n- 加入稳定性奖励后初步达到 84%（w_s=0.5）\n- 决定：先固定归一化方式，消融实验加入摩擦系数\n- 没解决的问题：reward 曲线震荡\n",
    "- Baseline reproduced: run #3 reaches 71% success\n- With the stability reward: a preliminary 84% (w_s=0.5)\n- Decided: fix the normalization first; the ablations include the friction coefficient\n- Still open: the reward curve oscillates\n",
    "- baseline を再現：第 3 組の成功率 71%\n- 安定性報酬ありで暫定 84%（w_s=0.5）\n- 決定：正規化を先に固定し、アブレーションに摩擦係数を加える\n- 未解決：報酬曲線が振動する\n",
    "- baseline 재현 완료: 3차 성공률 71%\n- 안정성 보상 추가 시 잠정 84%(w_s=0.5)\n- 결정: 정규화를 먼저 고정하고 어블레이션에 마찰 계수 추가\n- 미해결: reward 곡선이 진동함\n",
  );
}

function mockAnswer(input: { messages: { content: string }[]; tools: boolean; context?: string; system?: string }): string {
  const q = input.messages[input.messages.length - 1]?.content ?? "";
  // 1.5 report: the project report's requests (lib/report.ts), told by their first words.
  if (q.startsWith("Project report material")) return mockReportEdition(input.system, q.includes("(the last report)"));
  if (q.startsWith("Project report edition to compress") || q.startsWith("Project report digests to merge")) return mockReportDigest(input.system);
  if (/journal|日报|日報|일지/i.test(q)) return L("# 今天\n\n## 今日完成\n- 10:00 组会：汇报 baseline 结果\n- 整理第 3 组实验数据\n\n## 遇到的问题\n- reward 曲线震荡，怀疑归一化有问题\n\n## 明日计划\n- [ ] 和导师确认实验设计\n- [ ] 写 Related Work\n", "# Today\n\n## Done today\n- 10:00 lab meeting: presented the baseline results\n- Cleaned up run #3 data\n\n## Problems\n- Reward curve oscillates; normalization suspected\n\n## Plan for tomorrow\n- [ ] Confirm experiment design with advisor\n- [ ] Write Related Work\n", "# 今日\n\n## 今日やったこと\n- 10:00 ゼミ：baseline の結果を発表\n- 第 3 組の実験データを整理\n\n## 課題\n- 報酬曲線が振動、正規化を疑う\n\n## 明日の予定\n- [ ] 指導教員と実験設計を確認\n- [ ] Related Work を書く\n", "# 오늘\n\n## 오늘 한 일\n- 10:00 랩 미팅: baseline 결과 발표\n- 3번째 실험 데이터 정리\n\n## 문제\n- reward 곡선이 진동함, 정규화 문제로 의심\n\n## 내일 계획\n- [ ] 지도교수님과 실험 설계 확인\n- [ ] Related Work 작성\n");
  if (/brief|晨报|朝|브리핑/i.test(q)) return L("- **10:00 组会**，记得带上 baseline 曲线\n- 田中先生来信：下周组会改到周三，需要提前共享资料\n- 「写 Related Work」4 天后截止\n- RA-L 大修还有 **9 天**截止，R2 的意见尚未回复\n- 今天建议专注：完成审稿回复初稿", "- **10:00 lab meeting** — bring the baseline curves\n- Prof. Tanaka: next week's meeting moves to Wednesday, share slides the day before\n- “Write Related Work” is due in 4 days\n- RA-L major revision due in **9 days**; reviewer 2 still unanswered\n- Suggested focus today: finish the first draft of the response letter", "- **10:00 ゼミ**、baseline の曲線を忘れずに\n- 田中先生より：来週のゼミは水曜日に変更、資料は前日までに共有\n- 「Related Work を書く」は 4 日後が期限\n- RA-L の大修正は締切まで **9 日**、R2 のコメントが未対応\n- 今日のおすすめ：査読への回答の初稿を仕上げる", "- **10:00 랩 미팅** — baseline 곡선을 챙기세요\n- 다나카 교수님: 다음 주 랩 미팅은 수요일로 변경, 자료는 전날까지 공유\n- 「Related Work 작성」 마감까지 4일\n- RA-L 대폭 수정 마감까지 **9일**, R2 의견에 아직 답하지 않음\n- 오늘의 추천: 심사 답변서 초안 완성");
  return L("根据你的数据：\n\n1. 本周完成了 **3 组 baseline 实验**并整理了数据\n2. 精读了 *Proximal Policy Optimization Algorithms*，高亮了 2 处\n3. 待办中「写 Related Work」将在 4 天后截止\n\n需要我把这些整理进周报吗？", "From your notes:\n\n1. You finished **3 baseline runs** this week and cleaned up the data\n2. You read *Proximal Policy Optimization Algorithms* closely and made 2 highlights\n3. “Write Related Work” is due in 4 days\n\nShall I put this into your weekly report?", "あなたのデータによると：\n\n1. 今週は **baseline 実験を 3 組**終えてデータを整理しました\n2. *Proximal Policy Optimization Algorithms* を精読し、2 か所ハイライトしました\n3. 「Related Work を書く」は 4 日後が期限です\n\n週報にまとめましょうか？", "노트를 보면:\n\n1. 이번 주에 **baseline 실험 3개**를 마치고 데이터를 정리했습니다\n2. *Proximal Policy Optimization Algorithms*를 정독하고 하이라이트 2개를 남겼습니다\n3. 「Related Work 작성」 마감이 4일 남았습니다\n\n이 내용을 주간 보고에 정리할까요?");
}

function samplePdf(): ArrayBuffer {
  const bin = atob(SAMPLE_PDF_BASE64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

const delay = <T,>(v: T, ms = 60) => new Promise<T>((r) => setTimeout(() => r(v), ms));

/** The preview's sample paper (two versions), loaded on demand. */
async function sampleManuscript(v: 1 | 2): Promise<ArrayBuffer> {
  const { MS_V1, MS_V2 } = await import("./sampleManuscripts");
  const bin = atob(v === 1 ? MS_V1 : MS_V2);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

/** Sample LaTeX source of the two versions (what the source comparison reads). */
const SAMPLE_TEX = (v: number) =>
  [
    "\\documentclass[conference]{IEEEtran}",
    "\\usepackage{graphicx}",
    "\\title{Learning Stable Grasps from Tactile Feedback}",
    "\\begin{document}",
    "\\maketitle",
    "\\begin{abstract}",
    `Robots often drop objects whose weight or friction they misjudge. A small network trained on ${v === 1 ? "12,000" : "18,000"} grasps adjusts the grip force online.`,
    `On 40 unseen objects the success rate rises from 52\\% to ${v === 1 ? "71" : "84"}\\%.${v === 1 ? "" : " We release the dataset and the controller."}`,
    "\\end{abstract}",
    "\\section{Introduction}",
    `Previous work detects slip after it starts, using vibration or shear patterns${v === 1 ? "" : " \\cite{a,b}"}.`,
    "\\section{Method}",
    "The sensor gives a 16 by 16 pressure image every 5 ms.",
    ...(v === 2 ? ["To make the predictor robust to sensor drift, we normalise each frame by a running baseline."] : []),
    "\\begin{figure}\\includegraphics{figures/success.pdf}\\caption{Grasp success rate on 40 unseen objects.}\\end{figure}",
    "\\section{Experiments}",
    ...(v === 1 ? ["We also tried a recurrent network instead of the convolutional one."] : ["\\begin{figure}\\includegraphics{figures/data-size.pdf}\\caption{Success rate as the number of training grasps grows.}\\end{figure}"]),
    "\\end{document}",
    "",
  ].join("\n");

let mockPolls = 0;
const widgetEditListeners = new Set<(edit: boolean) => void>();
const widgetConfigListeners = new Set<() => void>();
const mockRepos: RepoInfo[] = [
  { fullName: "MingshanHe/kero-data", private: true, defaultBranch: "main", htmlUrl: "https://github.com/MingshanHe/kero-data", size: 0, canPush: true, updatedAt: new Date().toISOString() },
  { fullName: "MingshanHe/Kero-app", private: true, defaultBranch: "main", htmlUrl: "https://github.com/MingshanHe/Kero-app", size: 2048, canPush: true, updatedAt: new Date().toISOString() },
];
let syncState: SyncStatus = { state: "off" };
const syncListeners = new Set<(s: SyncStatus) => void>();
function setSync(s: SyncStatus) {
  syncState = s;
  syncListeners.forEach((l) => l(s));
}

// 1.5 sync safeguards: preview OneDrive connected with a paused sync: ?syncpaused=1
// (?syncpaused=empty for the cloud folder that lost everything).
if (typeof location !== "undefined" && /[?&]syncpaused=/.test(location.search)) {
  info = { ...info, cloud: { ...info.cloud, provider: "onedrive", connected: true, accountProvider: "onedrive", account: "Mingshan He <mingshan@outlook.com>" } };
  const lastSync = new Date(Date.now() - 3600e3).toISOString();
  syncState = /[?&]syncpaused=empty/.test(location.search)
    ? {
        state: "error",
        lastSync,
        error: "OneDrive 上的「Kero Data」里找不到以前同步过的任何文件（文件夹可能被删除、清空或换掉了）。为了安全，这次同步没有改动任何文件。",
        waiting: { reason: "empty", deleteLocal: 412, deleteRemote: 0 },
      }
    : { state: "idle", lastSync, waiting: { reason: "deletions", deleteLocal: 34, deleteRemote: 0 } };
}

export const mockApi: Api = {
  mobileNotifyPermission: async () => "granted",
  mobileSchedule: async (items) => delay({ scheduled: Math.min(items.length, 64), permission: "granted" }),
  mobileWidget: async () => {},
  // 1.5 widgets: no widgets in the browser, so nothing was tapped
  mobileWidgetActions: async () => [],
  mobileInstallExpiry: async () => Date.now() + 5 * 86400_000,
  mobileLaunchSample: async () => false,
  getAppInfo: () => delay({ ...info }),
  setDataDir: async (path) => ((info = { ...info, dataDir: path }), delay({ ...info })),
  setGoogleClient: async (clientId) => ((info = { ...info, googleClientId: clientId, googleOwnClient: !!clientId, hasGoogleClient: !!clientId || info.googleBuiltin }), delay({ ...info })),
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
  googleReauthAccount: () => delay({ ...info }, 600),
  googleAccountStatus: async () =>
    delay(
      info.accounts.map((a, i) =>
        i === 1
          ? { email: a.email, ok: false, kind: "expired", message: L("登录已过期或已被撤销，请重新登录。", "The sign-in expired or was revoked. Sign in again.", "ログインの有効期限が切れたか取り消されました。もう一度ログインしてください。"), ownClient: false }
          : { email: a.email, ok: true, kind: "", message: "", ownClient: false },
      ),
      400,
    ),
  googleRemoveAccount: async (email) => ((info = { ...info, accounts: info.accounts.filter((a) => a.email !== email) }), delay({ ...info })),
  // 1.5 shared Drive folder: a pretend Drive (lib/drive.ts); allowing Drive adds the permission to the sample account.
  ...makeDriveMock({
    text: L,
    nameOf: (account) => info.accounts.find((a) => a.email === account)?.name || account,
    grant: (account) => {
      info = { ...info, accounts: info.accounts.map((a) => (a.email === account ? { ...a, scopes: [...new Set([...(a.scopes ?? []), DRIVE_SCOPE])] } : a)) };
      return { ...info };
    },
  }),
  calendarList: () => delay(calendars.map((c) => ({ ...c, hidden: info.hiddenCalendars.includes(`${c.account}|${c.id}`) }))),
  calendarEvents: (timeMin, timeMax) =>
    delay(
      [...events.filter((e) => !e.recurrence?.length), ...events.filter((e) => e.recurrence?.length).flatMap((e) => expandSeries(e, new Date(timeMax)))].filter(
        (e) =>
          !info.hiddenCalendars.includes(`${e.account}|${e.calendarId}`) &&
          new Date(e.end.length === 10 ? e.end + "T00:00" : e.end) > new Date(timeMin) &&
          new Date(e.start.length === 10 ? e.start + "T00:00" : e.start) < new Date(timeMax),
      ),
    ),
  calendarPatchEvent: async (input) => {
    events = events.map((e) =>
      e.id === input.eventId && e.calendarId === input.calendarId
        ? { ...e, ...(input.title ? { title: input.title } : {}), ...(input.start ? { start: input.start } : {}), ...(input.end ? { end: input.end } : {}), ...(input.description ? { description: input.description } : {}) }
        : e,
    );
    return delay(undefined);
  },
  calendarDeleteEvent: async (_account, calendarId, eventId) => {
    // An instance of a repeating event: "eventId_<date>" (as Google does); the series: its own id.
    const [base, inst] = eventId.split("_");
    if (inst) events = events.map((e) => (e.id === base && e.calendarId === calendarId ? { ...e, exdates: [...(e.exdates ?? []), inst] } : e));
    else events = events.filter((e) => !((e.id === eventId || e.recurringEventId === eventId) && e.calendarId === calendarId));
    return delay(undefined);
  },
  calendarCreateCalendar: async (account, summary) => {
    const id = `cal-${Math.random().toString(36).slice(2, 8)}`;
    calendars.push({ account, id, summary, color: "#e87ba4", primary: false, accessRole: "owner", hidden: false });
    return delay(id);
  },
  calendarCreateEvent: async (input) => {
    const cal = calendars.find((c) => c.id === input.calendarId);
    const ev: MockEvent = { ...input, id: Math.random().toString(36).slice(2, 10), color: cal?.color ?? "#4f7cff" };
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
  libraryBulkUpdate: async (ids, patch) => {
    papers = papers.map((p) => {
      if (!ids.includes(p.id)) return p;
      let cols = p.collections.filter((c) => !(patch.removeCollections ?? []).includes(c));
      for (const c of patch.addCollections ?? []) if (!cols.includes(c)) cols = [...cols, c];
      return { ...p, collections: cols, favorite: patch.favorite ?? p.favorite, status: patch.status ?? p.status, updatedAt: new Date().toISOString() };
    });
    return delay(papers.filter((p) => ids.includes(p.id)));
  },
  libraryDelete: async (id) => void (papers = papers.filter((p) => p.id !== id)),
  paperAttachPdf: async (id) => {
    papers = papers.map((p) => (p.id === id ? { ...p, pdf: "paper.pdf" } : p));
    return delay(papers.find((p) => p.id === id)!);
  },
  paperFetchArxivPdf: async (id) => {
    papers = papers.map((p) => (p.id === id ? { ...p, pdf: "paper.pdf" } : p));
    return delay(papers.find((p) => p.id === id)!, 600);
  },
  paperPdf: async () => delay(samplePdf()),
  paperPdfPath: async (id) => `/Users/demo/Kero-Data/library/${id}/paper.pdf`,
  paperAnnotationsRead: (id) => delay(annotations.get(id) ?? '{"highlights":[]}'),
  paperAnnotationsWrite: async (id, content) => void annotations.set(id, content),
  paperNotesRead: (id) => delay(notes.get(id) ?? null),
  paperNotesWrite: async (id, content) => void notes.set(id, content),
  collectionsRead: () => delay(collections),
  collectionsWrite: async (content) => void (collections = content),
  lookupMetadata: async (query) =>
    delay(blankPaper({ title: "Attention Is All You Need", authors: ["Ashish Vaswani", "Noam Shazeer"], year: 2017, venue: "NeurIPS", doi: query }), 400),

  gmailList: async (input) => {
    // Preview: one Google Scholar alert for the paper radar.
    if (input.query.includes("scholaralerts-noreply@google.com"))
      return delay({ threads: [{ account: info.accounts[0].email, id: scholarAlertThread.id, subject: "Google Scholar Alert", from: "Google Scholar Alerts", fromEmail: "scholaralerts-noreply@google.com", snippet: "", date: Date.now() - 3600e3, unread: true, starred: false, count: 1, labels: ["INBOX"], hasAttachment: false }], nextPageTokens: {}, errors: [] }, 300);
    let list = threads.filter((t) => (input.accounts.length ? input.accounts.includes(t.account) : true));
    if (input.label) list = list.filter((t) => t.labels.includes(input.label!));
    if (input.query) list = list.filter((t) => (t.subject + t.snippet + t.from).toLowerCase().includes(input.query.toLowerCase()));
    return delay({ threads: list, nextPageTokens: {}, errors: [] }, 300);
  },
  gmailUnreadCounts: async () =>
    delay(Object.fromEntries(info.accounts.map((a) => [a.email, threads.filter((t) => t.account === a.email && t.unread).length]))),
  gmailThread: async (_a, id) =>
    id === scholarAlertThread.id
      ? delay([{ ...mailMessages.t2[0], id: "sa1", threadId: id, from: "Google Scholar Alerts", fromEmail: "scholaralerts-noreply@google.com", subject: "Google Scholar Alert", html: scholarAlertThread.html, text: null, attachments: [] }], 200)
      : delay(mailMessages[id] ?? [{ ...mailMessages.t2[0], id: "x", threadId: id, html: null, text: threads.find((t) => t.id === id)?.snippet ?? "", attachments: [] }], 200),
  gmailModify: async (_a, id, add, remove) => {
    threads = threads.map((t) => (t.id === id ? { ...t, labels: [...t.labels.filter((l) => !remove.includes(l)), ...add],
      unread: add.includes("UNREAD") ? true : remove.includes("UNREAD") ? false : t.unread,
      starred: add.includes("STARRED") ? true : remove.includes("STARRED") ? false : t.starred } : t));
  },
  gmailTrash: async (_a, id) => void (threads = threads.filter((t) => t.id !== id)),
  gmailSend: async () => delay(undefined, 300),
  gmailSignature: async () => delay("<div>Mingshan He<br>PhD student, Intelligent Robotics Lab<br>Example University</div>", 300),
  gmailSaveAttachment: async () => {},
  gmailAttachmentToAsset: async (_a, _m, _id, _dir, filename) => delay(`assets/${filename}`, 200),

  recordsList: async (dir) => delay([...(records.get(dir) ?? [])]),
  recordSave: async (dir, record) => {
    const list = records.get(dir) ?? [];
    records.set(dir, [...list.filter((r) => r.id !== record.id), record]);
  },
  recordDelete: async (dir, id) => void records.set(dir, (records.get(dir) ?? []).filter((r) => r.id !== id)),
  recordPatch: async (dir, id, patch) => {
    const list = records.get(dir) ?? [];
    const r = list.find((x) => x.id === id);
    if (!r) throw new Error(`找不到 ${dir}/${id}`);
    const meta: Record<string, unknown> = { ...r.meta };
    for (const [k, v] of Object.entries(patch)) {
      const dot = k.indexOf(".");
      if (dot > 0) {
        const a = k.slice(0, dot);
        const obj = { ...((meta[a] as Record<string, unknown>) ?? {}) };
        if (v === null) delete obj[k.slice(dot + 1)];
        else obj[k.slice(dot + 1)] = v;
        meta[a] = obj;
      } else if (v === null) delete meta[k];
      else meta[k] = v;
    }
    meta.updatedAt = new Date().toISOString();
    records.set(dir, list.map((x) => (x.id === id ? { ...x, meta } : x)));
  },
  overview: async () =>
    delay(
      projects
        .filter((p) => !p.archived)
        .flatMap((p) => [
          ...(records.get(`projects/${p.id}/cards`) ?? []).map((r) => ({ project: p.id, dir: "cards" as const, id: r.id, meta: r.meta })),
          ...(records.get(`projects/${p.id}/pages`) ?? []).filter((r) => r.meta.type === "experiment").map((r) => ({ project: p.id, dir: "pages" as const, id: r.id, meta: r.meta })),
        ]),
    ),
  projectsList: async () => delay([...projects]),
  projectSave: async (p) => void (projects = [...projects.filter((x) => x.id !== p.id), p]),
  projectDelete: async (id) => void (projects = projects.filter((x) => x.id !== id)),
  projectNotesRead: async (id) => delay(projectNotes[id] ?? ""),
  assetWrite: async (_dir, name) => delay(`assets/${name}`),
  libraryPdfFetch: async () => delay(true),
  pluginSaveFiles: async (id, files) => {
    for (const f of files) mockPluginFiles[`${id}/${f.path}`] = f.content;
    const manifest: unknown = JSON.parse(files.find((f) => f.path === "kero-plugin.json")?.content ?? "{}");
    const prev = mockPlugins.find((p) => p.id === id);
    const next: PluginInfo = { id, source: "installed", path: `plugins/${id}`, manifest, enabled: true, granted: prev?.granted ?? [], sha256: "", repo: "", installedAt: prev?.installedAt ?? new Date().toISOString() };
    mockPlugins = [...mockPlugins.filter((p) => p.id !== id), next];
  },
  shareFile: async () => delay(undefined),
  shareText: async () => delay(undefined),
  fileReadBase64: async () => "",
  paperBacklinks: async () => delay([]),
  graphData: async () => {
    const nodes: KNode[] = [];
    const edges: KEdge[] = [];
    for (const p of papers)
      nodes.push({ id: `paper:${p.id}`, kind: "paper", info: { title: p.title, created: p.addedAt, tags: p.tags, authors: p.authors, collections: p.collections, status: p.status, year: p.year } });
    for (const pr of projects) {
      nodes.push({ id: `project:${pr.id}`, kind: "project", info: { title: pr.name, created: pr.createdAt, group: pr.id, color: pr.color } });
      for (const pid of pr.papers ?? []) edges.push({ s: `project:${pr.id}`, t: `paper:${pid}`, kind: "paper" });
    }
    for (const [date, text] of journal) {
      nodes.push({ id: `journal:${date}`, kind: "journal", info: { title: date, created: date } });
      for (const m of text.matchAll(/kero:\/\/paper\/([\w-]+)/g)) edges.push({ s: `journal:${date}`, t: `paper:${m[1]}`, kind: "link" });
    }
    for (const [dir, list] of records) {
      const m = dir.match(/^projects\/([^/]+)\/(cards|pages)$/);
      if (!m) continue;
      for (const r of list) {
        const kind = m[2] === "cards" ? "card" : "page";
        const id = `${kind}:${m[1]}/${r.id}`;
        nodes.push({ id, kind, info: { title: String(r.meta.title ?? r.id), created: String(r.meta.createdAt ?? ""), group: m[1] } });
        edges.push({ s: id, t: `project:${m[1]}`, kind: "project" });
        for (const pp of (r.meta.papers as string[] | undefined) ?? []) edges.push({ s: id, t: `paper:${pp}`, kind: "paper" });
      }
    }
    // A few links between the sample papers so the preview has some structure.
    for (let i = 1; i < papers.length; i++) edges.push({ s: `paper:${papers[i].id}`, t: `paper:${papers[i - 1].id}`, kind: "link" });
    const ids = new Set(nodes.map((n) => n.id));
    return delay({ nodes, edges: edges.filter((e) => ids.has(e.s) && ids.has(e.t)) });
  },
  graphMentions: async () => delay([]),
  graphLinkMention: async () => delay(false),
  assetImport: async (_dir, path) => delay(`assets/${path.split(/[\\/]/).pop() ?? "file"}`),
  assetImportImage: async (_dir, path) => delay(`assets/${path.split(/[\\/]/).pop() ?? "image.png"}`),
  assetWriteImage: async (_dir, name) => delay(`assets/${name}`),
  fileImport: async (_dir, path) => delay([path.split(/[\\/]/).pop() ?? "file.pdf", 2_400_000] as [string, number]),
  assetBytes: async (dir, name) => {
    const m = dir.match(/manuscripts\/[^/]+\/v(\d+)$/);
    if (m && /\.pdf$/i.test(name) && name !== "supplement.pdf") return delay(await sampleManuscript(Number(m[1]) === 1 ? 1 : 2));
    return delay(samplePdf());
  },
  assetTrash: async () => {},
  openDataFile: async (path) => void console.info("[open]", path),
  // Same allowed folders as the app (lib/dataPaths), so a missing folder shows up here too.
  dataRead: async (rel) => (checkDataPath(rel), delay(dataFiles[rel] ?? "")),
  dataWrite: async (rel, content) => (checkDataPath(rel), void (dataFiles[rel] = content)),
  dataAppend: async (rel, line) => (checkDataPath(rel), void (dataFiles[rel] = (dataFiles[rel] ?? "") + line + "\n")),
  // 1.5 report: the same file names as report.rs; the preview starts without a report.
  reportRead: async (pid, name) => (checkReportFile(name), delay(reportFiles[`${pid}/${name}`] ?? "")),
  reportWrite: async (pid, name, content) => (checkReportFile(name), void (reportFiles[`${pid}/${name}`] = content)),
  reportDelete: async (pid, name) => (checkReportFile(name), void delete reportFiles[`${pid}/${name}`]),
  moduleDataSize: async () => delay({ files: 12, bytes: 48_000 }),
  moduleDeleteData: async (module) => {
    const item = { id: `module-${module}-${Date.now()}`, module, at: new Date().toISOString(), files: 12, bytes: 48_000, dirs: [module] };
    mockTrash.unshift(item);
    return delay(item);
  },
  moduleTrashList: async () => delay([...mockTrash]),
  pluginsList: async () => delay(mockPlugins.map((p) => ({ ...p }))),
  pluginFile: async (id, path) => {
    const f = mockPluginFiles[`${id}/${path}`];
    if (f === undefined) throw new Error(`找不到插件文件：${path}`);
    return delay(f);
  },
  pluginInstallFile: async () => {
    throw new Error("预览里不能安装插件");
  },
  pluginUninstall: async (id) => void (mockPlugins = mockPlugins.filter((p) => p.id !== id)),
  pluginSetState: async (id, enabled, granted) => void (mockPlugins = mockPlugins.map((p) => (p.id === id ? { ...p, enabled, granted } : p))),
  pluginStorageRead: async (id) => delay(mockPluginStore[id] ?? ""),
  pluginStorageWrite: async (id, content) => void (mockPluginStore[id] = content),
  pluginFetch: async () => {
    throw new Error("预览里不能联网");
  },
  pluginSecretGet: async () => null,
  pluginSecretSet: async () => {},
  pluginDevAdd: async () => {
    throw new Error("预览里不能加载文件夹");
  },
  pluginDevRemove: async (path) => void (mockPlugins = mockPlugins.filter((p) => p.path !== path)),
  onPluginDevChanged: async () => () => {},
  pickZip: async () => null,
  pluginIndexFetch: async () =>
    delay(
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        plugins: [
          { id: "github-activity", repo: "Kero-Agent/kero-github-activity", kind: "code", name: { zh: "GitHub 动态", en: "GitHub activity" }, description: { zh: "项目绑定仓库的最近提交。", en: "Recent commits of each project's repository." }, author: "Kero-Agent", tags: ["github"], version: "1.0.0", tag: "v1.0.0", minKero: "1.1.0", permissions: ["read:projects", "network"], network: ["api.github.com"], url: "https://github.com/Kero-Agent/kero-github-activity/releases/download/v1.0.0/plugin.zip", sha256: "0".repeat(64), size: 9000, downloads: 12, publishedAt: "2026-11-18T00:00:00Z" },
          { id: "pets-ocean", repo: "Kero-Agent/kero-pets-ocean", kind: "pet-pack", name: { zh: "海洋宠物", en: "Ocean pets" }, description: { zh: "三只原创的海洋小伙伴。", en: "Three original sea friends." }, author: "Kero-Agent", tags: ["pets"], version: "1.0.0", tag: "v1.0.0", minKero: "1.1.0", permissions: [], network: [], url: "https://github.com/Kero-Agent/kero-pets-ocean/releases/download/v1.0.0/plugin.zip", sha256: "0".repeat(64), size: 6000, downloads: 30, publishedAt: "2026-11-18T00:00:00Z" },
          { id: "forest-theme", repo: "Kero-Agent/kero-theme-pack", kind: "theme", name: { zh: "森林", en: "Forest" }, description: { zh: "低饱和的森林绿。", en: "Soft forest greens." }, author: "Kero-Agent", tags: ["theme"], version: "1.1.0", tag: "v1.1.0", minKero: "1.1.0", permissions: [], network: [], url: "https://github.com/Kero-Agent/kero-theme-pack/releases/download/v1.1.0/plugin.zip", sha256: "0".repeat(64), size: 2000, downloads: 51, publishedAt: "2026-11-18T00:00:00Z" },
        ],
        blocked: [],
        blockedVersions: [],
      }),
    ),
  pluginInstallGithub: async () => {
    throw new Error("预览里不能下载插件");
  },
  pluginScaffold: async () => {},
  pluginHeartbeat: async () => {},
  pluginTakeSafeFlag: async () => false,
  petSay: async (text) => void console.info("[pet]", text),
  onPetSay: async () => () => {},
  ...makeRadarMock(),
  radarSetConfig: async (input) => {
    info = { ...info, radar: { own: input.own, provider: input.provider, baseUrl: input.baseUrl, scoreModel: input.scoreModel, reportModel: input.reportModel, embedModel: input.embedModel, hasKey: input.apiKey === "" ? false : input.apiKey ? true : info.radar.hasKey } };
    return delay({ ...info });
  },
  ...makeSocialMock(() => {
    for (const k of Object.keys(dataFiles)) if (k.startsWith("social/")) delete dataFiles[k];
  }),
  moduleRestore: async (id) => {
    const i = mockTrash.findIndex((x) => x.id === id);
    if (i < 0) throw new Error(`找不到备份：${id}`);
    return delay(mockTrash.splice(i, 1)[0]);
  },
  cacheRead: async (name) => delay(dataFiles[`cache:${name}`] ?? ""),
  cacheWrite: async (name, content) => void (dataFiles[`cache:${name}`] = content),
  confDeadlinesFetch: async () => {
    // Preview: a few sample entries in ccf-deadlines' shape (dates are examples).
    const c = (title: string, description: string, dblp: string, ccf: string, core: string, year: number, tz: string, date: string, place: string, timeline: Record<string, string>[]) => ({
      title,
      description,
      sub: "AI",
      dblp,
      rank: { ccf, core },
      confs: [{ year, id: `${dblp}${year}`, link: `https://example.org/${dblp}${year}`, timezone: tz, date, place, timeline }],
    });
    return delay(
      JSON.stringify([
        c("ICRA", "IEEE International Conference on Robotics and Automation", "icra", "B", "A*", 2027, "UTC-8", "May 24-28, 2027", "Seoul, South Korea", [{ deadline: "2026-09-16 23:59:59" }]),
        c("IROS", "IEEE/RSJ International Conference on Intelligent Robots and Systems", "iros", "C", "A", 2027, "UTC-8", "October 2027", "Example City", [{ deadline: "2027-03-01 23:59:59" }]),
        c("CoRL", "Conference on Robot Learning", "corl", "N", "A", 2027, "AoE", "November 2027", "Example City", [{ abstract_deadline: "2027-05-28 23:59:59", deadline: "2027-06-04 23:59:59" }]),
        c("RSS", "Robotics: Science and Systems", "rss", "N", "A*", 2027, "AoE", "July 2027", "Example City", [{ deadline: "2027-01-31 23:59:59" }]),
        c("NeurIPS", "Conference on Neural Information Processing Systems", "nips", "A", "A*", 2027, "AoE", "December 2027", "Example City", [{ abstract_deadline: "2027-05-11 23:59:59", deadline: "2027-05-18 23:59:59" }]),
        c("ICML", "International Conference on Machine Learning", "icml", "A", "A*", 2027, "AoE", "July 2027", "Example City", [{ deadline: "2027-01-29 23:59:59" }]),
      ]),
      300,
    );
  },
  researchFetch: async (url) => {
    // Preview: the paper radar's made-up arXiv day, journals and venues.
    const radar = radarFetch(url);
    if (radar !== null) return delay(radar, url.includes("arxiv") ? 700 : 300);
    // Preview: a made-up author for the academic homepage.
    if (url.startsWith("https://api.openalex.org/authors") || url.startsWith("https://api.openalex.org/works")) return delay(JSON.stringify(mockOpenAlex(url)), 300);
    // Preview: a few made-up OpenAlex answers so the venue metrics can be tried.
    if (url.startsWith("https://api.openalex.org/sources")) {
      const q = decodeURIComponent(/search=([^&]*)/.exec(url)?.[1] ?? /issn:([^?]*)/.exec(url)?.[1] ?? "").toLowerCase();
      const hits = MOCK_SOURCES.filter((x) => x.keys.some((k) => q.includes(k) || k.includes(q))).map((x) => x.src);
      return delay(JSON.stringify(url.includes("/issn:") ? hits[0] ?? {} : { results: hits }), 250);
    }
    throw "（预览模式）不能联网获取";
  },
  notify: async (title, body) => void console.info("[notify]", title, body),
  trayStatus: async () => {},
  audioList: async () => delay([]),
  focusSoundsDir: async () => "",
  focusSoundCached: async () => "",
  focusSoundImport: async (path) => delay(path.split(/[\\/]/).pop() ?? "sound.mp3"),
  onQuickCapture: async () => () => {},
  fileUrl: (path) => path,
  pickImages: async () => [],
  projectNotesWrite: async (id, content) => void (projectNotes[id] = content),
  submissionFiles: async (id) => delay(id === "s-ral" ? [{ name: "manuscript_v2.pdf", size: 2400000, modified: new Date().toISOString() }, { name: "response_letter.docx", size: 38000, modified: new Date(now - 86400e3).toISOString() }] : []),
  submissionAttach: async () => {},
  submissionOpenFile: async () => {},
  manuscriptInspect: async (paths) =>
    delay(
      paths.map((path, i) => {
        const name = path.split(/[\\/]/).pop() ?? path;
        const ext = name.includes(".") ? (name.split(".").pop() ?? "").toLowerCase() : "";
        const isDir = !ext;
        const kind = isDir ? "folder" : ext === "pdf" ? "pdf" : ext === "zip" || ext === "tex" ? "source" : ["docx", "doc"].includes(ext) ? "word" : "other";
        return { path, name, isDir, size: isDir ? 186_000 : 240_000 + i * 1000, files: isDir ? 14 : 1, sha256: isDir ? "" : `mock-${name}`, kind, modified: Date.now() - 60_000 } as const;
      }),
      250,
    ),
  manuscriptImport: async (_pid, _mid, _v, items) =>
    delay(
      items.map((it) => {
        const name = it.path.split(/[\\/]/).pop() ?? "file";
        const dir = !name.includes(".");
        return { name: dir ? `${name}.zip` : name, size: dir ? 52_000 : 240_000, sha256: `mock-${name}-${Date.now()}`, kind: it.kind, files: dir ? 14 : 1 };
      }),
      400,
    ),
  manuscriptImportGithub: async (_pid, _mid, _v, repo) => delay({ name: `${repo.split("/")[1] ?? "repo"}-4e5f6a7.zip`, size: 61_000, sha256: "mock-gh", kind: "source", files: 0 }, 400),
  manuscriptVersionDelete: async () => {},
  manuscriptDiskUsage: async () => delay(1_354_000),
  manuscriptZipList: async (_pid, _mid, v) =>
    delay([
      { path: "main.tex", size: SAMPLE_TEX(v).length, crc: v },
      { path: "refs.bib", size: 2100, crc: 7 },
      { path: "figures/success.pdf", size: 18_000, crc: v === 1 ? 11 : 12 },
      ...(v >= 2 ? [{ path: "figures/data-size.pdf", size: 16_000, crc: 13 }] : []),
      { path: "figures/displacement.pdf", size: 21_000, crc: 14 },
    ]),
  manuscriptZipRead: async (_pid, _mid, v, _name, entry) => delay(new TextEncoder().encode(entry.endsWith(".tex") ? SAMPLE_TEX(v) : "% sample").buffer as ArrayBuffer),
  manuscriptSourceTexts: async (_pid, _mid, v) =>
    delay([
      { path: "main.tex", text: SAMPLE_TEX(v) },
      { path: "refs.bib", text: "@article{a, title={Slip detection}}\n@article{b, title={Shear sensing}}\n" },
    ]),
  // ?connector=none in the preview: no extension has connected yet.
  connectorStatus: async () =>
    delay(
      /connector=none/.test(location.search)
        ? { port: 23120, lastOrigin: "", lastClient: "", lastVersion: "", lastAt: "" }
        : { port: 23120, lastOrigin: "chrome-extension://abcdefghijklmnopabcdefghijklmnop", lastClient: "chrome", lastVersion: "", lastAt: new Date(Date.now() - 3600e3).toISOString() },
    ),
  connectorExportExtension: async (dir) => delay(`${dir}/Kero-Connector`, 300),
  connectorExtensionVersion: async () => "1.1.0",
  onConnectorImported: async () => () => {},
  manuscriptPathStatus: async (paths) => delay(paths.map((path) => ({ path, exists: true, isDir: !/\.[a-z0-9]+$/i.test(path), modified: Date.now() - 5 * 60_000, size: 240_000 }))),
  submissionRemoveFile: async () => {},
  aiSetConfig: async (input) => {
    info = {
      ...info,
      ai: {
        ...info.ai,
        provider: input.provider,
        baseUrl: input.baseUrl,
        model: input.model,
        petModel: input.petModel,
        avatarModel: input.avatarModel,
        allowGoogle: input.allowGoogle,
        autoBrief: input.autoBrief,
        hasKey: input.apiKey === "" ? false : input.apiKey ? true : info.ai.hasKey,
      },
    };
    return delay({ ...info });
  },
  aiModels: async () => delay(["gpt-5", "gpt-5-mini", "gpt-5-nano"], 300),
  aiChat: async (input) => {
    if (input.tools) {
      await delay(null, 300);
      aiToolListeners.forEach((l) => l({ id: input.requestId, name: "search_kero", args: { query: "实验" } }));
      await delay(null, 400);
      aiToolListeners.forEach((l) => l({ id: input.requestId, name: "list_tasks", args: {} }));
    }
    const answer = mockAnswer(input);
    for (let i = 0; i < answer.length; i += 6) {
      if (cancelled.has(input.requestId)) break;
      await delay(null, 25);
      aiStreamListeners.forEach((l) => l({ id: input.requestId, delta: answer.slice(i, i + 6) }));
    }
    return answer;
  },
  aiCancel: async (id) => void cancelled.add(id),
  onAiStream: async (cb) => (aiStreamListeners.add(cb), () => void aiStreamListeners.delete(cb)),
  onAiTool: async (cb) => (aiToolListeners.add(cb), () => void aiToolListeners.delete(cb)),
  onAiStop: async () => () => {},
  briefData: async (date) =>
    delay({
      date,
      // Like Google: everything that overlaps the day (events over several days too).
      events: events.filter((e) => {
        const d0 = new Date(date + "T00:00").getTime();
        const d1 = d0 + 86400e3;
        const s = new Date(e.start.length === 10 ? e.start + "T00:00" : e.start).getTime();
        const en = new Date(e.end.length === 10 ? e.end + "T00:00" : e.end).getTime();
        return s < d1 && en > d0;
      }),
      eventsError: null,
      unread: threads.filter((t) => t.unread),
      tasksOverdue: [],
      tasksDue: [{ projectId: "pr-grasp", project: L("抓取稳定性研究", "Stable grasping", "把持安定性の研究"), id: "c-2", title: L("写 Related Work", "Write Related Work", "Related Work を書く"), column: L("待办", "To do", "未着手"), done: false, inProgress: false,
        due: new Date(now + 4 * 86400e3).toISOString().slice(0, 10), labels: [L("论文", "paper", "論文")], updatedAt: "" }],
      tasksDoing: [{ projectId: "pr-grasp", project: L("抓取稳定性研究", "Stable grasping", "把持安定性の研究"), id: "c-1", title: L("整理 baseline 实验数据", "Clean up baseline experiment data", "baseline 実験データの整理"), column: L("进行中", "Doing", "進行中"), done: false, inProgress: true, due: "", labels: [L("实验", "experiment", "実験")], updatedAt: "" }],
      submissions: [{ id: "s-ral", title: "Sensor-Based Spatial Intelligence for Soft Robots", venue: "IEEE RA-L", status: "major_revision",
        deadline: new Date(now + 9 * 86400e3).toISOString().slice(0, 10), openReviews: 1, totalReviews: 2 },
        { id: "s-iros", title: "Learning Diverse and Stable Grasps", venue: "IROS 2027", status: "under_review", deadline: "", openReviews: 0, totalReviews: 0 }],
      reading: papers.filter((p) => p.status === "reading"),
      yesterdayPlan: L("明日计划\n- [ ] 和导师讨论实验设计\n- [x] 更新周报", "Plan for tomorrow\n- [ ] Discuss the experiment design with my advisor\n- [x] Update the weekly report", "明日の予定\n- [ ] 指導教員と実験設計を相談\n- [x] 週報を更新"),
      journalToday: journal.has(date),
    }, 300),
  briefRead: async () => delay(null),
  briefWrite: async () => {},
  githubLogin: async () => {
    info = { ...info, github: { ...info.github, connected: true, login: "MingshanHe", avatar: "" } };
    return delay({ ...info }, 900);
  },
  githubFindDataRepo: async () => delay(mockRepos.find((r) => r.private) ?? null, 700),
  githubDeviceStart: async (clientId) => {
    info = { ...info, github: { ...info.github, clientId } };
    return delay({ deviceCode: "dev", userCode: "WDJB-MJHT", verificationUri: "https://github.com/login/device", expiresIn: 900, interval: 1 }, 400);
  },
  githubDeviceOpen: async () => {},
  githubDevicePoll: async () => {
    mockPolls += 1;
    if (mockPolls < 3) return delay({ status: "pending" as const });
    info = { ...info, github: { ...info.github, connected: true, login: "MingshanHe", avatar: "" } };
    return delay({ status: "ok" as const, info: { ...info } });
  },
  githubSetToken: async () => {
    info = { ...info, github: { ...info.github, connected: true, login: "MingshanHe", avatar: "" } };
    return delay({ ...info }, 400);
  },
  githubDisconnect: async () => {
    info = { ...info, github: { ...info.github, connected: false, login: "", avatar: "", repo: "", branch: "" } };
    setSync({ state: "off" });
    return delay({ ...info });
  },
  githubRepos: async () => delay([...mockRepos], 300),
  githubConnected: async () => delay(info.github.connected),
  githubGet: async (path) => {
    const now = Date.now();
    const iso = (h: number) => new Date(now - h * 3600e3).toISOString();
    if (/\/commits/.test(path))
      return delay(
        [
          ["Add grasp stability metric", 3],
          ["Fix contact sampling at table edge", 20],
          ["Ablation: friction cone 4 vs 8 edges", 46],
          ["Train baseline on 3 seeds", 70],
          ["Initial simulator setup", 200],
        ].map(([m, h], i) => ({
          sha: `${(i + 10).toString(16)}f3c9a1b2d4e5f60718293a4b5c6d7e8f9a0b1c2`.slice(0, 40),
          html_url: "https://github.com/demo/grasp-lab/commit/abc",
          commit: { message: m, author: { name: "Mingshan", date: iso(h as number) } },
          author: { login: "mingshan" },
        })),
      );
    if (/\/issues/.test(path)) return delay([{ number: 12, title: "Contact points drift after 10k steps", html_url: "https://github.com/demo/grasp-lab/issues/12", user: { login: "taro" }, created_at: iso(30), comments: 3, labels: [{ name: "bug", color: "d73a4a" }] }]);
    if (/\/pulls/.test(path)) return delay([{ number: 14, title: "Domain randomization for object mass", html_url: "https://github.com/demo/grasp-lab/pull/14", user: { login: "mingshan" }, created_at: iso(8), draft: false }]);
    if (/\/releases/.test(path)) return delay([]);
    if (/\/readme/.test(path)) return delay({ content: btoa("# grasp-lab\n\nSimulation and training code for stable grasping.\n"), encoding: "base64" });
    return delay({ full_name: "demo/grasp-lab", description: "Simulation and training code for stable grasping", private: true, default_branch: "main", stargazers_count: 3, forks_count: 0, open_issues_count: 2, html_url: "https://github.com/demo/grasp-lab", language: "Python", pushed_at: iso(3) });
  },
  githubCreateRepo: async (name) => {
    const r: RepoInfo = { fullName: `MingshanHe/${name}`, private: true, defaultBranch: "main", htmlUrl: `https://github.com/MingshanHe/${name}`, size: 0, canPush: true, updatedAt: new Date().toISOString() };
    mockRepos.unshift(r);
    return delay(r, 400);
  },
  githubConfigure: async (input) => {
    info = { ...info, github: { ...info.github, repo: input.repo, branch: input.repo ? "main" : "", autoSync: input.autoSync, intervalMin: input.intervalMin, syncPdfs: input.syncPdfs, deviceName: input.deviceName } };
    setSync(input.repo ? { state: "idle", lastSync: null } : { state: "off" });
    return delay({ ...info });
  },
  cloudConnect: async (provider) => {
    await delay(null, 900);
    info = {
      ...info,
      cloud: { ...info.cloud, provider, connected: true, accountProvider: provider, account: provider === "dropbox" ? "Mingshan He <mingshan.demo@gmail.com>" : "Mingshan He <mingshan@outlook.com>" },
    };
    setSync({ state: "idle", lastSync: null });
    return { ...info };
  },
  cloudDisconnect: async () => {
    info = { ...info, cloud: { ...info.cloud, connected: false, account: "", accountProvider: "" } };
    setSync({ state: "off" });
    return delay({ ...info });
  },
  syncSettings: async (input) => {
    info = {
      ...info,
      cloud: { ...info.cloud, provider: input.provider, folder: input.folder || "Kero Data" },
      github: { ...info.github, autoSync: input.autoSync, intervalMin: input.intervalMin, syncPdfs: input.syncPdfs, deviceName: input.deviceName },
    };
    const on = input.provider === "github" ? !!info.github.repo : info.cloud.connected && info.cloud.accountProvider === input.provider;
    setSync(on ? { state: "idle", lastSync: null } : { state: "off" });
    return delay({ ...info });
  },
  cloudWebUrl: async () => delay("https://www.dropbox.com/home/Apps"),
  widgetSetEnabled: async (enabled) => {
    info = { ...info, widget: { ...info.widget, enabled } };
    return delay({ ...info });
  },
  widgetConfigure: async (input) => {
    info = { ...info, widget: { ...info.widget, ...input, level: input.level as "bottom", effect: input.effect as "blur" } };
    widgetConfigListeners.forEach((l) => l());
    return delay({ ...info });
  },
  widgetSaveLayout: async (layout) => void (info = { ...info, widget: { ...info.widget, layout } }),
  widgetSaveBounds: async () => {},
  widgetEdit: async (edit) => widgetEditListeners.forEach((l) => l(edit)),
  widgetOpenMain: async (target) => console.info("[mock] open main", target),
  petConfigure: async (input) => {
    info = { ...info, pet: { ...info.pet, ...input } };
    return delay({ ...info });
  },
  petSavePosition: async () => {},
  petHideFor: async () => {},
  petHitRects: async () => {},
  petActivity: async () =>
    delay([
      { key: `journal:${new Date().toISOString().slice(0, 10)}`, kind: "journal" as const, label: new Date().toISOString().slice(0, 10), at: new Date().toISOString() },
      { key: "focus:mock-1", kind: "focus" as const, label: L("整理实验数据", "Clean up experiment data", "実験データの整理"), minutes: 50, at: new Date().toISOString() },
    ]),
  petNotify: async () => void window.dispatchEvent(new Event("kero:pet-changed")),
  onPetChanged: async (cb) => {
    window.addEventListener("kero:pet-changed", cb);
    return () => window.removeEventListener("kero:pet-changed", cb);
  },
  onPetConfig: async () => () => {},
  journalAppend: async (date, text) => {
    journal.set(date, `${journal.get(date) ?? `# ${date}\n`}\n${text}\n`);
  },
  taskSetDone: async () => delay(undefined, 150),
  onWidgetEdit: async (cb) => (widgetEditListeners.add(cb), () => void widgetEditListeners.delete(cb)),
  onWidgetConfig: async (cb) => (widgetConfigListeners.add(cb), () => void widgetConfigListeners.delete(cb)),
  onNavigate: async () => () => {},
  onWindowBounds: async () => () => {},
  windowStartResize: async () => {},
  licenseActivate: async (key) => {
    if (key.trim().length < 8) throw "请粘贴完整的许可证";
    if (info.license.beta) {
      if (!/^KERO-/i.test(key.trim())) throw "许可证无效，请检查是否完整粘贴。";
      info = { ...info, license: { ...info.license, state: "active", pro: true, locked: false, notice: "", name: "Mingshan", email: "", product: "Kero Beta",
        keyHint: `${key.trim().slice(0, 4)}…${key.trim().slice(-4)}`, activationLimit: 1, activationUsage: 1, deviceName: "Kero · MacBook-Pro", lastValidated: new Date().toISOString() } };
      return delay({ ...info }, 600);
    }
    info = { ...info, license: { ...info.license, state: "active", pro: true, email: "mingshan.demo@gmail.com", name: "Mingshan He", product: "Kero · 3 devices",
      keyHint: `${key.slice(0, 4)}…${key.slice(-4)}`, activationLimit: 3, activationUsage: 2, deviceName: "Kero · MacBook-Pro", lastValidated: new Date().toISOString() } };
    return delay({ ...info }, 600);
  },
  licenseActivateGoogle: async (email) => {
    // Preview: ?nolicense=1 shows what an account without a license sees.
    if (typeof location !== "undefined" && /[?&]nolicense=1/.test(location.search)) return delay({ status: "no_license" as const, info: { ...info } }, 500);
    info = { ...info, license: { ...info.license, state: "active", pro: true, locked: false, notice: "", name: "Mingshan", email, product: "Kero Beta",
      keyHint: "KERO…7Q2M", activationLimit: 1, activationUsage: 1, deviceName: "Kero · iPhone", lastValidated: new Date().toISOString() } };
    return delay({ status: "ok" as const, info: { ...info } }, 500);
  },
  licenseRefresh: async () => delay({ ...info, license: { ...info.license, lastValidated: new Date().toISOString() } }, 400),
  onLicenseChanged: async () => () => {},
  storeProduct: async () =>
    delay({ available: true, price: "US$3.99", name: "Kero Pro", periodValue: 1, periodUnit: "month" as const, trialValue: info.license.apple ? 0 : 7, trialUnit: "day" as const }, 300),
  storePurchase: async () => {
    const appleExpires = new Date(Date.now() + 30 * 864e5).toISOString();
    info = { ...info, license: { ...info.license, state: "active", pro: true, apple: true, appleExpires, product: info.license.product || "Kero Pro" } };
    return delay({ status: "ok" as const, error: "", info: { ...info } }, 900);
  },
  storeRestore: async () => delay({ ...info }, 700),
  storeManage: async () => delay({ ...info }, 700),
  licenseDeactivate: async () => {
    if (info.license.store) {
      info = { ...info, license: { ...info.license, state: info.license.apple ? "active" : "free", pro: info.license.apple, email: "", name: "", keyHint: "", deviceName: "", lastValidated: null } };
      return delay({ ...info }, 400);
    }
    info = { ...info, license: { ...info.license, state: "trial", email: "", name: "", product: "", keyHint: "", activationLimit: null, activationUsage: null, deviceName: "", lastValidated: null } };
    return delay({ ...info }, 400);
  },
  updateCheck: async () => {
    mockUpdate = { ...mockUpdate, available: true, latest: mockLatest, checkedAt: new Date().toISOString(), skipped: false };
    return delay({ ...mockUpdate }, 700);
  },
  updateStatus: async () => delay({ ...mockUpdate }),
  updateInstall: async () => {
    const total = mockLatest.mac.size;
    for (let i = 1; i <= 10; i++) {
      await delay(null, 180);
      progressListeners.forEach((cb) => cb({ downloaded: (total * i) / 10, total, phase: "download" }));
    }
    progressListeners.forEach((cb) => cb({ downloaded: total, total, phase: "install" }));
    await delay(null, 800);
    throw "（预览模式）不会真正安装";
  },
  updatePrefs: async (input) => {
    info = { ...info, update: { autoCheck: input.autoCheck, skipVersion: input.skipVersion ?? info.update.skipVersion } };
    return delay({ ...info });
  },
  onUpdateAvailable: async () => () => {},
  mailSetPrefs: async (prefs) => {
    info = { ...info, mail: prefs };
    return delay(info);
  },
  mailViewActive: async () => {},
  onMailNew: async () => () => {},
  onUpdateProgress: async (cb) => (progressListeners.add(cb), () => void progressListeners.delete(cb)),
  diagPendingCrash: async () =>
    /[?&]crash=1/.test(typeof location !== "undefined" ? location.search : "")
      ? { id: "K-20261011-2215-3fa9", kind: "exit", at: new Date().toISOString(), version: "0.7.0", summary: "", details: "Kero 0.7.0\nKind: unexpected exit" }
      : null,
  diagAckCrash: async () => {},
  diagUptime: async () => 1000,
  diagReport: async (id) => delay(`Kero 0.7.0\nOS: macos aarch64\n${id ? `\n--- crash ${id} ---\nKind: unexpected exit\n` : ""}\n--- recent log ---\n2026-10-11T22:14:02+09:00 [INFO] ai_chat ai-1 start: 3 message(s), tools=true`),
  diagLogDir: async () => "/Users/demo/Library/Logs/app.kero.desktop",
  diagLog: async (level, message) => void console.debug("[diag]", level, message),
  feedbackDiagnostics: async () =>
    delay(["Kero 0.7.0", "OS: macos aarch64", `Language: ${MOCK_LANG}`, "License: active", "Data folder set: true", "Google accounts: 1", "GitHub sync: false", "Desktop overview: false"].join("\n")),
  feedbackSend: async (input) => {
    if (!input.title.trim() && !input.body.trim()) throw "请填写标题或内容";
    await delay(null, 700);
  },
  feedbackIssueUrl: async (input) =>
    delay(`https://github.com/MingshanHe/kero-feedback/issues/new?labels=${input.kind === "bug" ? "bug" : "enhancement"}&title=${encodeURIComponent(input.title)}&body=${encodeURIComponent(input.body)}`),
  syncNow: async () => {
    // 1.5 sync safeguards: a paused sync finds the same thing again until it is answered.
    const paused = syncState.waiting ? syncState : null;
    setSync({ ...syncState, state: "syncing", phase: "checking" });
    await delay(null, 500);
    if (paused) {
      setSync({ ...paused, lastSync: paused.waiting?.reason === "empty" ? paused.lastSync : new Date().toISOString() });
      return syncState;
    }
    setSync({ ...syncState, phase: "downloading" });
    await delay(null, 600);
    setSync({ ...syncState, phase: "uploading" });
    await delay(null, 600);
    setSync({
      state: "idle",
      lastSync: new Date().toISOString(),
      report: { downloaded: 3, uploaded: 2, deletedLocal: 0, deletedRemote: 0, conflicts: [`journal/${d(0).slice(0, 4)}/${d(0).slice(5, 7)}/${d(0)} (conflict MacBook-Pro ${d(0)} 0930).md`], skipped: [], pending: 0, commit: "3f2a9c1", warning: null },
    });
    return syncState;
  },
  syncStatus: async () => delay(syncState),
  // 1.5 sync safeguards: "keep" brings the files back on the side that lost them.
  syncResolve: async (input) => {
    const keep = input.choice === "keep";
    setSync({ state: "syncing", phase: "checking", lastSync: syncState.lastSync });
    await delay(null, 900);
    setSync({
      state: "idle",
      lastSync: new Date().toISOString(),
      report: {
        downloaded: keep ? input.deleteRemote : 0,
        uploaded: keep ? input.deleteLocal : 0,
        deletedLocal: keep ? 0 : input.deleteLocal,
        deletedRemote: keep ? 0 : input.deleteRemote,
        conflicts: [],
        skipped: [],
        pending: 0,
        commit: "",
        warning: null,
      },
    });
    return syncState;
  },
  onSyncStatus: async (cb) => (syncListeners.add(cb), () => void syncListeners.delete(cb)),
  pickFiles: async () => ["/Users/demo/Downloads/manuscript_v3.pdf"],
  saveAsDialog: async (_t, name) => `/Users/demo/Downloads/${name}`,

  pickFolder: async () => "/Users/demo/Dropbox/Kero-Data",
  pickPdfs: async () => ["/Users/demo/Downloads/sample-paper.pdf"],
  saveFileDialog: async (_t, name) => `/Users/demo/Downloads/${name}`,
  saveBase64File: async () => {},
  saveTextFile: async () => {},
  onFileDrop: async () => () => {},
  confirm: async (message) => window.confirm(message),
  revealInFolder: async () => {},
  openUrl: async (url) => void window.open(url, "_blank"),
  printPage: async () => window.print(),
  onVaultChanged: async () => () => {},
  onVaultReady: async () => () => {},
};

// The browser preview only: scripts and tests can reach the pretend backend (e.g. to send a guest
// to the desktop pet page).
if (typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window)) (window as unknown as { keroPreview?: Api }).keroPreview = mockApi;
