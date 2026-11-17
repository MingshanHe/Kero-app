// The browser preview's pet plaza: a pretend GitHub with three pets in it, so every part of pet
// friends can be tried without signing in. Messages are only base64 here (the app seals them).
import type { Api } from "./api";

const enc = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const dec = (b: string) => new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
const keyOf = (n: number) => btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => (n * 37 + i * 11) % 256)));

const ME = "you";
const ME_PK = keyOf(1);

interface Issue {
  number: number;
  title: string;
  user: { login: string };
  body: string;
  state: "open" | "closed";
  updated_at: string;
}
interface Comment {
  id: number;
  issue: number;
  user: { login: string };
  body: string;
  created_at: string;
  updated_at: string;
}

const now = () => new Date().toISOString();
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

function card(login: string, o: Record<string, unknown>) {
  const c = { v: 1, login, outfit: {}, mood: 70, status: "online", seen: now(), badges: [], plaza: true, ...o };
  const json = JSON.stringify(c, null, 1).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  return `### 🐾 ${o.name}\n\n<!-- kero-card v1\n${json}\n-->\n`;
}

const PETS: { login: string; pk: string; card: Record<string, unknown> }[] = [
  { login: "ada-lab", pk: keyOf(2), card: { name: "Pip", species: "cat", stage: "teen", pattern: "stars", level: 7, mood: 82, status: "focus", bio: "Reading about protein folding 📚", outfit: { hat: "gradcap", face: "glasses" } } },
  { login: "kenji-t", pk: keyOf(3), card: { name: "Mochi", species: "bun", stage: "adult", pattern: "hearts", level: 22, mood: 64, bio: "Coffee & compilers ☕", seen: ago(12), outfit: { neck: "scarf" } } },
  { login: "mina-codes", pk: keyOf(4), card: { name: "Sprout", species: "peng", stage: "baby", pattern: "waves", level: 2, mood: 90, bio: "New here, say hi!", seen: ago(200) } },
];

/** Pets in the preview's plaza (homes.json). */
const PLAZA: Record<string, Record<string, unknown>> = Object.fromEntries(
  [
    ["lin-chem", "Bubbles", "peng", "adult", 24, "waves", { hat: "crown" }, ["window", "plant", "fishtank", "rug"]],
    ["omar-astro", "Comet", "dino", "teen", 11, "stars", { face: "sunglasses" }, ["telescope", "window", "poster"]],
    ["sofia-bio", "Clover", "bun", "adult", 31, "hearts", { neck: "scarf" }, ["bookshelf", "desk", "lamp", "plant", "rug", "bed"]],
    ["yuki-math", "Pi", "cat", "baby", 3, "dots", {}, []],
    ["arjun-ml", "Tensor", "dino", "adult", 19, "zigzag", { hat: "gradcap" }, ["desk", "lamp", "globe"]],
    ["mei-ling", "Dumpling", "bun", "teen", 8, "diamonds", { face: "glasses" }, ["beanbag", "rug"]],
    ...PETS.map((p) => [p.login, p.card.name, p.card.species, p.card.stage, p.card.level, p.card.pattern, p.card.outfit ?? {}, []]),
  ].map(([login, name, species, stage, level, pattern, outfit, room], i) => [login as string, { issue: 10 + i, name, species, stage, level, pattern, outfit, room, seen: ago(i * 37) }]),
);

