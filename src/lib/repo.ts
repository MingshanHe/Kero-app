// A project's code repository on GitHub (read-only): info, commits, issues, PRs, releases, README.
// Answers are cached on this computer for a few minutes to stay well inside GitHub's rate limits.
import { api } from "./api";

export interface RepoMeta {
  fullName: string;
  description: string;
  private: boolean;
  defaultBranch: string;
  stars: number;
  forks: number;
  openIssues: number;
  url: string;
  language: string;
  pushedAt: string;
}

export interface Commit {
  sha: string;
  short: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface IssueLite {
  number: number;
  title: string;
  url: string;
  user: string;
  created: string;
  comments: number;
  labels: { name: string; color: string }[];
  draft?: boolean;
}

export interface Release {
  name: string;
  tag: string;
  url: string;
  date: string;
}

/** "https://github.com/owner/name(.git)", "git@github.com:owner/name.git" or "owner/name" → "owner/name". */
export function parseRepo(input: string): string | null {
  const s = input.trim();
  const m =
    /github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/#?].*)?$/.exec(s) ?? /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(s);
  return m ? `${m[1]}/${m[2]}` : null;
}

export const repoUrl = (repo: string) => `https://github.com/${repo}`;

const TTL = 5 * 60_000;
const memo = new Map<string, { at: number; value: unknown }>();

async function get<T>(path: string, force = false): Promise<T> {
  const hit = memo.get(path);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.value as T;
  const value = (await api.githubGet(path)) as T;
  memo.set(path, { at: Date.now(), value });
  return value;
}

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const obj = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});

export async function repoMeta(repo: string, force = false): Promise<RepoMeta> {
  const v = obj(await get(`/repos/${repo}`, force));
  return {
    fullName: str(v.full_name) || repo,
    description: str(v.description),
    private: !!v.private,
    defaultBranch: str(v.default_branch) || "main",
    stars: num(v.stargazers_count),
    forks: num(v.forks_count),
    openIssues: num(v.open_issues_count),
    url: str(v.html_url) || repoUrl(repo),
    language: str(v.language),
    pushedAt: str(v.pushed_at),
  };
}

export async function commits(repo: string, force = false, perPage = 30): Promise<Commit[]> {
  const list = (await get<unknown[]>(`/repos/${repo}/commits?per_page=${perPage}`, force)) ?? [];
  return list.map((x) => {
    const c = obj(x);
    const commit = obj(c.commit);
    const author = obj(commit.author);
    const sha = str(c.sha);
    return {
      sha,
      short: sha.slice(0, 7),
      message: str(commit.message),
      author: str(obj(c.author).login) || str(author.name),
      date: str(author.date),
      url: str(c.html_url) || `${repoUrl(repo)}/commit/${sha}`,
    };
  });
}

function issueOf(x: unknown): IssueLite {
  const i = obj(x);
  return {
    number: num(i.number),
    title: str(i.title),
    url: str(i.html_url),
    user: str(obj(i.user).login),
    created: str(i.created_at),
    comments: num(i.comments),
    labels: (Array.isArray(i.labels) ? i.labels : []).map((l) => ({ name: str(obj(l).name), color: str(obj(l).color) })),
    draft: !!i.draft,
  };
}

/** Open issues (GitHub lists pull requests as issues too; those are left out). */
export async function issues(repo: string, force = false): Promise<IssueLite[]> {
  const list = (await get<unknown[]>(`/repos/${repo}/issues?state=open&per_page=30`, force)) ?? [];
  return list.filter((x) => !obj(x).pull_request).map(issueOf);
}

export async function pulls(repo: string, force = false): Promise<IssueLite[]> {
  const list = (await get<unknown[]>(`/repos/${repo}/pulls?state=open&per_page=30`, force)) ?? [];
  return list.map(issueOf);
}

export async function releases(repo: string, force = false): Promise<Release[]> {
  const list = (await get<unknown[]>(`/repos/${repo}/releases?per_page=10`, force)) ?? [];
  return list.map((x) => {
    const r = obj(x);
    return { name: str(r.name) || str(r.tag_name), tag: str(r.tag_name), url: str(r.html_url), date: str(r.published_at) };
  });
}

export async function readme(repo: string, force = false): Promise<string> {
  try {
    const v = obj(await get(`/repos/${repo}/readme`, force));
    const b64 = str(v.content).replace(/\s+/g, "");
    if (!b64) return "";
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

/** Commits per day for the last `days` days (oldest first). */
export function activity(list: Commit[], days = 28): number[] {
  const out = new Array(days).fill(0);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const t0 = start.getTime() - (days - 1) * 86400_000;
  for (const c of list) {
    const t = Date.parse(c.date);
    if (!t || t < t0) continue;
    const i = Math.floor((t - t0) / 86400_000);
    if (i >= 0 && i < days) out[i]++;
  }
  return out;
}
