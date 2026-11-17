// Keeps the homes in order and lists them in homes.json.
//  - A new home: its title must be "home: <the author>", and each person has one open home
//    (a second one is closed, pointing to the first). Good homes get the "home" label.
//  - A home that was closed (its owner left pet friends): all comments are deleted and the
//    issue is locked.
//  - homes.json: open homes shown in the plaza (login -> issue, name, look, room, level, badges, last seen),
//    without people in blocklist.json.
import { writeFile } from "node:fs/promises";
import { all, cardOf, gh, homeTitle, isHomeTitle, readJson, REPO } from "./lib.mjs";

const event = process.env.GITHUB_EVENT_PATH ? await readJson(process.env.GITHUB_EVENT_PATH, {}) : {};
const blocked = new Set((await readJson("blocklist.json", [])).map((x) => String(x.login ?? x).toLowerCase()));

async function checkNew(issue) {
  const login = issue.user.login;
  if (!isHomeTitle(issue.title)) return;
  if (issue.title.trim().toLowerCase() !== homeTitle(login).toLowerCase() || blocked.has(login.toLowerCase())) {
    await gh("POST", `/repos/${REPO}/issues/${issue.number}/comments`, { body: "🐾 A home's title must be `home: <your GitHub name>`. Closing this one. · 家的标题必须是 `home: <你的 GitHub 用户名>`，这条先关掉了。" });
    await gh("PATCH", `/repos/${REPO}/issues/${issue.number}`, { state: "closed", state_reason: "not_planned" });
    return;
  }
  const mine = (await all(`/repos/${REPO}/issues?creator=${encodeURIComponent(login)}&state=open`)).filter((i) => !i.pull_request && isHomeTitle(i.title) && i.number !== issue.number);
  if (mine.length) {
    await gh("POST", `/repos/${REPO}/issues/${issue.number}/comments`, { body: `🐾 You already have a home: #${mine[0].number}. · 你已经有一个家了：#${mine[0].number}。` });
    await gh("PATCH", `/repos/${REPO}/issues/${issue.number}`, { state: "closed", state_reason: "duplicate" });
    return;
  }
  await gh("POST", `/repos/${REPO}/issues/${issue.number}/labels`, { labels: ["home"] });
}

async function emptyAndLock(issue) {
  if (!isHomeTitle(issue.title)) return;
  for (const c of await all(`/repos/${REPO}/issues/${issue.number}/comments`)) await gh("DELETE", `/repos/${REPO}/issues/comments/${c.id}`).catch(() => {});
  if (!issue.locked) await gh("PUT", `/repos/${REPO}/issues/${issue.number}/lock`, { lock_reason: "resolved" }).catch(() => {});
}

if (event.action === "opened" && event.issue) await checkNew(event.issue);
if (event.action === "closed" && event.issue) await emptyAndLock(event.issue);

// The plaza's list.
const homes = {};
for (const i of await all(`/repos/${REPO}/issues?state=open&labels=home`)) {
  const login = i.user.login;
  if (i.pull_request || blocked.has(login.toLowerCase()) || i.title.trim().toLowerCase() !== homeTitle(login).toLowerCase()) continue;
  const c = cardOf(i.body);
  if (!c || c.plaza === false) continue;
  homes[login] = {
    issue: i.number,
    name: String(c.name ?? "").slice(0, 24),
    species: typeof c.species === "string" ? c.species : null,
    stage: typeof c.stage === "string" ? c.stage : "egg",
    level: Number.isFinite(c.level) ? c.level : 1,
    pattern: typeof c.pattern === "string" ? c.pattern : "dots",
    outfit: c.outfit && typeof c.outfit === "object" ? Object.fromEntries(Object.entries(c.outfit).filter(([k, v]) => ["hat", "face", "neck"].includes(k) && typeof v === "string").map(([k, v]) => [k, v.slice(0, 32)])) : {},
    room: Array.isArray(c.room) ? c.room.filter((x) => typeof x === "string").slice(0, 12).map((x) => x.slice(0, 32)) : [],
    badges: Array.isArray(c.badges) ? c.badges.filter((x) => typeof x === "string").slice(0, 20).map((x) => x.slice(0, 32)) : [],
    seen: typeof c.seen === "string" ? c.seen : i.updated_at,
  };
}
const sorted = Object.fromEntries(Object.entries(homes).sort(([a], [b]) => a.localeCompare(b)));
await writeFile("homes.json", JSON.stringify({ updated: new Date().toISOString().slice(0, 10), homes: sorted }, null, 1) + "\n");
console.log(`${Object.keys(sorted).length} homes in the plaza`);
