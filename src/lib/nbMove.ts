// Moving notebook pages (with everything under them) to another project.
//
// Files go from projects/A/pages to projects/B/pages with the same ids. Pictures and attachments
// they use are copied into B's assets (A keeps its copies, so undo puts everything back as it was).
// Links to the moved pages (kero://page/A/<id>) are rewritten in both projects; links elsewhere
// still work because opening a page link looks in other projects when the page isn't found.
// Story boxes in A that pointed at a moved page lose that link.
import { api } from "./api";
import { assetsDir, fromPage, pagesDir, toPage } from "./notebook";
import { isBuiltin, subtree, typeSection } from "./nbTree";
import type { NotePage, Project, StoryGraph } from "./types";

export interface MovePreview {
  /** Pages that move (the chosen ones and what's under them). */
  ids: string[];
  /** Top-level ones among them. */
  roots: string[];
  /** Story boxes in the source project that point at a moved page. */
  storyLinks: number;
}

export function previewMove(pages: NotePage[], project: Project, ids: string[]): MovePreview {
  const set = new Set(ids);
  // Drop ids that sit under another chosen one (they move with it).
  const roots = ids.filter((id) => {
    let p = pages.find((x) => x.id === id);
    const seen = new Set<string>();
    while (p && p.parent && !seen.has(p.parent)) {
      seen.add(p.parent);
      if (set.has(p.parent)) return false;
      p = pages.find((x) => x.id === p!.parent);
    }
    return true;
  });
  const all = [...new Set(roots.flatMap((id) => subtree(pages, id)))];
  const storyLinks = (project.story?.nodes ?? []).filter((n) => storyPages(n).some((p) => all.includes(p))).length;
  return { ids: all, roots, storyLinks };
}

/** Page ids a story box points at (old files: `page`, newer: `pages`). */
export function storyPages(n: { page?: string; pages?: string[] }): string[] {
  return [...new Set([...(n.pages ?? []), ...(n.page ? [n.page] : [])])];
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const replaceAll = (text: string, map: Map<string, string>) => {
  let out = text;
  for (const [a, b] of map) if (out.includes(a)) out = out.split(a).join(b);
  return out;
};

/** Apply text replacements to every string in a page (body, title, experiment / meeting fields). */
function rewrite(p: NotePage, map: Map<string, string>): NotePage {
  if (!map.size) return p;
  const json = JSON.stringify(p);
  const out = replaceAll(json, new Map([...map].map(([a, b]) => [JSON.stringify(a).slice(1, -1), JSON.stringify(b).slice(1, -1)])));
  return out === json ? p : (JSON.parse(out) as NotePage);
}

export interface MoveDone {
  moved: number;
  undo: () => Promise<void>;
}

export async function movePages(
  from: Project,
  to: Project,
  ids: string[],
  parent: string,
  patchFrom: (patch: Partial<Project>) => void,
): Promise<MoveDone> {
  const fromPages = (await api.recordsList(pagesDir(from.id))).map(toPage);
  const toPages = (await api.recordsList(pagesDir(to.id))).map(toPage);
  const pv = previewMove(fromPages, from, ids);
  const moving = fromPages.filter((p) => pv.ids.includes(p.id));
  const taken = new Set(toPages.map((p) => p.id));
  if (moving.some((p) => taken.has(p.id))) throw new Error("A page with the same id already exists in the target project.");

  // Links to the moved pages.
  const links = new Map(moving.map((p) => [`kero://page/${from.id}/${p.id}`, `kero://page/${to.id}/${p.id}`]));

  // Pictures and attachments: copy into the target's assets (new names), point the moved pages at them.
  const assetMap = new Map<string, string>();
  const names = new Set<string>();
  for (const p of moving) for (const m of JSON.stringify(p).matchAll(/assets\/([A-Za-z0-9._\-%]+)/g)) names.add(m[1]);
  for (const name of names) {
    try {
      const bytes = await api.assetBytes(assetsDir(from.id), decodeURIComponent(name));
      const rel = await api.assetWrite(assetsDir(to.id), decodeURIComponent(name), toBase64(bytes));
      assetMap.set(`assets/${name}`, rel);
    } catch {
      /* missing file: keep the reference as it is */
    }
  }

  // Top-level ones go at the end of the target spot.
  const siblings = toPages.filter((p) => (p.parent || "") === parent);
  let order = siblings.length ? Math.max(...siblings.map((s) => s.order)) + 10 : 0;
  const placed = moving.map((p) => {
    let q = rewrite(rewrite(p, links), assetMap);
    if (pv.roots.includes(p.id)) {
      // Custom categories don't exist in the other project; built-in ones do.
      const section = !parent && p.section && isBuiltin(p.section) && p.section !== typeSection(p.type) ? p.section : undefined;
      q = { ...q, parent, section, order };
      order += 10;
    }
    return q;
  });
  for (const p of placed) await api.recordSave(pagesDir(to.id), fromPage(p));
  for (const p of moving) await api.recordDelete(pagesDir(from.id), p.id);

  // Links in the pages that stay (both projects).
  const rewritten: { pid: string; before: NotePage }[] = [];
  for (const [pid, list] of [
    [from.id, fromPages.filter((p) => !pv.ids.includes(p.id))],
    [to.id, toPages],
  ] as const) {
    for (const p of list) {
      const q = rewrite(p, links);
      if (q !== p) {
        rewritten.push({ pid, before: p });
        await api.recordSave(pagesDir(pid), fromPage(q));
      }
    }
  }

  // Story boxes in the source project.
  const story = from.story;
  if (story && pv.storyLinks) {
    const next: StoryGraph = {
      ...story,
      nodes: story.nodes.map((n) => {
        const keep = storyPages(n).filter((id) => !pv.ids.includes(id));
        return { ...n, page: keep[0], pages: keep.length ? keep : undefined };
      }),
    };
    patchFrom({ story: next });
  }

  return {
    moved: moving.length,
    undo: async () => {
      for (const p of placed) await api.recordDelete(pagesDir(to.id), p.id);
      for (const p of moving) await api.recordSave(pagesDir(from.id), fromPage(p));
      for (const r of rewritten) await api.recordSave(pagesDir(r.pid), fromPage(r.before));
      if (story && pv.storyLinks) patchFrom({ story });
    },
  };
}

/** Which project a page lives in (for links to pages that were moved): `prefer` first, then all. */
export async function findPageProject(id: string, prefer: string, projects: Project[]): Promise<string | null> {
  const order = [prefer, ...projects.map((p) => p.id).filter((x) => x !== prefer)];
  for (const pid of order) {
    try {
      const list = await api.recordsList(pagesDir(pid));
      if (list.some((r) => r.id === id)) return pid;
    } catch {
      /* skip */
    }
  }
  return null;
}
