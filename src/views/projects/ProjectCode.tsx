import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleDot, ExternalLink, GitBranch, GitCommitHorizontal, GitPullRequest, Github, Link2, Loader2, Lock, RefreshCw, Star, Tag, Unlink } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { activity, commits, issues, parseRepo, pulls, readme, releases, repoMeta, repoUrl, type Commit, type IssueLite, type Release, type RepoMeta } from "../../lib/repo";
import type { Project, RepoInfo } from "../../lib/types";
import { manuscriptLink, type Manuscript } from "../../lib/manuscripts";
import { openKeroHref } from "../../lib/notebook";
import { useI18n } from "../../i18n";
import { MarkdownEditor } from "../../components/MarkdownEditor";

type Section = "commits" | "issues" | "pulls" | "releases" | "readme";

function ago(iso: string, lang: string): string {
  const t = Date.parse(iso);
  if (!t) return "";
  const m = Math.round((Date.now() - t) / 60000);
  const rtf = new Intl.RelativeTimeFormat(lang === "zh" ? "zh-CN" : lang, { numeric: "auto" });
  if (m < 60) return rtf.format(-m, "minute");
  if (m < 1440) return rtf.format(-Math.round(m / 60), "hour");
  if (m < 43200) return rtf.format(-Math.round(m / 1440), "day");
  return new Date(t).toLocaleDateString();
}

/** Project → Code: the GitHub repository with the project's code. */
/** "v3 = commit abc123": versions of the project's papers that recorded a commit. */
function versionTags(manuscripts: Manuscript[], pid: string): { sha: string; label: string; href: string }[] {
  return manuscripts.flatMap((m) =>
    m.versions
      .filter((v) => v.commit && v.commit.length >= 7)
      .map((v) => ({ sha: v.commit!.toLowerCase(), label: `${m.title || "?"} v${v.n}`, href: manuscriptLink(pid, m.id, { v: v.n }) })),
  );
}

export function ProjectCode({ project, onSave, manuscripts = [] }: { project: Project; onSave: (p: Project) => void; manuscripts?: Manuscript[] }) {
  if (!project.repo) return <ConnectRepo onConnect={(repo) => onSave({ ...project, repo })} />;
  return <RepoView repo={project.repo} onChange={() => onSave({ ...project, repo: "" })} tags={versionTags(manuscripts, project.id)} />;
}

