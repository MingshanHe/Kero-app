// A folder opened in the notebook (what's in it, name, icon, order) and the "Move to…" dialog.
import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, FolderPlus, Plus, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import { pagesDir, toPage } from "../../lib/notebook";
import { buildModel, findNode, isBuiltin, pathOf, planMove, SECTION_TYPE, sectionList, visibleNodes, type DropTarget, type NbModel } from "../../lib/nbTree";
import { pageIcon } from "../../lib/meetings";
import type { NotePage, Project } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { folderIcon, sectionName } from "./NotebookTree";

const FOLDER_EMOJI = ["📁", "🗂", "📦", "🧪", "📚", "📝", "🎯", "🔬", "📊", "💡", "🗓", "⭐", "🧠", "🚀", "🔧", "🌱"];
const TYPE_LABEL: Record<string, TKey> = { page: "nb.newPage", experiment: "nb.sec.newExperiment", meeting: "meet.new", folder: "nb.newSubfolder" };

export function FolderView({
  folder,
  pages,
  model,
  project,
  onSelect,
  onSave,
  onAdd,
  onRemove,
  onMove,
}: {
  folder: NotePage;
  pages: NotePage[];
  model: NbModel;
  project: Project;
  onSelect: (id: string) => void;
  onSave: (p: NotePage) => void;
  onAdd: (type: NotePage["type"]) => void;
  onRemove: (withContents: boolean) => void;
  onMove: () => void;
}) {
  const { t, fmt } = useI18n();
  const [icons, setIcons] = useState(false);
  const node = findNode(model, folder.id);
  const sections = sectionList(project);
  const label = (id: string) => {
    const s = sections.find((x) => x.id === id);
    return s ? sectionName(s, t) : id;
  };
  const sec = model.sectionOf(folder.id);
  const types: NotePage["type"][] = isBuiltin(sec) ? [SECTION_TYPE[sec]] : ["page", "experiment", "meeting"];
  const path = pathOf(model, folder.id, label);
  const kids = node?.children ?? [];

  return (
    <div className="folder-view">
      <div className="folder-head">
        <div className="menu-wrap">
          <button className="folder-icon" onClick={() => setIcons((x) => !x)} title={t("nb.icon")}>
            {folderIcon(folder)}
          </button>
          {icons && (
            <div className="menu emoji-grid" onMouseLeave={() => setIcons(false)}>
              {FOLDER_EMOJI.map((e) => (
                <button key={e} onClick={() => (setIcons(false), onSave({ ...folder, icon: e === "📁" ? "" : e }))}>
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>
        <input
          key={folder.id}
          className="folder-title"
          defaultValue={folder.title}
          placeholder={t("nb.folder.new")}
          onBlur={(e) => e.target.value.trim() !== folder.title && onSave({ ...folder, title: e.target.value.trim() })}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      </div>
      <div className="folder-meta muted small">
        {path.join(" / ")} · {t("nb.folder.count", { n: node?.count ?? 0 })}
      </div>
      <div className="folder-actions">
        {types.map((ty) => (
          <button key={ty} className="btn small" onClick={() => onAdd(ty)}>
            <Plus size={13} /> {t(TYPE_LABEL[ty])}
          </button>
        ))}
        <button className="btn small ghost" onClick={() => onAdd("folder")}>
          <FolderPlus size={13} /> {t("nb.newSubfolder")}
        </button>
        <span className="spacer" />
        <label className="folder-sort small">
          <span className="muted">{t("nb.sort.title")}</span>
          <select value={folder.sort ?? "manual"} onChange={(e) => onSave({ ...folder, sort: e.target.value === "manual" ? undefined : (e.target.value as NotePage["sort"]) })}>
            {(["manual", "name", "updated", "date"] as const).map((m) => (
              <option key={m} value={m}>
                {t(`nb.sort.${m}` as TKey)}
              </option>
            ))}
          </select>
        </label>
        <button className="icon-btn" title={t("nb.moveTo")} onClick={onMove}>
          <ArrowRightLeft size={15} />
        </button>
        <button className="icon-btn danger" title={t("nb.deleteFolder")} onClick={() => onRemove(false)}>
          <Trash2 size={15} />
        </button>
      </div>
      {kids.length === 0 ? (
        <p className="muted folder-empty">{t("nb.folder.empty")}</p>
      ) : (
        <div className="folder-list">
          {kids.map((n) => {
            const p = n.page;
            const date = p.meet?.date || p.exp?.date || "";
            return (
              <button key={p.id} className="folder-item" onClick={() => onSelect(p.id)}>
                <span className="nb-icon">{p.type === "folder" ? folderIcon(p) : pageIcon(p)}</span>
                <span className="folder-item-title">{p.title || (p.type === "folder" ? t("nb.folder.new") : t("nb.untitled"))}</span>
                {p.type === "folder" ? (
                  <em className="nb-count">{n.count}</em>
                ) : (
                  <span className="muted small">{date || fmt.date(new Date(p.updatedAt || p.createdAt))}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {pages.length > 0 && <p className="muted small folder-hint">{t("nb.folder.hint")}</p>}
    </div>
  );
}

/** Pick where to move notes: a category / folder / page here, or another project (top level or under a page). */
export function NbMoveDialog({
  project,
  pages,
  ids,
  onClose,
  onMoveHere,
  onMoveToProject,
}: {
  project: Project;
  pages: NotePage[];
  ids: string[];
  onClose: () => void;
  onMoveHere: (target: DropTarget) => void;
  onMoveToProject: (pid: string, parent: string) => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"here" | "other">("here");
  const [pick, setPick] = useState<DropTarget | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [other, setOther] = useState<string>("");
  const [otherPages, setOtherPages] = useState<NotePage[] | null>(null);
  const [otherParent, setOtherParent] = useState<string>("");
  const model = useMemo(() => buildModel(pages, project), [pages, project]);
  const sections = sectionList(project).filter((s) => !s.hidden);
  const title = ids.length > 1 ? t("nb.picked", { n: ids.length }) : pages.find((p) => p.id === ids[0])?.title || t("nb.untitled");

  useEffect(() => {
    api
      .projectsList()
      .then((ps) => setProjects(ps.filter((p) => p.id !== project.id && !p.archived)))
      .catch(() => {});
  }, [project.id]);
  useEffect(() => {
    setOtherPages(null);
    setOtherParent("");
    if (!other) return;
    api
      .recordsList(pagesDir(other))
      .then((rs) => setOtherPages(rs.map(toPage)))
      .catch(() => setOtherPages([]));
  }, [other]);

  const ok = (target: DropTarget) => !("error" in planMove(pages, project, ids, target));
  const same = (a: DropTarget | null, b: DropTarget) => !!a && a.kind === b.kind && (a.kind === "section" ? a.section === (b as { section: string }).section : a.id === (b as { id: string }).id);
  const otherProject = projects.find((p) => p.id === other);
  const otherModel = useMemo(() => (otherPages && otherProject ? buildModel(otherPages, otherProject) : null), [otherPages, otherProject]);

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal nb-move" onMouseDown={(e) => e.stopPropagation()}>
        <h2>
          {t("nb.move.title")} · <span className="muted">{title}</span>
        </h2>
        <div className="seg small">
          <button className={tab === "here" ? "on" : ""} onClick={() => setTab("here")}>
            {t("nb.move.here")}
          </button>
          <button className={tab === "other" ? "on" : ""} onClick={() => setTab("other")}>
            {t("nb.move.other")}
          </button>
        </div>
        {tab === "here" ? (
          <div className="nb-move-list">
            {sections.map((s) => {
              const st: DropTarget = { kind: "section", section: s.id };
              return (
                <div key={s.id}>
                  <button className={`nb-move-row section ${same(pick, st) ? "on" : ""}`} disabled={!ok(st)} onClick={() => setPick(st)}>
                    {sectionName(s, t)}
                  </button>
                  {visibleNodes(model.roots.get(s.id) ?? [], new Set()).map((n) => {
                    const tg: DropTarget = { kind: "into", id: n.page.id };
                    const self = ids.includes(n.page.id);
                    return (
                      <button
                        key={n.page.id}
                        className={`nb-move-row ${same(pick, tg) ? "on" : ""}`}
                        style={{ paddingLeft: 22 + n.depth * 14 }}
                        disabled={self || !ok(tg)}
                        onClick={() => setPick(tg)}
                      >
                        <span className="nb-icon">{n.page.type === "folder" ? folderIcon(n.page) : pageIcon(n.page)}</span>
                        {n.page.title || t("nb.untitled")}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="nb-move-other">
            <select value={other} onChange={(e) => setOther(e.target.value)}>
              <option value="">{t("nb.move.pickProject")}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {other && (
              <div className="nb-move-list">
                <button className={`nb-move-row section ${otherParent === "" ? "on" : ""}`} onClick={() => setOtherParent("")}>
                  {t("nb.move.top")}
                </button>
                {otherPages === null && <p className="muted small">{t("common.loading")}</p>}
                {otherModel &&
                  sectionList(otherProject!).flatMap((s) =>
                    visibleNodes(otherModel.roots.get(s.id) ?? [], new Set()).map((n) => (
                      <button
                        key={n.page.id}
                        className={`nb-move-row ${otherParent === n.page.id ? "on" : ""}`}
                        style={{ paddingLeft: 22 + n.depth * 14 }}
                        onClick={() => setOtherParent(n.page.id)}
                      >
                        <span className="nb-icon">{n.page.type === "folder" ? folderIcon(n.page) : pageIcon(n.page)}</span>
                        {n.page.title || t("nb.untitled")}
                      </button>
                    )),
                  )}
              </div>
            )}
          </div>
        )}
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button
            className="btn primary"
            disabled={tab === "here" ? !pick : !other}
            onClick={() => (tab === "here" ? pick && onMoveHere(pick) : onMoveToProject(other, otherParent))}
          >
            {t("nb.move.confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
