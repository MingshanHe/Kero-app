import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { Editor } from "@tiptap/react";
import {
  BookOpen,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  Copy,
  FilePlus2,
  FlaskConical,
  ImagePlus,
  Link2,
  MoreHorizontal,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api, errorText } from "../../lib/api";
import {
  assetsDir,
  buildTree,
  EXP_STATUSES,
  emptyExperiment,
  flatten,
  IDEAS_DIR,
  linkedPaperIds,
  mdLabel,
  pageLink,
  paperLink,
  parseKeroLink,
  toIdea,
  type KeroLink,
} from "../../lib/notebook";
import { today } from "../../lib/records";
import { pickAndSaveImages, saveImage } from "../../lib/images";
import type { Card, Experiment, Highlight, Idea, Meeting, NotePage, PageStatus, PaperMeta, Project } from "../../lib/types";
import { newMeeting, pageIcon, useMeetingKinds, type MeetingKind } from "../../lib/meetings";
import { kindLabel, MeetingForm, MeetingKindsModal } from "./MeetingForm";
import { useI18n, type TKey } from "../../i18n";
import { MarkdownEditor, type TriggerContext } from "../../components/MarkdownEditor";
import { insertMath } from "../../components/editor/math";
import { commits as repoCommits, repoUrl, type Commit as RepoCommit } from "../../lib/repo";
import { LocalGraph } from "../../components/LocalGraph";
import { Mentions } from "../library/KnowledgeGraph";
import { InsertPicker, type LinkChoice, type SlashCommand } from "../../components/InsertPicker";
import { AiDraftModal } from "../../components/AiDraftModal";
import type { PagesApi } from "./usePages";
import { PaneResizer } from "../../components/PaneResizer";

const EMOJI = ["📄", "💡", "🧪", "📚", "🗓", "🎯", "🔬", "📈", "🧠", "✏️", "⚠️", "✅", "❓", "🚀", "🔧", "📊", "🗂", "🧩", "🌱", "⭐", "🔥", "🐞", "📝", "🤝"];
const STATUS: { id: PageStatus; label: TKey }[] = [
  { id: "", label: "nb.status.none" },
  { id: "idea", label: "nb.status.idea" },
  { id: "active", label: "nb.status.active" },
  { id: "verified", label: "nb.status.verified" },
  { id: "dropped", label: "nb.status.dropped" },
];
export const EXP_LABEL: Record<Experiment["status"], TKey> = {
  planned: "exp.status.planned",
  running: "exp.status.running",
  done: "exp.status.done",
  failed: "exp.status.failed",
};

type AiAction = "brainstorm" | "expand" | "critique" | "related" | "steps";
const AI_ACTIONS: { id: AiAction; label: TKey; prompt: TKey }[] = [
  { id: "brainstorm", label: "nb.ai.brainstorm", prompt: "nb.ai.brainstormPrompt" },
  { id: "expand", label: "nb.ai.expand", prompt: "nb.ai.expandPrompt" },
  { id: "critique", label: "nb.ai.critique", prompt: "nb.ai.critiquePrompt" },
  { id: "related", label: "nb.ai.related", prompt: "nb.ai.relatedPrompt" },
  { id: "steps", label: "nb.ai.steps", prompt: "nb.ai.stepsPrompt" },
];

interface Props {
  project: Project;
  cards: Card[];
  papers: PaperMeta[];
  nb: PagesApi;
  dataDir: string;
  aiReady: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Open something outside this notebook (paper, journal, card, idea, other project). */
  onOpenLink: (link: KeroLink) => void;
  onOpenSettings: () => void;
}

