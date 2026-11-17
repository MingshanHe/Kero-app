// Shared bits for the pet plaza's workflows: the GitHub REST API (with the workflow's token) and
// reading a home's card. Only Node 20 built-ins.
const API = "https://api.github.com";
export const REPO = process.env.GITHUB_REPOSITORY || "Kero-Agent/pet-plaza";
const TOKEN = process.env.GITHUB_TOKEN || "";

export async function gh(method, path, body) {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "kero-pet-plaza",
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data?.message ?? text}`);
  return { data, link: res.headers.get("link") || "" };
}

/** Every page of a list. */
export async function all(path) {
  const out = [];
  let url = `${API}${path}${path.includes("?") ? "&" : "?"}per_page=100`;
  while (url) {
    const r = await gh("GET", url);
    out.push(...r.data);
    url = /<([^>]+)>;\s*rel="next"/.exec(r.link)?.[1] ?? "";
  }
  return out;
}

export const homeTitle = (login) => `home: ${login}`;
export const isHomeTitle = (title) => /^home:\s*\S+$/i.test(String(title ?? "").trim());

/** The card in a home's body (the same rules as Kero's src/lib/social/card.ts, simplified). */
export function cardOf(body) {
  const MARK = "<!-- kero-card v1";
  const at = String(body ?? "").lastIndexOf(MARK);
  if (at < 0) return null;
  const end = body.indexOf("-->", at + MARK.length);
  if (end < 0) return null;
  try {
    const c = JSON.parse(body.slice(at + MARK.length, end));
    return c && typeof c === "object" ? c : null;
  } catch {
    return null;
  }
}

export const readJson = async (file, fallback) => {
  const { readFile } = await import("node:fs/promises");
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return fallback;
  }
};
