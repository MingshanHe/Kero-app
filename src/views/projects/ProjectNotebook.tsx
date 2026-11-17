import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  AppWindow,
  BookOpen,
  CalendarPlus,
  Copy,
  FilePlus2,
  FlaskConical,
  ImagePlus,
  Link2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api, errorText } from "../../lib/api";
import {
  assetsDir,
  EXP_STATUSES,
  emptyExperiment,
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
import { buildModel, noteCount, planMove, sectionList, typeSection, visibleNodes } from "../../lib/nbTree";
import { stampExp } from "../../lib/plan";
import { NotebookTree } from "./NotebookTree";
import { FolderView, NbMoveDialog } from "./NbFolder";
import { KIND_COLOR } from "./StoryBoard";
import { storyPages } from "../../lib/nbMove";
import { openNoteWindow, sendNoteMsg, useOpenElsewhere } from "../../lib/noteWindows";
import { showToast } from "../../components/Toast";
import { newMeeting, pageIcon, useMeetingKinds, type MeetingKind } from "../../lib/meetings";
import { kindLabel, MeetingForm, MeetingKindsModal } from "./MeetingForm";
import { useI18n, type TKey } from "../../i18n";
import { MarkdownEditor, type TriggerContext } from "../../components/MarkdownEditor";
import { insertMath } from "../../components/editor/math";
import { commits as repoCommits, repoUrl, type Commit as RepoCommit } from "../../lib/repo";
import { LocalGraph } from "../../components/LocalGraph";
import { Mentions } from "../library/KnowledgeGraph";
import { InsertPicker, type LinkChoice, type SlashCommand } from "../../components/InsertPicker";
import { useManuscripts } from "../../lib/manuscripts";
import { AiDraftModal } from "../../components/AiDraftModal";
import type { PagesApi } from "./usePages";
import { PaneResizer } from "../../components/PaneResizer";
import { FocusButton } from "../../components/FocusMode";
import { DateField } from "../../components/DateField";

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
  /** Save project-level settings (section order). */
  onPatchProject: (patch: Partial<Project>) => void;
  /** Move notes (with what's under them) to another project, under `parent` there ("" = top). */
  onMoveToProject: (ids: string[], pid: string, parent: string) => void;
}

type PageType = NotePage["type"];
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
/** Absolute folder of a project in the data folder (what "assets/x.png" in its notes is relative to). */
const projectBase = (dataDir: string, pid: string) => {
  const sep = dataDir.includes("\\") ? "\\" : "/";
  return `${dataDir.replace(/[\\/]+$/, "")}${sep}projects${sep}${pid}`;
};

