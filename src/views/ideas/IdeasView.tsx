import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { ArrowRightCircle, BookOpen, ImagePlus, Lightbulb, Plus, Search, Sparkles, Trash2, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { fromIdea, fromPage, IDEA_ASSETS, IDEA_STATUSES, IDEAS_DIR, ideaLink, mdLabel, pageLink, pagesDir, paperLink, parseKeroLink, toIdea, type KeroLink } from "../../lib/notebook";
import { newId } from "../../lib/records";
import { pickAndSaveImages, saveImage } from "../../lib/images";
import type { AppInfo, Idea, IdeaStatus, JumpTarget, NotePage, PaperMeta, Project } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { MarkdownEditor, type TriggerContext } from "../../components/MarkdownEditor";
import { InsertPicker } from "../../components/InsertPicker";
import { LocalGraph } from "../../components/LocalGraph";
import { TagInput } from "../../components/TagInput";
import { AiDraftModal } from "../../components/AiDraftModal";
import { PaneResizer } from "../../components/PaneResizer";

export const IDEA_LABEL: Record<IdeaStatus, TKey> = {
  spark: "idea.status.spark",
  think: "idea.status.think",
  testing: "idea.status.testing",
  promoted: "idea.status.promoted",
  shelved: "idea.status.shelved",
};

/** Create an idea from quick text: first line = title, #tags pulled out. */
export async function captureIdea(text: string): Promise<Idea> {
  const tags = [...new Set([...text.matchAll(/(^|\s)#([\p{L}\p{N}_-]{1,30})/gu)].map((m) => m[2]))];
  const clean = text.replace(/(^|\s)#([\p{L}\p{N}_-]{1,30})/gu, "$1").trim();
  const [first, ...rest] = clean.split("\n");
  const now = new Date().toISOString();
  const idea: Idea = {
    id: newId("id"),
    title: first.trim().slice(0, 120),
    status: "spark",
    tags,
    papers: [],
    promotedTo: "",
    createdAt: now,
    updatedAt: now,
    body: rest.join("\n").trim(),
  };
  await api.recordSave(IDEAS_DIR, fromIdea(idea));
  return idea;
}

type AiKind = "expand" | "critique" | "prior";

export function IdeasView({
  info,
  jump,
  onOpenLink,
  onOpenSettings,
  onCapture,
}: {
  info: AppInfo;
  jump: JumpTarget | null;
  onOpenLink: (link: KeroLink) => void;
  onOpenSettings: () => void;
  onCapture: () => void;
}) {
  const { t, fmt } = useI18n();
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [quick, setQuick] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setIdeas((await api.recordsList(IDEAS_DIR)).map(toIdea));
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void load();
    api.libraryList().then(setPapers).catch(() => {});
  }, [load]);

  useEffect(() => {
    if (jump?.kind === "idea") {
      setSelected(jump.key);
      void load();
    }
  }, [jump, load]);

  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    let timer: number | undefined;
    api
      .onVaultChanged((paths) => {
        if (!paths.some((p) => p.startsWith("ideas/"))) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void load(), 500);
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [load]);

  const save = async (i: Idea) => {
    const stamped = { ...i, updatedAt: new Date().toISOString() };
    setIdeas((list) => (list.some((x) => x.id === i.id) ? list.map((x) => (x.id === i.id ? stamped : x)) : [stamped, ...list]));
    try {
      await api.recordSave(IDEAS_DIR, fromIdea(stamped));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const remove = async (i: Idea) => {
    if (!(await api.confirm(t("idea.deleteConfirm")))) return;
    setIdeas((list) => list.filter((x) => x.id !== i.id));
    setSelected(null);
    await api.recordDelete(IDEAS_DIR, i.id).catch((e) => setError(errorText(e)));
  };

  const addQuick = async () => {
    if (!quick.trim()) return;
    const idea = await captureIdea(quick);
    setQuick("");
    setIdeas((list) => [idea, ...list]);
  };

  const tags = useMemo(() => [...new Set(ideas.flatMap((i) => i.tags))].sort(), [ideas]);
  const s = q.trim().toLowerCase();
  const visible = ideas
    .filter((i) => !tag || i.tags.includes(tag))
    .filter((i) => !s || `${i.title} ${i.body} ${i.tags.join(" ")}`.toLowerCase().includes(s))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const columns: IdeaStatus[] = showDone ? IDEA_STATUSES : ["spark", "think", "testing"];
  const current = ideas.find((i) => i.id === selected) ?? null;

  return (
    <div className={`ideas ${current ? "with-panel" : ""}`}>
      <section className="ideas-main">
        <header className="ideas-head" data-tauri-drag-region>
          <Lightbulb size={18} className="accent" />
          <h2>{t("idea.title")}</h2>
          <span className="spacer" />
          <div className="ideas-search">
            <Search size={14} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("idea.search")} />
          </div>
          {tags.length > 0 && (
            <select value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">{t("idea.allTags")}</option>
              {tags.map((x) => (
                <option key={x} value={x}>
                  #{x}
                </option>
              ))}
            </select>
          )}
          <label className="check small">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> {t("idea.showDone")}
          </label>
        </header>
        <div className="ideas-quick">
          <input
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void addQuick()}
            placeholder={t("idea.quickPh")}
          />
          <button className="btn primary" onClick={() => void addQuick()} disabled={!quick.trim()}>
            <Plus size={14} /> {t("idea.add")}
          </button>
          <button className="btn ghost" onClick={onCapture} title={t("idea.shortcutHint")}>
            ⌘⇧I
          </button>
        </div>
        {error && <div className="banner error">{error}</div>}
        <div className="ideas-cols">
          {columns.map((st) => {
            const list = visible.filter((i) => i.status === st);
            return (
              <div key={st} className={`ideas-col ${st}`}>
                <div className="ideas-col-head">
                  <span className={`idea-dot ${st}`} /> {t(IDEA_LABEL[st])} <em>{list.length}</em>
                </div>
                {list.map((i) => (
                  <button key={i.id} className={`idea-card ${selected === i.id ? "on" : ""}`} onClick={() => setSelected(i.id)}>
                    <b>{i.title || t("idea.untitled")}</b>
                    {i.body && <span className="idea-snippet">{i.body.replace(/!\[[^\]]*\]\([^)]*\)/g, "🖼").replace(/[#*>`]/g, "").slice(0, 140)}</span>}
                    <span className="idea-meta">
                      {i.tags.map((x) => (
                        <span key={x} className="label">
                          #{x}
                        </span>
                      ))}
                      <span className="muted small">{fmt.monthDay(new Date(i.createdAt || Date.now()))}</span>
                    </span>
                  </button>
                ))}
                {list.length === 0 && <p className="muted small pad">{t("idea.colEmpty")}</p>}
              </div>
            );
          })}
        </div>
      </section>
      {current && <PaneResizer id="idea-panel" target="next" min={320} max={900} />}
      {current && (
        <IdeaPanel
          key={current.id}
          idea={current}
          papers={papers}
          info={info}
          onSave={save}
          onDelete={() => void remove(current)}
          onClose={() => setSelected(null)}
          onOpenLink={onOpenLink}
          onOpenSettings={onOpenSettings}
        />
      )}
    </div>
  );
}

function IdeaPanel({
  idea,
  papers,
  info,
  onSave,
  onDelete,
  onClose,
  onOpenLink,
  onOpenSettings,
}: {
  idea: Idea;
  papers: PaperMeta[];
  info: AppInfo;
  onSave: (i: Idea) => Promise<void>;
  onDelete: () => void;
  onClose: () => void;
  onOpenLink: (link: KeroLink) => void;
  onOpenSettings: () => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState(idea.title);
  const [picker, setPicker] = useState<{ mode: "paper" | "link" | "slash"; ctx: TriggerContext } | null>(null);
  const [ai, setAi] = useState<AiKind | null>(null);
  const [promote, setPromote] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(idea);
  latest.current = idea;
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<Partial<Idea> | null>(null);
  const editorRef = useRef<Editor | null>(null);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (pending.current) {
      const patch = pending.current;
      pending.current = null;
      void onSave({ ...latest.current, ...patch });
    }
  }, [onSave]);
  useEffect(() => () => flush(), [flush]);

  const later = (patch: Partial<Idea>) => {
    pending.current = { ...(pending.current ?? {}), ...patch };
    latest.current = { ...latest.current, ...patch };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 600);
  };
  const now = (patch: Partial<Idea>) => {
    flush();
    void onSave({ ...latest.current, ...patch });
  };

  useEffect(() => {
    api.projectsList().then((ps) => setProjects((ps as Project[]).filter((p) => !p.archived))).catch(() => {});
  }, []);

  const sep = info.dataDir?.includes("\\") ? "\\" : "/";
  const assetBase = `${(info.dataDir ?? "").replace(/[\\/]+$/, "")}${sep}ideas`;

  const onLink = (href: string) => {
    const l = parseKeroLink(href);
    if (l) onOpenLink(l);
    else void api.openUrl(href);
  };

  const doPromote = async (p: Project) => {
    try {
      const nowIso = new Date().toISOString();
      const page: NotePage = {
        id: newId("pg"),
        title: latest.current.title || t("idea.untitled"),
        parent: "",
        order: Date.now() / 1000,
        icon: "💡",
        status: "idea",
        type: "page",
        createdAt: nowIso,
        updatedAt: nowIso,
        body: `${latest.current.body.replace(/\]\(assets\//g, "](../../../ideas/assets/")}\n\n---\n${t("idea.fromIdea")} [${mdLabel(latest.current.title || t("idea.untitled"))}](${ideaLink(latest.current.id)})\n`,
      };
      await api.recordSave(pagesDir(p.id), fromPage(page));
      now({ status: "promoted", promotedTo: `${p.id}/${page.id}` });
      setPromote(false);
      onOpenLink({ kind: "page", key: `${p.id}/${page.id}` });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const linked = papers.filter((p) => idea.papers.includes(p.id));
  const prompts: Record<AiKind, { title: TKey; prompt: TKey }> = {
    expand: { title: "idea.ai.expand", prompt: "idea.ai.expandPrompt" },
    critique: { title: "idea.ai.critique", prompt: "idea.ai.critiquePrompt" },
    prior: { title: "idea.ai.prior", prompt: "idea.ai.priorPrompt" },
  };

  return (
    <aside className="idea-panel">
      <div className="idea-panel-head">
        <input
          className="page-title"
          value={title}
          placeholder={t("idea.untitled")}
          onChange={(e) => {
            setTitle(e.target.value);
            later({ title: e.target.value });
          }}
        />
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="segmented idea-status">
        {IDEA_STATUSES.map((st) => (
          <button key={st} className={idea.status === st ? "on" : ""} onClick={() => now({ status: st })}>
            {t(IDEA_LABEL[st])}
          </button>
        ))}
      </div>
      <TagInput values={idea.tags} onChange={(tags) => now({ tags })} placeholder={t("idea.tagsPh")} />
      <div className="idea-body">
        <MarkdownEditor
          docKey={idea.id}
          value={idea.body}
          onChange={(body) => later({ body })}
          placeholder={t("idea.bodyPh")}
          className="nb-editor compact-toolbar"
          zoomKey="idea"
          assetBase={assetBase}
          attachDir={IDEA_ASSETS}
          mediaButtons="attach"
          onImageFile={(blob, name) => saveImage(IDEA_ASSETS, blob, name).catch((e) => (setError(errorText(e)), null))}
          onLink={onLink}
          onTrigger={(kind, ctx) => kind !== "slash" && setPicker({ mode: kind, ctx })}
          onReady={(ed) => (editorRef.current = ed)}
          extraToolbar={
            <button
              type="button"
              className="tb-btn"
              title={t("nb.cmd.image")}
              onMouseDown={(e) => {
                e.preventDefault();
                void pickAndSaveImages(IDEA_ASSETS, t("nb.pickImages"))
                  .then((rels) => rels.forEach((rel) => editorRef.current?.chain().focus().setImage({ src: rel }).run()))
                  .catch((err) => setError(errorText(err)));
              }}
            >
              <ImagePlus size={16} />
            </button>
          }
        />
      </div>
      {linked.length > 0 && (
        <div className="page-chips">
          {linked.map((p) => (
            <span key={p.id} className="page-chip paper">
              <button className="link small" onClick={() => onOpenLink({ kind: "paper", key: p.id })}>
                <BookOpen size={12} /> {p.title.slice(0, 50)}
              </button>
              <button className="icon-btn" onClick={() => now({ papers: idea.papers.filter((x) => x !== p.id) })}>
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="idea-actions">
        <button className="btn small" disabled={!info.ai.hasKey} onClick={() => setAi("expand")}>
          <Sparkles size={13} /> {t("idea.ai.expand")}
        </button>
        <button className="btn small" disabled={!info.ai.hasKey} onClick={() => setAi("critique")}>
          {t("idea.ai.critique")}
        </button>
        <button className="btn small" disabled={!info.ai.hasKey} onClick={() => setAi("prior")}>
          {t("idea.ai.prior")}
        </button>
        {!info.ai.hasKey && (
          <button className="link small" onClick={onOpenSettings}>
            {t("ai.needKey")}
          </button>
        )}
      </div>
      <div className="idea-actions">
        {idea.promotedTo ? (
          <button className="btn small" onClick={() => onOpenLink({ kind: "page", key: idea.promotedTo })}>
            <ArrowRightCircle size={13} /> {t("idea.openPromoted")}
          </button>
        ) : (
          <div className="menu-wrap">
            <button className="btn small primary" onClick={() => setPromote((p) => !p)}>
              <ArrowRightCircle size={13} /> {t("idea.promote")}
            </button>
            {promote && (
              <div className="menu" onMouseLeave={() => setPromote(false)}>
                {projects.length === 0 && <div className="muted small pad">{t("proj.none")}</div>}
                {projects.map((p) => (
                  <button key={p.id} onClick={() => void doPromote(p)}>
                    <i className="acct-dot" style={{ background: p.color }} /> {p.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <span className="spacer" />
        <button className="icon-btn" title={t("common.delete")} onClick={onDelete}>
          <Trash2 size={15} />
        </button>
      </div>
      {error && <div className="banner error pre">{error}</div>}
      <LocalGraph id={`idea:${idea.id}`} height={180} />

      {picker && (
        <InsertPicker
          mode={picker.mode}
          left={picker.ctx.left}
          top={picker.ctx.bottom}
          papers={papers}
          onPaper={(p, h) => {
            const ctx = picker.ctx;
            const label = mdLabel((p.title || p.id).slice(0, 70));
            ctx.editor
              .chain()
              .focus()
              .deleteRange({ from: ctx.from, to: ctx.to })
              .insertContent([
                { type: "text", text: h ? `${label}, p.${h.page}` : label, marks: [{ type: "link", attrs: { href: paperLink(p.id, h?.page, h?.id) } }] },
                { type: "text", text: " " },
              ])
              .run();
            if (!latest.current.papers.includes(p.id)) now({ papers: [...latest.current.papers, p.id] });
            setPicker(null);
          }}
          onLink={(c) => {
            const ctx = picker.ctx;
            ctx.editor
              .chain()
              .focus()
              .deleteRange({ from: ctx.from, to: ctx.to })
              .insertContent([
                { type: "text", text: mdLabel(c.label), marks: [{ type: "link", attrs: { href: c.href } }] },
                { type: "text", text: " " },
              ])
              .run();
            setPicker(null);
          }}
          onSlash={() => setPicker(null)}
          onClose={() => setPicker(null)}
        />
      )}

      {ai && (
        <AiDraftModal
          title={t(prompts[ai].title)}
          build={async () => {
            const i = latest.current;
            const ctx = [
              `# Idea: ${i.title}`,
              i.tags.length ? `Tags: ${i.tags.join(", ")}` : "",
              i.body,
              linked.length ? `\n## Linked papers\n${linked.map((p) => `- ${p.title} (${p.year ?? ""}) ${p.abstract ? `— ${p.abstract.slice(0, 400)}` : ""}`).join("\n")}` : "",
            ]
              .filter(Boolean)
              .join("\n");
            return { prompt: t(prompts[ai].prompt), context: ctx, tools: true };
          }}
          actions={[
            {
              label: t("nb.ai.append"),
              primary: true,
              onClick: (text) => {
                editorRef.current?.chain().focus("end").insertContent(`\n\n## ${t(prompts[ai].title)}\n\n${text.trim()}\n`).run();
                setAi(null);
              },
            },
            { label: t("common.copy"), onClick: (text) => void navigator.clipboard?.writeText(text) },
          ]}
          onClose={() => setAi(null)}
        />
      )}
    </aside>
  );
}

/** Kept for links: an idea's page link (used by the notebook picker). */
export const ideaPageLink = pageLink;
