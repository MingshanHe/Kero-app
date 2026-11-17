// Shared by the page and the Today card: the projects that have a repository, and their recent
// commits (kept 15 minutes in the plugin's storage so pages open fast and GitHub isn't asked often).

export interface Commit {
  sha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface RepoCommits {
  projectId: string;
  project: string;
  color: string;
  repo: string;
  commits: Commit[];
  error?: string;
}

const T = {
  zh: { noRepo: "还没有项目绑定 GitHub 仓库。在项目的「代码」标签里填仓库地址。", rate: "GitHub 的访问次数用完了，稍后再试，或者在设置里填一个 token。", notFound: "找不到这个仓库（私有仓库需要在插件设置里填 token）。" },
  en: { noRepo: "No project has a GitHub repository yet. Add one in a project's Code tab.", rate: "GitHub's rate limit was reached. Try later, or add a token in the plugin settings.", notFound: "Repository not found (private repositories need a token in the plugin settings)." },
};
export const tr = (k: keyof (typeof T)["en"]) => (kero.env.lang === "zh" ? T.zh : T.en)[k];

const slug = (s: string) => /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?].*)?$/.exec(s) ?? /^([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(s.trim());

export async function load(force = false): Promise<RepoCommits[]> {
  const cached = await kero.storage.get<{ at: number; data: RepoCommits[] }>("cache");
  if (!force && cached && Date.now() - cached.at < 15 * 60_000) return cached.data;
  const token = await kero.secrets.get("token").catch(() => null);
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const out: RepoCommits[] = [];
  for (const p of await kero.projects.list()) {
    const m = p.repo ? slug(p.repo) : null;
    if (!m) continue;
    const repo = `${m[1]}/${m[2]}`;
    const item: RepoCommits = { projectId: p.id, project: p.name, color: p.color, repo, commits: [] };
    try {
      const r = await kero.net.fetch(`https://api.github.com/repos/${repo}/commits?per_page=8`, { headers });
      if (r.status === 403 || r.status === 429) item.error = tr("rate");
      else if (r.status === 404) item.error = tr("notFound");
      else if (r.status >= 400) item.error = `GitHub ${r.status}`;
      else
        item.commits = (JSON.parse(r.body) as any[]).map((c) => ({
          sha: String(c.sha).slice(0, 7),
          message: String(c.commit?.message ?? "").split("\n")[0],
          author: String(c.commit?.author?.name ?? c.author?.login ?? ""),
          date: String(c.commit?.author?.date ?? ""),
          url: String(c.html_url ?? ""),
        }));
    } catch (e) {
      item.error = String((e as Error).message ?? e);
    }
    out.push(item);
  }
  await kero.storage.set("cache", { at: Date.now(), data: out });
  return out;
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** "3 h ago" style, in the user's language. */
export function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  const zh = kero.env.lang === "zh";
  if (min < 60) return zh ? `${min} 分钟前` : `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return zh ? `${h} 小时前` : `${h} h ago`;
  return zh ? `${Math.round(h / 24)} 天前` : `${Math.round(h / 24)} d ago`;
}