export function makeSocialMock(forgetFiles: () => void) {
  let signedIn = false;
  let polls = 0;
  let nextIssue = 4;
  let nextComment = 1000;
  const issues: Issue[] = PETS.map((p, i) => ({ number: i + 1, title: `home: ${p.login}`, user: { login: p.login }, body: card(p.login, { ...p.card, pk: p.pk }), state: "open", updated_at: ago(30) }));
  const comments: Comment[] = [];
  const guestCbs = new Set<(g: unknown) => void>();
  const treatCbs = new Set<(r: { guest: string; item: string }) => void>();
  const buddyCbs = new Set<(c: unknown[]) => void>();

  const myHome = () => issues.find((i) => i.user.login === ME && i.state === "open");
  /** A pet in the preview writes to you. */
  const from = (login: string, payload: Record<string, unknown>, ms: number) =>
    window.setTimeout(() => {
      const home = myHome();
      const p = PETS.find((x) => x.login === login);
      if (!home || !p) return;
      const sealed = `kero1:${p.pk}:${enc(JSON.stringify({ v: 1, from: login, to: ME, at: now(), ...payload }))}`;
      const t = now();
      comments.push({ id: nextComment++, issue: home.number, user: { login }, body: `🐾 Kero 留言（已加密）\n\n<!-- kero-msg ${sealed} -->\n`, created_at: t, updated_at: t });
    }, ms);

  const reply = (status: number, body: unknown, etag = "") => ({ status, etag, body, remaining: 4999 });

  const api: Pick<
    Api,
    | "socialStatus"
    | "socialLoginStart"
    | "socialLoginPoll"
    | "socialLogout"
    | "socialForget"
    | "socialApi"
    | "socialPublicKey"
    | "socialSeal"
    | "socialOpen"
    | "socialGuest"
    | "onSocialGuest"
    | "socialTreat"
    | "onSocialTreat"
    | "socialBuddies"
    | "onSocialBuddies"
    | "socialPlazaFile"
  > = {
    socialStatus: async () => ({ signedIn, login: signedIn ? ME : "", ready: true, repo: "Kero-Agent/pet-plaza" }),
    socialLoginStart: async () => ((polls = 0), { deviceCode: "preview", userCode: "KERO-2026", verificationUri: "https://github.com/login/device", expiresIn: 900, interval: 1 }),
    socialLoginPoll: async () => {
      if (++polls < 2) return { status: "pending", login: "" };
      signedIn = true;
      return { status: "ok", login: ME };
    },
    socialLogout: async () => void (signedIn = false),
    socialForget: async () => {
      signedIn = false;
      forgetFiles();
    },
    socialPublicKey: async () => ME_PK,
    socialSeal: async (_to, text) => `kero1:${ME_PK}:${enc(text)}`,
    socialOpen: async (sealed) => {
      const [, pk, data] = sealed.split(":");
      return { from: pk, text: dec(data) };
    },
    socialGuest: async (g) => guestCbs.forEach((cb) => cb(g)),
    onSocialGuest: async (cb) => (guestCbs.add(cb), () => void guestCbs.delete(cb)),
    socialBuddies: async (c) => buddyCbs.forEach((cb) => cb(c)),
    onSocialBuddies: async (cb) => (buddyCbs.add(cb), () => void buddyCbs.delete(cb)),
    socialPlazaFile: async (name) => {
      if (name === "homes.json") return JSON.stringify({ updated: now().slice(0, 10), homes: PLAZA });
      if (name === "featured.json") return JSON.stringify([{ login: "lin-chem", note: "Pet of the week" }]);
      if (name === "events.json") {
        const d = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
        return JSON.stringify([
          { id: "study-week", title: { zh: "一起自习周", en: "Study-together week", ja: "いっしょに勉強ウィーク", ko: "같이 공부 주간" }, desc: { zh: "这周和朋友一起专注满 5 小时", en: "Focus with friends for 5 hours this week" }, start: d(-2), end: d(4), goal: { kind: "cofocus", n: 300 }, reward: { coins: 120, item: "plant" } },
          { id: "say-hi", title: { zh: "打个招呼", en: "Say hi", ja: "あいさつ", ko: "인사하기" }, start: d(-1), end: d(6), goal: { kind: "notes", n: 1 }, reward: { coins: 30 } },
        ]);
      }
      return "[]";
    },
    socialTreat: async (r) => treatCbs.forEach((cb) => cb(r)),
    onSocialTreat: async (cb) => (treatCbs.add(cb), () => void treatCbs.delete(cb)),
    socialApi: async (method, full, body, etag) => {
      if (!signedIn) throw new Error("还没有登录 GitHub");
      const [path, query = ""] = full.split("?");
      const q = new URLSearchParams(query);
      const b = (body ?? {}) as Record<string, string>;
      if (path === "/user") return reply(200, { login: ME });
      const base = "/repos/Kero-Agent/pet-plaza";
      if (!path.startsWith(base)) return reply(403, { message: "Resource not accessible by integration" });
      const rest = path.slice(base.length);
      let m: RegExpExecArray | null;
      if (rest === "/issues" && method === "GET") {
        const who = (q.get("creator") ?? "").toLowerCase();
        return reply(200, issues.filter((i) => !who || i.user.login.toLowerCase() === who));
      }
      if (rest === "/issues" && method === "POST") {
        const i: Issue = { number: nextIssue++, title: b.title, user: { login: ME }, body: b.body, state: "open", updated_at: now() };
        issues.push(i);
        // Someone new would like to be friends.
        from("mina-codes", { t: "req", text: "Hi! Our pets should meet 🐧" }, 3000);
        return reply(201, i);
      }
      if ((m = /^\/issues\/(\d+)$/.exec(rest))) {
        const i = issues.find((x) => x.number === Number(m![1]));
        if (!i) return reply(404, { message: "Not Found" });
        if (method === "PATCH") {
          if (i.user.login !== ME) return reply(403, { message: "Forbidden" });
          if (b.body !== undefined) i.body = b.body;
          if (b.state) i.state = b.state as Issue["state"];
          i.updated_at = now();
          return reply(200, i);
        }
        const tag = `"i${i.number}-${i.updated_at}"`;
        return etag === tag ? reply(304, null, tag) : reply(200, i, tag);
      }
      if ((m = /^\/issues\/(\d+)\/comments$/.exec(rest))) {
        const n = Number(m[1]);
        if (method === "POST") {
          const t = now();
          const c: Comment = { id: nextComment++, issue: n, user: { login: ME }, body: b.body, created_at: t, updated_at: t };
          comments.push(c);
          const to = issues.find((x) => x.number === n)?.user.login;
          const sealed = /kero-msg (kero1:[^ ]+)/.exec(b.body)?.[1];
          const msg = sealed ? JSON.parse(dec(sealed.split(":")[2])) : null;
          if (msg?.t === "req" && to) {
            from(to, { t: "accept" }, 2000);
            if (to === "ada-lab") {
              from("ada-lab", { t: "note", text: "Pip says hi! Study together tomorrow? 📖" }, 4500);
              from("ada-lab", { t: "gift", gift: { item: "cookie", n: 2 } }, 5000);
              from("ada-lab", { t: "visit", until: new Date(Date.now() + 30 * 60_000).toISOString() }, 5500);
            }
          }
          return reply(201, c);
        }
        const since = q.get("since") ?? "";
        const list = comments.filter((c) => c.issue === n && c.updated_at >= since);
        const tag = `"c${n}-${list.length}-${list[list.length - 1]?.id ?? 0}"`;
        return etag === tag ? reply(304, null, tag) : reply(200, list, tag);
      }
      if (rest === "/issues/comments" && method === "GET") return reply(200, [...comments].reverse());
      if ((m = /^\/issues\/comments\/(\d+)$/.exec(rest)) && method === "DELETE") {
        const k = comments.findIndex((c) => c.id === Number(m![1]) && c.user.login === ME);
        if (k < 0) return reply(404, { message: "Not Found" });
        comments.splice(k, 1);
        return reply(204, null);
      }
      return reply(404, { message: "Not Found" });
    },
  };
  return api;
}