type PageType = NotePage["type"];
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function ProjectNotebook({ project, cards, papers, nb, dataDir, aiReady, selected, onSelect, onOpenLink, onOpenSettings }: Props) {
  const { t } = useI18n();
  const { pages } = nb;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ id: string; over: string | null; zone: "before" | "after" | "inside" } | null>(null);
  const tree = useMemo(() => buildTree(pages), [pages]);
  const rows = useMemo(() => flatten(tree, collapsed), [tree, collapsed]);
  const page = pages.find((p) => p.id === selected) ?? null;

  // Open the first page when nothing is selected.
  useEffect(() => {
    if (nb.loaded && nb.forPid === project.id && !page && rows.length) onSelect(rows[0].page.id);
  }, [nb.loaded, nb.forPid, project.id, page, rows, onSelect]);

  const [kinds, saveKinds] = useMeetingKinds();
  const [kindsOpen, setKindsOpen] = useState(false);

  const addPage = async (parent = "", type: PageType = "page") => {
    if (type === "meeting") {
      const d = today();
      const p = await nb.create(newMeeting(kinds, kinds[0]?.id ?? "group", d, t("meet.newTitle", { date: d }), parent));
      if (parent) setCollapsed((c) => new Set([...c].filter((x) => x !== parent)));
      onSelect(p.id);
      return;
    }
    const latest = pages
      .filter((p) => p.type === "experiment" && p.exp)
      .sort((a, b) => (b.exp?.date ?? "").localeCompare(a.exp?.date ?? "") || b.createdAt.localeCompare(a.createdAt))[0];
    // New experiments start with the parameter names of the latest one.
    const exp = type === "experiment" ? { ...emptyExperiment(today()), params: Object.fromEntries(Object.keys(latest?.exp?.params ?? {}).map((k) => [k, ""])) } : undefined;
    const p = await nb.create({ parent, type, exp, title: type === "experiment" ? t("exp.newTitle") : "" });
    if (parent) setCollapsed((c) => new Set([...c].filter((x) => x !== parent)));
    onSelect(p.id);
  };

  const duplicate = async (id: string) => {
    const src = pages.find((p) => p.id === id);
    if (!src) return;
    const copy = await nb.create({ ...src, id: undefined, title: `${src.title || t("nb.untitled")} ${t("nb.copySuffix")}`, order: src.order + 1, createdAt: undefined, updatedAt: undefined } as Partial<NotePage>);
    onSelect(copy.id);
  };

  const removePage = async (id: string) => {
    const p = pages.find((x) => x.id === id);
    const kids = pages.filter((x) => x.parent === id).length;
    if (!(await api.confirm(kids ? t("nb.deleteWithChildren", { title: p?.title || t("nb.untitled") }) : t("nb.deleteConfirm", { title: p?.title || t("nb.untitled") })))) return;
    await nb.remove(id);
    if (selected === id) onSelect(null);
  };

  // ---------------------------------------------------------------- drag & drop

  const isAncestor = (a: string, b: string) => {
    let cur = pages.find((p) => p.id === b);
    while (cur && cur.parent) {
      if (cur.parent === a) return true;
      cur = pages.find((p) => p.id === cur!.parent);
    }
    return false;
  };

  const onDragOver = (e: DragEvent, id: string) => {
    if (!drag || drag.id === id || isAncestor(drag.id, id)) return;
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const zone = y < 0.28 ? "before" : y > 0.72 ? "after" : "inside";
    if (drag.over !== id || drag.zone !== zone) setDrag({ ...drag, over: id, zone });
  };

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    if (!drag || !drag.over) return setDrag(null);
    const moving = pages.find((p) => p.id === drag.id);
    const target = pages.find((p) => p.id === drag.over);
    setDrag(null);
    if (!moving || !target) return;
    const parent = drag.zone === "inside" ? target.id : target.parent;
    const siblings = pages.filter((p) => p.parent === parent && p.id !== moving.id).sort((a, b) => a.order - b.order);
    let index = drag.zone === "inside" ? siblings.length : siblings.findIndex((s) => s.id === target.id) + (drag.zone === "after" ? 1 : 0);
    if (index < 0) index = siblings.length;
    siblings.splice(index, 0, moving);
    const changed = siblings
      .map((p, i) => ({ ...p, parent, order: i * 10 }))
      .filter((p) => {
        const old = pages.find((x) => x.id === p.id)!;
        return old.order !== p.order || old.parent !== p.parent;
      });
    await nb.saveMany(changed);
    if (drag.zone === "inside") setCollapsed((c) => new Set([...c].filter((x) => x !== target.id)));
  };

  return (
    <div className="nb">
      <aside className="nb-tree" onClick={() => setMenu(null)}>
        <div className="nb-tree-head">
          <span>{t("nb.pages")}</span>
          <span className="spacer" />
          <button className="icon-btn" title={t("nb.newPage")} onClick={() => void addPage()}>
            <FilePlus2 size={15} />
          </button>
          <button className="icon-btn" title={t("exp.new")} onClick={() => void addPage(page?.type === "page" ? page.id : page?.parent ?? "", "experiment")}>
            <FlaskConical size={15} />
          </button>
          <button className="icon-btn" title={t("meet.new")} onClick={() => void addPage(page?.type === "page" ? page.id : page?.parent ?? "", "meeting")}>
            <CalendarPlus size={15} />
          </button>
        </div>
        <div className="nb-tree-list" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          {nb.loaded && rows.length === 0 && (
            <div className="nb-empty-tree">
              <p className="muted small">{t("nb.emptyTree")}</p>
              <button className="btn small primary" onClick={() => void addPage()}>
                <Plus size={13} /> {t("nb.newPage")}
              </button>
            </div>
          )}
          {rows.map(({ page: p, depth, children }) => (
            <div
              key={p.id}
              className={`nb-row ${p.id === selected ? "on" : ""} ${drag?.over === p.id ? `drop-${drag.zone}` : ""}`}
              style={{ paddingLeft: 6 + depth * 14 }}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", p.id);
                setDrag({ id: p.id, over: null, zone: "inside" });
              }}
              onDragOver={(e) => onDragOver(e, p.id)}
              onDragEnd={() => setDrag(null)}
              onClick={() => onSelect(p.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ id: p.id, x: e.clientX, y: e.clientY });
              }}
            >
              <button
                className={`nb-caret ${children.length ? "" : "hidden"}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setCollapsed((c) => {
                    const n = new Set(c);
                    if (n.has(p.id)) n.delete(p.id);
                    else n.add(p.id);
                    return n;
                  });
                }}
              >
                {collapsed.has(p.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              </button>
              <span className="nb-icon">{pageIcon(p)}</span>
              <span className="nb-title">{p.title || t("nb.untitled")}</span>
              {p.type === "meeting" && p.meet?.date && <em className="nb-date">{p.meet.date.slice(5)}</em>}
              {p.type === "experiment" && p.exp && <i className={`exp-dot ${p.exp.status}`} title={t(EXP_LABEL[p.exp.status])} />}
              {p.type === "page" && p.status && <i className={`page-dot ${p.status}`} />}
              <span className="nb-row-actions">
                <button
                  className="icon-btn"
                  title={t("nb.newSubpage")}
                  onClick={(e) => {
                    e.stopPropagation();
                    void addPage(p.id);
                  }}
                >
                  <Plus size={13} />
                </button>
                <button
                  className="icon-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setMenu({ id: p.id, x: r.left, y: r.bottom });
                  }}
                >
                  <MoreHorizontal size={13} />
                </button>
              </span>
            </div>
          ))}
        </div>
        {menu && (
          <div className="menu nb-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()} onMouseLeave={() => setMenu(null)}>
            <button onClick={() => (setMenu(null), void addPage(menu.id))}>{t("nb.newSubpage")}</button>
            <button onClick={() => (setMenu(null), void addPage(menu.id, "experiment"))}>{t("exp.newChild")}</button>
            <button onClick={() => (setMenu(null), void addPage(menu.id, "meeting"))}>{t("meet.newChild")}</button>
            <button onClick={() => (setMenu(null), void duplicate(menu.id))}>{t("nb.duplicate")}</button>
            <button className="danger" onClick={() => (setMenu(null), void removePage(menu.id))}>
              {t("common.delete")}
            </button>
          </div>
        )}
      </aside>
      <PaneResizer id="notebook-tree" />
      <section className="nb-main">
        {page ? (
          <PageEditor
            key={page.id}
            page={page}
            project={project}
            pages={pages}
            cards={cards}
            papers={papers}
            nb={nb}
            dataDir={dataDir}
            aiReady={aiReady}
            onSelect={onSelect}
            onOpenLink={onOpenLink}
            onOpenSettings={onOpenSettings}
            kinds={kinds}
            onEditKinds={() => setKindsOpen(true)}
            onNewChild={(type) => void addPage(page.id, type)}
            onDelete={() => void removePage(page.id)}
            onDuplicate={() => void duplicate(page.id)}
          />
        ) : (
          <div className="empty-state">
            <div className="empty-icon">📓</div>
            <h2>{t("nb.emptyTitle")}</h2>
            <p className="muted">{t("nb.emptyDesc")}</p>
            <div className="inline-row">
              <button className="btn primary" onClick={() => void addPage()}>
                <FilePlus2 size={15} /> {t("nb.newPage")}
              </button>
              <button className="btn" onClick={() => void addPage("", "experiment")}>
                <FlaskConical size={15} /> {t("exp.new")}
              </button>
              <button className="btn" onClick={() => void addPage("", "meeting")}>
                <CalendarPlus size={15} /> {t("meet.new")}
              </button>
            </div>
          </div>
        )}
        {nb.error && <div className="banner error board-banner">{nb.error}</div>}
      </section>
      {kindsOpen && <MeetingKindsModal kinds={kinds} onSave={saveKinds} onClose={() => setKindsOpen(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- page editor

function PageEditor({
  page,
  project,
  pages,
  cards,
  papers,
  nb,
  dataDir,
  aiReady,
  onSelect,
  onOpenLink,
  onOpenSettings,
  kinds,
  onEditKinds,
  onNewChild,
  onDelete,
  onDuplicate,
}: {
  page: NotePage;
  project: Project;
  pages: NotePage[];
  cards: Card[];
  papers: PaperMeta[];
  nb: PagesApi;
  dataDir: string;
  aiReady: boolean;
  onSelect: (id: string) => void;
  onOpenLink: (link: KeroLink) => void;
  onOpenSettings: () => void;
  kinds: MeetingKind[];
  onEditKinds: () => void;
  onNewChild: (type: PageType) => void;
  onDelete: () => void;
  onDuplicate: () => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState(page.title);
  const [emoji, setEmoji] = useState(false);
  const [picker, setPicker] = useState<{ mode: "paper" | "link" | "slash"; ctx: TriggerContext } | null>(null);
  const [ai, setAi] = useState<{ action: AiAction; selection: string } | null>(null);
  const [aiMenu, setAiMenu] = useState(false);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const latest = useRef(page);
  latest.current = page;
  const bodyTimer = useRef<number | undefined>(undefined);
  const pendingBody = useRef<string | null>(null);
  const titleTimer = useRef<number | undefined>(undefined);

  const flushBody = useCallback(() => {
    window.clearTimeout(bodyTimer.current);
    if (pendingBody.current !== null) {
      const body = pendingBody.current;
      pendingBody.current = null;
      void nb.save({ ...latest.current, body });
    }
  }, [nb]);

  useEffect(() => () => flushBody(), [flushBody]);

  useEffect(() => {
    api
      .recordsList(IDEAS_DIR)
      .then((r) => setIdeas(r.map(toIdea)))
      .catch(() => {});
  }, []);

  const saveMeta = (patch: Partial<NotePage>) => {
    flushBody();
    void nb.save({ ...latest.current, ...patch, body: latest.current.body });
  };

  const onBody = (md: string) => {
    pendingBody.current = md;
    latest.current = { ...latest.current, body: md };
    window.clearTimeout(bodyTimer.current);
    bodyTimer.current = window.setTimeout(flushBody, 700);
  };

  const onTitle = (v: string) => {
    setTitle(v);
    window.clearTimeout(titleTimer.current);
    titleTimer.current = window.setTimeout(() => saveMeta({ title: v.trim() }), 500);
  };

  // Switching the meeting type swaps in that type's template while the notes are still untouched.
  const onMeet = (meet: Meeting) => {
    const prev = latest.current.meet;
    if (prev && prev.kind !== meet.kind) {
      const squash = (x: string) => x.replace(/[\s\-*]+/g, "");
      const body = squash(pendingBody.current ?? latest.current.body);
      const before = squash(kinds.find((k) => k.id === prev.kind)?.template ?? "");
      const tpl = kinds.find((k) => k.id === meet.kind)?.template ?? "";
      if (tpl && (!body || body === before)) editorRef.current?.commands.setContent(tpl, true);
    }
    saveMeta({ meet });
  };

  const assetBase = `${dataDir.replace(/[\\/]+$/, "")}${dataDir.includes("\\") ? "\\" : "/"}projects${dataDir.includes("\\") ? "\\" : "/"}${project.id}`;
  const onImageFile = useCallback(
    async (blob: Blob, name: string) => {
      try {
        return await saveImage(assetsDir(project.id), blob, name);
      } catch (e) {
        setError(errorText(e));
        return null;
      }
    },
    [project.id],
  );

  const insertImages = async () => {
    try {
      const rels = await pickAndSaveImages(assetsDir(project.id), t("nb.pickImages"));
      for (const rel of rels) editorRef.current?.chain().focus().setImage({ src: rel }).run();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const onLink = (href: string) => {
    const link = parseKeroLink(href);
    if (!link) {
      void api.openUrl(href);
      return;
    }
    if (link.kind === "page") {
      const [pid, id] = link.key.split("/");
      if (pid === project.id && pages.some((p) => p.id === id)) {
        onSelect(id);
        return;
      }
    }
    onOpenLink(link);
  };

  const openPicker = (mode: "paper" | "link" | "slash") => {
    const ed = editorRef.current;
    if (!ed) return;
    const pos = ed.state.selection.from;
    const c = ed.view.coordsAtPos(pos);
    setPicker({ mode, ctx: { editor: ed, from: pos, to: pos, left: c.left, top: c.top, bottom: c.bottom } });
  };

  const clearTrigger = (ctx: TriggerContext) => ctx.editor.chain().focus().deleteRange({ from: ctx.from, to: ctx.to });

  const onPaper = (p: PaperMeta, h?: Highlight) => {
    if (!picker) return;
    const label = mdLabel(cut(p.title || p.id, 70));
    const chain = clearTrigger(picker.ctx);
    if (h) {
      chain
        .insertContent({
          type: "blockquote",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: `“${h.text.trim()}” — ` },
                { type: "text", text: `${label}, p.${h.page}`, marks: [{ type: "link", attrs: { href: paperLink(p.id, h.page, h.id) } }] },
              ],
            },
          ],
        })
        .run();
    } else {
      chain
        .insertContent([
          { type: "text", text: label, marks: [{ type: "link", attrs: { href: paperLink(p.id) } }] },
          { type: "text", text: " " },
        ])
        .run();
    }
    setPicker(null);
  };

  const onPickLink = (c: LinkChoice) => {
    if (!picker) return;
    clearTrigger(picker.ctx)
      .insertContent([
        { type: "text", text: mdLabel(c.label), marks: [{ type: "link", attrs: { href: c.href } }] },
        { type: "text", text: " " },
      ])
      .run();
    setPicker(null);
  };

  const onSlash = (cmd: SlashCommand) => {
    if (!picker) return;
    const ctx = picker.ctx;
    setPicker(null);
    const c = clearTrigger(ctx);
    switch (cmd) {
      case "h1":
        c.setNode("heading", { level: 1 }).run();
        break;
      case "h2":
        c.setNode("heading", { level: 2 }).run();
        break;
      case "todo":
        c.toggleTaskList().run();
        break;
      case "table":
        c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
        break;
      case "callout":
        c.insertContent({ type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "💡 " }] }] }).run();
        break;
      case "code":
        c.toggleCodeBlock().run();
        break;
      case "math":
        c.run();
        insertMath(ctx.editor, true);
        break;
      case "image":
        c.run();
        void insertImages();
        break;
      case "params":
        c.insertContent(`| ${t("exp.param")} | ${t("exp.value")} |\n|---|---|\n|  |  |\n|  |  |\n`).run();
        break;
      case "paper":
      case "link":
        c.run();
        window.setTimeout(() => openPicker(cmd), 0);
        break;
      case "ai":
        c.run();
        setAiMenu(true);
        break;
    }
  };

  const selectionText = () => {
    const ed = editorRef.current;
    if (!ed) return "";
    const { from, to } = ed.state.selection;
    return from === to ? "" : ed.state.doc.textBetween(from, to, "\n");
  };

  // Context for the assistant: this page, its papers, sub-pages and the project.
  const buildContext = async (selection: string) => {
    const p = latest.current;
    const lines: string[] = [`# Project: ${project.name}`];
    if (project.question) lines.push(`Research question: ${project.question}`);
    if (project.keywords?.length) lines.push(`Keywords: ${project.keywords.join(", ")}`);
    lines.push("", `## Current page: ${p.title || "(untitled)"} [${p.type}${p.status ? `, ${p.status}` : ""}]`);
    if (p.type === "experiment" && p.exp) {
      const e = p.exp;
      lines.push(`Experiment: goal=${e.goal}; status=${e.status}; date=${e.date}; params=${JSON.stringify(e.params)}; result=${e.result}; conclusion=${e.conclusion}`);
    }
    if (p.type === "meeting" && p.meet) {
      const m = p.meet;
      lines.push(
        `Meeting: ${kindLabel(m.kind, kinds, t)}; date=${m.date} ${m.start}${m.end ? `-${m.end}` : ""}; attendees=${m.attendees.join(", ")}`,
        m.agenda ? `Agenda: ${m.agenda}` : "",
        m.decisions ? `Decisions: ${m.decisions}` : "",
        m.actions.length ? `Action items: ${m.actions.map((a) => `${a.done ? "[x]" : "[ ]"} ${a.text}${a.owner ? ` (${a.owner})` : ""}${a.due ? ` due ${a.due}` : ""}`).join("; ")}` : "",
      );
    }
    lines.push(cut(p.body, 6000));
    if (selection) lines.push("", "## Selected text", selection);
    const parent = pages.find((x) => x.id === p.parent);
    if (parent) lines.push("", `## Parent page: ${parent.title}`, cut(parent.body, 1500));
    const kids = pages.filter((x) => x.parent === p.id);
    if (kids.length) lines.push("", "## Sub-pages", ...kids.map((k) => `- ${k.title}${k.type === "experiment" && k.exp ? ` (experiment, ${k.exp.status}: ${cut(k.exp.conclusion || k.exp.result, 160)})` : ""}`));
    const ids = linkedPaperIds(p.body).slice(0, 10);
    const linked = papers.filter((x) => ids.includes(x.id));
    if (linked.length) {
      lines.push("", "## Papers cited on this page");
      const notes = await Promise.all(linked.map((x) => api.paperNotesRead(x.id).catch(() => null)));
      linked.forEach((x, i) => {
        lines.push(`### ${x.title} (${[x.authors.slice(0, 3).join(", "), x.year].filter(Boolean).join(", ")}) id=${x.id}`);
        if (x.abstract) lines.push(`Abstract: ${cut(x.abstract.replace(/\s+/g, " "), 500)}`);
        const n = notes[i];
        if (n && n.trim()) lines.push(`My notes: ${cut(n.trim().replace(/\s+/g, " "), 600)}`);
      });
    }
    const others = pages.filter((x) => x.id !== p.id && x.parent !== p.id && x.id !== p.parent).slice(0, 30);
    if (others.length) lines.push("", "## Other pages in this project", ...others.map((o) => `- ${o.title}${o.status ? ` [${o.status}]` : ""}`));
    return cut(lines.join("\n"), 20000);
  };

  const backlinks = pages.filter((x) => x.id !== page.id && x.body.includes(pageLink(project.id, page.id)));
  const children = pages.filter((x) => x.parent === page.id).sort((a, b) => a.order - b.order);
  const citedIds = linkedPaperIds(page.body);
  const cited = papers.filter((p) => citedIds.includes(p.id));

  const aiTitle = ai ? t(AI_ACTIONS.find((a) => a.id === ai.action)!.label) : "";

  return (
    <div className="page-editor">
      <header className="page-head">
        <div className="page-emoji-wrap">
          <button className="page-emoji" onClick={() => setEmoji((e) => !e)} title={t("nb.icon")}>
            {pageIcon(page)}
          </button>
          {emoji && (
            <div className="emoji-grid" onMouseLeave={() => setEmoji(false)}>
              {EMOJI.map((e) => (
                <button
                  key={e}
                  onClick={() => {
                    setEmoji(false);
                    saveMeta({ icon: e });
                  }}
                >
                  {e}
                </button>
              ))}
              <button onClick={() => (setEmoji(false), saveMeta({ icon: "" }))}>
                <X size={13} />
              </button>
            </div>
          )}
        </div>
        <input className="page-title" value={title} placeholder={t("nb.untitled")} onChange={(e) => onTitle(e.target.value)} />
        {page.type === "page" && (
          <select className="page-status" value={page.status} onChange={(e) => saveMeta({ status: e.target.value as PageStatus })}>
            {STATUS.map((s) => (
              <option key={s.id} value={s.id}>
                {t(s.label)}
              </option>
            ))}
          </select>
        )}
        <div className="menu-wrap">
          <button className="btn small" onClick={() => setAiMenu((m) => !m)} disabled={!aiReady} title={aiReady ? "" : t("ai.needKey")}>
            <Sparkles size={14} /> AI
          </button>
          {aiMenu && (
            <div className="menu" onMouseLeave={() => setAiMenu(false)}>
              {AI_ACTIONS.map((a) => (
                <button
                  key={a.id}
                  onClick={() => {
                    setAiMenu(false);
                    setAi({ action: a.id, selection: selectionText() });
                  }}
                >
                  {t(a.label)}
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="icon-btn" title={t("nb.duplicate")} onClick={onDuplicate}>
          <Copy size={15} />
        </button>
        <button className="icon-btn" title={t("common.delete")} onClick={onDelete}>
          <Trash2 size={15} />
        </button>
      </header>
      {!aiReady && (
        <p className="muted small page-ai-hint">
          <button className="link small" onClick={onOpenSettings}>
            {t("ai.needKey")}
          </button>
        </p>
      )}

      {page.type === "experiment" && page.exp && <ExperimentForm exp={page.exp} repo={project.repo} onChange={(exp) => saveMeta({ exp })} />}
      {page.type === "meeting" && page.meet && (
        <MeetingForm
          meet={page.meet}
          page={page}
          project={project}
          kinds={kinds}
          aiReady={aiReady}
          onChange={onMeet}
          onTitle={onTitle}
          onAppend={(md) => editorRef.current?.chain().focus("end").insertContent(`\n\n${md}\n`).run()}
          onEditKinds={onEditKinds}
        />
      )}

      <div className="page-body">
        <MarkdownEditor
          docKey={page.id}
          value={page.body}
          onChange={onBody}
          placeholder={t("nb.bodyPh")}
          className="nb-editor"
          assetBase={assetBase}
          attachDir={assetsDir(project.id)}
          mediaButtons="attach"
          onImageFile={onImageFile}
          onLink={onLink}
          onTrigger={(kind, ctx) => setPicker({ mode: kind, ctx })}
          onReady={(ed) => (editorRef.current = ed)}
          extraToolbar={
            <>
              <button type="button" className="tb-btn" title={t("nb.cmd.image")} onMouseDown={(e) => (e.preventDefault(), void insertImages())}>
                <ImagePlus size={16} />
              </button>
              <button type="button" className="tb-btn" title={t("nb.cmd.paper")} onMouseDown={(e) => (e.preventDefault(), openPicker("paper"))}>
                <BookOpen size={16} />
              </button>
              <button type="button" className="tb-btn" title={t("nb.cmd.link")} onMouseDown={(e) => (e.preventDefault(), openPicker("link"))}>
                <Link2 size={16} />
              </button>
            </>
          }
        />
      </div>
      {error && (
        <div className="banner error pre">
          {error}
          <button className="icon-btn" onClick={() => setError(null)}>
            <X size={13} />
          </button>
        </div>
      )}

      <footer className="page-foot">
        <section>
          <h4>{t("nb.subpages")}</h4>
          <div className="page-chips">
            {children.map((c) => (
              <button key={c.id} className="page-chip" onClick={() => onSelect(c.id)}>
                {pageIcon(c)} {c.title || t("nb.untitled")}
              </button>
            ))}
            <button className="page-chip add" onClick={() => onNewChild("page")}>
              <Plus size={12} /> {t("nb.newSubpage")}
            </button>
            <button className="page-chip add" onClick={() => onNewChild("experiment")}>
              <FlaskConical size={12} /> {t("exp.newChild")}
            </button>
            <button className="page-chip add" onClick={() => onNewChild("meeting")}>
              <CalendarPlus size={12} /> {t("meet.newChild")}
            </button>
          </div>
        </section>
        {cited.length > 0 && (
          <section>
            <h4>{t("nb.citedPapers")}</h4>
            <div className="page-chips">
              {cited.map((p) => (
                <button key={p.id} className="page-chip paper" onClick={() => onOpenLink({ kind: "paper", key: p.id })}>
                  <BookOpen size={12} /> {cut(p.title, 60)}
                </button>
              ))}
            </div>
          </section>
        )}
        <section>
          <h4>{t("nb.backlinks")}</h4>
          {backlinks.length === 0 ? (
            <p className="muted small">{t("nb.noBacklinks")}</p>
          ) : (
            <div className="page-chips">
              {backlinks.map((b) => (
                <button key={b.id} className="page-chip" onClick={() => onSelect(b.id)}>
                  {pageIcon(b)} {b.title || t("nb.untitled")}
                </button>
              ))}
            </div>
          )}
        </section>
        <LocalGraph id={`page:${project.id}/${page.id}`} height={200} />
        <Mentions id={`page:${project.id}/${page.id}`} compact />
      </footer>

      {picker && (
        <InsertPicker
          mode={picker.mode}
          left={picker.ctx.left}
          top={picker.ctx.bottom}
          papers={papers}
          pages={pages.filter((p) => p.id !== page.id)}
          projectId={project.id}
          cards={cards}
          ideas={ideas}
          onPaper={onPaper}
          onLink={onPickLink}
          onSlash={onSlash}
          onClose={() => setPicker(null)}
        />
      )}

      {ai && (
        <AiDraftModal
          title={aiTitle}
          build={async () => ({
            prompt: t(AI_ACTIONS.find((a) => a.id === ai.action)!.prompt),
            context: await buildContext(ai.selection),
            tools: true,
          })}
          actions={[
            {
              label: t("nb.ai.insert"),
              primary: true,
              onClick: (text) => {
                editorRef.current?.chain().focus().insertContent(`\n\n${text.trim()}\n`).run();
                setAi(null);
              },
            },
            {
              label: t("nb.ai.append"),
              onClick: (text) => {
                const ed = editorRef.current;
                if (ed) ed.chain().focus("end").insertContent(`\n\n## ${aiTitle}\n\n${text.trim()}\n`).run();
                setAi(null);
              },
            },
            {
              label: t("nb.ai.asSubpage"),
              onClick: (text) => {
                void nb
                  .create({ parent: page.id, title: `${aiTitle} · ${today()}`, icon: "✨", body: text.trim() })
                  .then((p) => onSelect(p.id));
                setAi(null);
              },
            },
          ]}
          onClose={() => setAi(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- experiment fields

function ExperimentForm({ exp, repo, onChange }: { exp: Experiment; repo?: string; onChange: (e: Experiment) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(exp);
  // Recent commits of the project's repository, offered for the "code version" field.
  const [recent, setRecent] = useState<RepoCommit[] | null>(null);
  const loadCommits = () => {
    if (!repo || recent) return;
    setRecent([]);
    repoCommits(repo, false, 30)
      .then(setRecent)
      .catch(() => setRecent([]));
  };
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(draft);
  latest.current = draft;

  useEffect(() => () => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      onChange(latest.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (patch: Partial<Experiment>, now = false) => {
    const next = { ...latest.current, ...patch };
    setDraft(next);
    latest.current = next;
    window.clearTimeout(timer.current);
    if (now) {
      timer.current = undefined;
      onChange(next);
    } else timer.current = window.setTimeout(() => {
      timer.current = undefined;
      onChange(latest.current);
    }, 600);
  };

  const params: [string, string][] = Object.entries(draft.params as Record<string, string>);
  const setParam = (i: number, k: string, v: string) => {
    const list = [...params];
    list[i] = [k, v];
    set({ params: Object.fromEntries(list.filter(([key], j) => key.trim() || j === i)) });
  };

  return (
    <section className="exp-form">
      <div className="exp-row">
        <label className="field grow">
          <span>{t("exp.goal")}</span>
          <input value={draft.goal} onChange={(e) => set({ goal: e.target.value })} placeholder={t("exp.goalPh")} />
        </label>
        <label className="field">
          <span>{t("exp.status")}</span>
          <select value={draft.status} onChange={(e) => set({ status: e.target.value as Experiment["status"] }, true)}>
            {EXP_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(EXP_LABEL[s])}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("exp.date")}</span>
          <input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value }, true)} />
        </label>
      </div>
      <div className="exp-params">
        <span className="field-label">{t("exp.params")}</span>
        <table>
          <tbody>
            {params.map(([k, v], i) => (
              <tr key={i}>
                <td>
                  <input value={k} placeholder={t("exp.param")} onChange={(e) => setParam(i, e.target.value, v)} />
                </td>
                <td>
                  <input value={v} placeholder={t("exp.value")} onChange={(e) => setParam(i, k, e.target.value)} />
                </td>
                <td>
                  <button
                    className="icon-btn"
                    onClick={() => set({ params: Object.fromEntries(params.filter((_, j) => j !== i)) }, true)}
                  >
                    <X size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          className="link small"
          onClick={() => {
            let n = params.length + 1;
            while (`param${n}` in draft.params) n++;
            set({ params: { ...draft.params, [`param${n}`]: "" } }, true);
          }}
        >
          + {t("exp.addParam")}
        </button>
      </div>
      <div className="exp-row">
        <label className="field grow">
          <span>{t("exp.data")}</span>
          <input value={draft.data} onChange={(e) => set({ data: e.target.value })} placeholder="~/experiments/run-12" />
        </label>
        <label className="field">
          <span>
            {t("exp.commit")}
            {repo && draft.commit.trim() && (
              <button
                type="button"
                className="link small exp-commit-link"
                title={t("code.openCommit")}
                onClick={() => void api.openUrl(`${repoUrl(repo)}/commit/${draft.commit.trim()}`)}
              >
                ↗
              </button>
            )}
          </span>
          <input
            value={draft.commit}
            onChange={(e) => set({ commit: e.target.value })}
            onFocus={loadCommits}
            list={repo ? `commits-${repo}` : undefined}
            placeholder={repo ? t("code.commitPh") : "a1b2c3d"}
          />
          {repo && (
            <datalist id={`commits-${repo}`}>
              {(recent ?? []).map((c) => (
                <option key={c.sha} value={c.short}>
                  {c.message.split("\n")[0].slice(0, 80)}
                </option>
              ))}
            </datalist>
          )}
        </label>
      </div>
      <div className="exp-row">
        <label className="field grow">
          <span>{t("exp.result")}</span>
          <textarea value={draft.result} onChange={(e) => set({ result: e.target.value })} placeholder={t("exp.resultPh")} />
        </label>
        <label className="field grow">
          <span>{t("exp.conclusion")}</span>
          <textarea value={draft.conclusion} onChange={(e) => set({ conclusion: e.target.value })} placeholder={t("exp.conclusionPh")} />
        </label>
      </div>
    </section>
  );
}