function ConnectRepo({ onConnect }: { onConnect: (repo: string) => void }) {
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const [connected, setConnected] = useState<boolean | null>(null);
  const [mine, setMine] = useState<RepoInfo[] | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    api
      .githubConnected()
      .then((c) => {
        setConnected(c);
        if (c)
          api
            .githubRepos()
            .then(setMine)
            .catch(() => setMine([]));
      })
      .catch(() => setConnected(false));
  }, []);

  const connect = async (value: string) => {
    const repo = parseRepo(value);
    if (!repo) {
      setError(t("code.badRepo"));
      return;
    }
    setChecking(true);
    setError(null);
    try {
      await repoMeta(repo, true);
      onConnect(repo);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setChecking(false);
    }
  };

  const list = (mine ?? []).filter((r) => !q || r.fullName.toLowerCase().includes(q.toLowerCase())).slice(0, 50);

  return (
    <div className="proj-pane">
      <section className="card code-connect">
        <h3>
          <Github size={16} /> {t("code.connectTitle")}
        </h3>
        <p className="muted small">{t("code.connectLede")}</p>
        <form
          className="row gap"
          onSubmit={(e) => {
            e.preventDefault();
            void connect(input);
          }}
        >
          <input className="grow code-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="owner/repo  ·  https://github.com/owner/repo" />
          <button className="btn primary" disabled={!input.trim() || checking}>
            {checking ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />} {t("code.connect")}
          </button>
        </form>
        {error && <div className="banner error pre">{error}</div>}
        {connected === false && <p className="muted small">{t("code.notConnectedHint")}</p>}
        {connected && (
          <>
            <div className="code-mine-head">
              <span className="muted small">{t("code.yourRepos")}</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("code.searchRepos")} />
            </div>
            {mine === null ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <div className="code-mine">
                {list.map((r) => (
                  <button key={r.fullName} className="code-mine-row" onClick={() => void connect(r.fullName)}>
                    {r.private ? <Lock size={13} /> : <GitBranch size={13} />}
                    <span className="grow">{r.fullName}</span>
                    <span className="muted small">{r.updatedAt ? new Date(r.updatedAt).toLocaleDateString() : ""}</span>
                  </button>
                ))}
                {!list.length && <p className="muted small">{t("code.noRepos")}</p>}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function RepoView({ repo, onChange, tags }: { repo: string; onChange: () => void; tags: { sha: string; label: string; href: string }[] }) {
  const { t, lang } = useI18n();
  const [meta, setMeta] = useState<RepoMeta | null>(null);
  const [list, setList] = useState<Commit[]>([]);
  const [iss, setIss] = useState<IssueLite[] | null>(null);
  const [prs, setPrs] = useState<IssueLite[] | null>(null);
  const [rels, setRels] = useState<Release[] | null>(null);
  const [md, setMd] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("commits");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (force = false) => {
      setLoading(true);
      setError(null);
      try {
        const [m, c, i, p] = await Promise.all([repoMeta(repo, force), commits(repo, force), issues(repo, force), pulls(repo, force)]);
        setMeta(m);
        setList(c);
        setIss(i);
        setPrs(p);
      } catch (e) {
        setError(errorText(e));
      } finally {
        setLoading(false);
      }
    },
    [repo],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (section === "releases" && rels === null) releases(repo).then(setRels).catch(() => setRels([]));
    if (section === "readme" && md === null) readme(repo).then(setMd).catch(() => setMd(""));
  }, [section, repo, rels, md]);

  const bars = useMemo(() => activity(list, 28), [list]);
  const max = Math.max(1, ...bars);
  const open = (url: string) => void api.openUrl(url);

  return (
    <div className="proj-pane">
      <section className="card code-head">
        <div className="row gap">
          <Github size={18} />
          <button className="link code-name" onClick={() => open(meta?.url ?? repoUrl(repo))}>
            {repo}
          </button>
          {meta?.private && (
            <span className="chip tiny">
              <Lock size={10} /> {t("code.private")}
            </span>
          )}
          <span className="spacer" />
          <button className="icon-btn" title={t("common.refresh")} onClick={() => void load(true)}>
            {loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
          </button>
          <button className="btn small ghost" onClick={() => open(meta?.url ?? repoUrl(repo))}>
            <ExternalLink size={13} /> GitHub
          </button>
          <button
            className="btn small ghost"
            title={t("code.disconnectHint")}
            onClick={async () => {
              if (await api.confirm(t("code.disconnectConfirm", { repo }))) onChange();
            }}
          >
            <Unlink size={13} /> {t("code.disconnect")}
          </button>
        </div>
        {meta?.description && <p className="code-desc">{meta.description}</p>}
        {meta && (
          <div className="code-facts small muted">
            {meta.language && <span>{meta.language}</span>}
            <span>
              <GitBranch size={12} /> {meta.defaultBranch}
            </span>
            <span>
              <Star size={12} /> {meta.stars}
            </span>
            <span>
              <CircleDot size={12} /> {t("code.openIssues", { n: iss?.length ?? 0 })}
            </span>
            <span>
              <GitPullRequest size={12} /> {t("code.openPrs", { n: prs?.length ?? 0 })}
            </span>
            {meta.pushedAt && <span>{t("code.pushed", { time: ago(meta.pushedAt, lang) })}</span>}
          </div>
        )}
        <div className="code-activity" title={t("code.activityHint")}>
          {bars.map((n, i) => (
            <i key={i} style={{ height: `${Math.max(6, (n / max) * 100)}%`, opacity: n ? 1 : 0.25 }} title={`${n}`} />
          ))}
        </div>
        <div className="muted small">{t("code.activity", { n: bars.reduce((a, b) => a + b, 0) })}</div>
        {error && <div className="banner error pre">{error}</div>}
      </section>

      <section className="card">
        <div className="segmented">
          <button className={section === "commits" ? "on" : ""} onClick={() => setSection("commits")}>
            <GitCommitHorizontal size={13} /> {t("code.commits")}
          </button>
          <button className={section === "issues" ? "on" : ""} onClick={() => setSection("issues")}>
            <CircleDot size={13} /> Issues <em>{iss?.length ?? ""}</em>
          </button>
          <button className={section === "pulls" ? "on" : ""} onClick={() => setSection("pulls")}>
            <GitPullRequest size={13} /> PR <em>{prs?.length ?? ""}</em>
          </button>
          <button className={section === "releases" ? "on" : ""} onClick={() => setSection("releases")}>
            <Tag size={13} /> {t("code.releases")}
          </button>
          <button className={section === "readme" ? "on" : ""} onClick={() => setSection("readme")}>
            README
          </button>
        </div>

        {section === "commits" && (
          <ul className="code-list">
            {list.map((c) => (
              <li key={c.sha}>
                <button className="code-sha mono" title={t("code.copySha")} onClick={() => void navigator.clipboard?.writeText(c.short)}>
                  {c.short}
                </button>
                {tags
                  .filter((x) => c.sha.toLowerCase().startsWith(x.sha))
                  .map((x) => (
                    <button key={x.href} className="ms-mark sub" title={t("ms.code.versionHint")} onClick={() => openKeroHref(x.href)}>
                      {x.label}
                    </button>
                  ))}
                <button className="link code-msg" onClick={() => open(c.url)} title={c.message}>
                  {c.message.split("\n")[0]}
                </button>
                <span className="muted small nowrap">
                  {c.author} · {ago(c.date, lang)}
                </span>
              </li>
            ))}
            {!list.length && !loading && <p className="muted small">{t("code.none")}</p>}
          </ul>
        )}
        {(section === "issues" || section === "pulls") && (
          <ul className="code-list">
            {(section === "issues" ? iss : prs)?.map((i) => (
              <li key={i.number}>
                <span className="muted mono">#{i.number}</span>
                <button className="link code-msg" onClick={() => open(i.url)}>
                  {i.title}
                </button>
                {i.labels.slice(0, 3).map((l) => (
                  <span key={l.name} className="code-label" style={{ borderColor: `#${l.color}`, color: `#${l.color}` }}>
                    {l.name}
                  </span>
                ))}
                {i.draft && <span className="chip tiny">draft</span>}
                <span className="muted small nowrap">
                  {i.user} · {ago(i.created, lang)}
                </span>
              </li>
            ))}
            {(section === "issues" ? iss : prs)?.length === 0 && <p className="muted small">{t("code.noneOpen")}</p>}
          </ul>
        )}
        {section === "releases" && (
          <ul className="code-list">
            {rels === null && <Loader2 size={14} className="spin" />}
            {rels?.map((r) => (
              <li key={r.tag}>
                <Tag size={13} />
                <button className="link code-msg" onClick={() => open(r.url)}>
                  {r.name}
                </button>
                <span className="muted small">{r.date ? new Date(r.date).toLocaleDateString() : ""}</span>
              </li>
            ))}
            {rels?.length === 0 && <p className="muted small">{t("code.noReleases")}</p>}
          </ul>
        )}
        {section === "readme" &&
          (md === null ? (
            <Loader2 size={14} className="spin" />
          ) : md ? (
            <MarkdownEditor docKey={`readme:${repo}`} value={md} readOnly toolbar={false} className="compact code-readme" />
          ) : (
            <p className="muted small">{t("code.noReadme")}</p>
          ))}
      </section>
    </div>
  );
}