export function ProjectNotebook({ project, cards, papers, nb, dataDir, aiReady, selected, onSelect, onOpenLink, onOpenSettings, onPatchProject, onMoveToProject }: Props) {
  const { t } = useI18n();
  const { pages } = nb;
  const model = useMemo(() => buildModel(pages, project), [pages, project]);
  const page = pages.find((p) => p.id === selected) ?? null;
  const elsewhere = useOpenElsewhere();
  const openWindow = (p: NotePage) =>
    void openNoteWindow(project.id, p.id, p.title, p.type).catch((e) => showToast({ text: `${t("nb.openWindowFailed")} ${errorText(e)}` }));
  const [renameRequest, setRenameRequest] = useState<string | null>(null);
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  const firstId = useMemo(() => {
    for (const s of sectionList(project)) {
      if (s.hidden) continue;
      const first = visibleNodes(model.roots.get(s.id) ?? [], new Set()).find((n) => n.page.type !== "folder");
      if (first) return first.page.id;
    }
    return undefined;
  }, [model, project]);

  // Open the first page when nothing is selected.
  useEffect(() => {
    if (nb.loaded && nb.forPid === project.id && !page && firstId) onSelect(firstId);
  }, [nb.loaded, nb.forPid, project.id, page, firstId, onSelect]);

  const [kinds, saveKinds] = useMeetingKinds();
  const [kindsOpen, setKindsOpen] = useState(false);

  /** Order for a new item: last among its siblings (meetings first, so the latest is on top). */
  const orderFor = (parent: string, section: string, type: PageType) => {
    const sibs = pages.filter((p) => model.shownParent(p.id) === parent && (parent || model.sectionOf(p.id) === section));
    if (!sibs.length) return 0;
    return type === "meeting" ? Math.min(...sibs.map((s) => s.order)) - 10 : Math.max(...sibs.map((s) => s.order)) + 10;
  };

  const addPage = async ({ parent = "", type, section }: { parent?: string; type: PageType; section?: string }): Promise<NotePage> => {
    const sec = parent ? model.sectionOf(parent) : section ?? typeSection(type);
    const own = parent || sec === typeSection(type) ? undefined : sec;
    const order = orderFor(parent, sec, type);
    if (type === "folder") {
      const p = await nb.create({ type: "folder", parent, section: own, order, title: "", icon: "" });
      setRenameRequest(p.id);
      return p;
    }
    if (type === "meeting") {
      const d = today();
      const p = await nb.create({ ...newMeeting(kinds, kinds[0]?.id ?? "group", d, t("meet.newTitle", { date: d }), parent), section: own, order });
      onSelect(p.id);
      return p;
    }
    const latest = pages
      .filter((p) => p.type === "experiment" && p.exp)
      .sort((a, b) => (b.exp?.date ?? "").localeCompare(a.exp?.date ?? "") || b.createdAt.localeCompare(a.createdAt))[0];
    // New experiments start with the parameter names of the latest one.
    const exp = type === "experiment" ? { ...emptyExperiment(today()), params: Object.fromEntries(Object.keys(latest?.exp?.params ?? {}).map((k) => [k, ""])) } : undefined;
    const p = await nb.create({ parent, type, exp, title: type === "experiment" ? t("exp.newTitle") : "", section: own, order });
    onSelect(p.id);
    return p;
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

  /** Delete a folder: its contents move up a level, or go with it. */
  const removeFolder = async (id: string, withContents: boolean) => {
    const f = pages.find((x) => x.id === id);
    if (!f) return;
    if (withContents) {
      const n = noteCount(pages, [id]);
      if (n > 0 && !(await api.confirm(t("nb.deleteFolderAllConfirm", { title: f.title || t("nb.folder.new"), n })))) return;
      await nb.remove(id);
    } else {
      const kids = pages.filter((x) => x.parent === id).sort((a, b) => a.order - b.order);
      await nb.saveMany(kids.map((k, i) => ({ ...k, parent: f.parent, section: f.parent ? undefined : f.section, order: f.order + (i + 1) / (kids.length + 1) })));
      await nb.removeOnly(id);
    }
    if (selected === id) onSelect(null);
  };

  return (
    <div className="nb">
      <NotebookTree
        project={project}
        pages={pages}
        model={model}
        selected={selected}
        onSelect={onSelect}
        onAdd={addPage}
        onRemove={(id) => void removePage(id)}
        onRemoveFolder={(id, all) => void removeFolder(id, all)}
        onDuplicate={(id) => void duplicate(id)}
        onSaveMany={nb.saveMany}
        onPatchProject={onPatchProject}
        onMoveToProject={(ids, pid) => onMoveToProject(ids, pid, "")}
        onMoveDialog={setMoveIds}
        onOpenWindow={(id) => {
          const p = pages.find((x) => x.id === id);
          if (p) openWindow(p);
        }}
        renameRequest={renameRequest}
        onRenameDone={() => setRenameRequest(null)}
      />
      <PaneResizer id="notebook-tree" />
      <section className="nb-main">
        {page && page.type === "folder" ? (
          <FolderView
            key={page.id}
            folder={page}
            pages={pages}
            model={model}
            project={project}
            onSelect={onSelect}
            onSave={(p) => void nb.save(p)}
            onAdd={(type) => void addPage({ parent: page.id, type })}
            onRemove={(all) => void removeFolder(page.id, all)}
            onMove={() => setMoveIds([page.id])}
          />
        ) : page && elsewhere.has(page.id) ? (
          <div className="page-elsewhere">
            <div className="banner page-elsewhere-bar">
              <AppWindow size={15} />
              <span>{t("nb.elsewhere")}</span>
              <span className="spacer" />
              <button className="btn small" onClick={() => openWindow(page)}>
                {t("nb.elsewhereShow")}
              </button>
              <button className="btn small ghost" onClick={() => sendNoteMsg({ type: "note-recall", page: page.id })}>
                {t("nb.elsewhereRecall")}
              </button>
            </div>
            <h1 className="page-elsewhere-title">
              {pageIcon(page)} {page.title || t("nb.untitled")}
            </h1>
            <MarkdownEditor docKey={`${page.id}:${page.updatedAt}`} value={page.body} readOnly toolbar={false} assetBase={projectBase(dataDir, project.id)} zoomKey="notebook" />
          </div>
        ) : page ? (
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
            onNewChild={(type) => void addPage({ parent: page.id, type })}
            onDelete={() => void removePage(page.id)}
            onDuplicate={() => void duplicate(page.id)}
            onOpenWindow={() => openWindow(page)}
          />
        ) : (
          <div className="empty-state">
            <div className="empty-icon">📓</div>
            <h2>{t("nb.emptyTitle")}</h2>
            <p className="muted">{t("nb.emptyDesc")}</p>
            <div className="inline-row">
              <button className="btn primary" onClick={() => void addPage({ type: "page" })}>
                <FilePlus2 size={15} /> {t("nb.newPage")}
              </button>
              <button className="btn" onClick={() => void addPage({ type: "experiment" })}>
                <FlaskConical size={15} /> {t("exp.new")}
              </button>
              <button className="btn" onClick={() => void addPage({ type: "meeting" })}>
                <CalendarPlus size={15} /> {t("meet.new")}
              </button>
            </div>
          </div>
        )}
        {nb.error && <div className="banner error board-banner">{nb.error}</div>}
      </section>
      {kindsOpen && <MeetingKindsModal kinds={kinds} onSave={saveKinds} onClose={() => setKindsOpen(false)} />}
      {moveIds && (
        <NbMoveDialog
          project={project}
          pages={pages}
          ids={moveIds}
          onClose={() => setMoveIds(null)}
          onMoveHere={(target) => {
            const plan = planMove(pages, project, moveIds, target);
            if (!("error" in plan) && plan.changed.length) void nb.saveMany(plan.changed);
            setMoveIds(null);
          }}
          onMoveToProject={(pid, parent) => {
            onMoveToProject(moveIds, pid, parent);
            setMoveIds(null);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- page editor

export function PageEditor({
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
  onOpenWindow,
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
  /** Open this note in its own window (absent inside a note window). */
  onOpenWindow?: () => void;
}) {
  const { t } = useI18n();
  const msList = useManuscripts(project.id).list;
  const [title, setTitle] = useState(page.title);
  const [emoji, setEmoji] = useState(false);
  const [picker, setPicker] = useState<{ mode: "paper" | "link" | "slash"; ctx: TriggerContext } | null>(null);
  const [ai, setAi] = useState<{ action: AiAction; selection: string } | null>(null);
  const [aiMenu, setAiMenu] = useState(false);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<Editor | null>(null);
  // "Insert what the main window shows" (note windows).
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ page: string; href: string; label: string }>).detail;
      if (!d || d.page !== page.id || !editorRef.current) return;
      editorRef.current
        .chain()
        .focus()
        .insertContent([
          { type: "text", text: mdLabel(d.label), marks: [{ type: "link", attrs: { href: d.href } }] },
          { type: "text", text: " " },
        ])
        .run();
    };
    window.addEventListener("kero-page-insert-link", on);
    return () => window.removeEventListener("kero-page-insert-link", on);
  }, [page.id]);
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

  const assetBase = projectBase(dataDir, project.id);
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
  // Story boxes pointing at this page, or at a folder it sits in.
  const above = new Set<string>([page.id]);
  for (let cur = pages.find((x) => x.id === page.parent), guard = 0; cur && guard < 50; cur = pages.find((x) => x.id === cur!.parent), guard++) above.add(cur.id);
  const storyBoxes = (project.story?.nodes ?? []).filter((n) => storyPages(n).some((id) => above.has(id)));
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
        {onOpenWindow && (
          <button className={page.type === "meeting" ? "btn small" : "icon-btn"} title={t("nb.openWindow")} onClick={onOpenWindow}>
            <AppWindow size={15} />
            {page.type === "meeting" && t("nb.openWindowShort")}
          </button>
        )}
        {onOpenWindow && <FocusButton />}
        <button className="icon-btn" title={t("nb.duplicate")} onClick={onDuplicate}>
          <Copy size={15} />
        </button>
        <button className="icon-btn" title={t("common.delete")} onClick={onDelete}>
          <Trash2 size={15} />
        </button>
      </header>
      {storyBoxes.length > 0 && (
        <div className="page-story">
          <span className="muted small">{t("story.appearsIn")}</span>
          {storyBoxes.map((n) => (
            <button
              key={n.id}
              className="page-story-box"
              style={{ ["--kind" as string]: KIND_COLOR[n.kind] }}
              onClick={() => window.dispatchEvent(new CustomEvent("kero-story-focus", { detail: { pid: project.id, node: n.id } }))}
              title={n.text}
            >
              <b>{t(`story.kind.${n.kind}` as TKey)}</b>
              {n.text && <span>{cut(n.text.replace(/\s+/g, " "), 30)}</span>}
            </button>
          ))}
        </div>
      )}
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
          zoomKey="notebook"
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
          pages={pages.filter((p) => p.id !== page.id && p.type !== "folder")}
          projectId={project.id}
          cards={cards}
          ideas={ideas}
          manuscripts={msList}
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
    // Started or finished: the start / end day is filled in (shown on the timeline).
    const next = patch.status ? stampExp({ ...latest.current, ...patch }, latest.current) : { ...latest.current, ...patch };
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
          <span>{t("exp.start")}</span>
          <DateField value={draft.date} onChange={(v) => set({ date: v }, true)} />
        </label>
        <label className="field">
          <span>{t("exp.end")}</span>
          <DateField value={draft.end ?? ""} onChange={(v) => set({ end: v || undefined }, true)} />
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
