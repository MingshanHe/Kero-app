import { useEffect, useMemo, useState } from "react";
import { Waypoints } from "lucide-react";
import { GraphCanvas, type ViewLink, type ViewNode } from "./GraphCanvas";
import { DEFAULT_FORCES, filterGraph, KIND_COLOR, loadGraph, nodeHref, nodeTitle, onGraphChanged } from "../lib/kgraph";
import { openKeroHref } from "../lib/notebook";
import type { KGraph, KNodeKind } from "../lib/types";
import { useI18n } from "../i18n";

const ALL: KNodeKind[] = ["paper", "page", "idea", "journal", "weekly", "project", "card", "review", "submission"];
const FORCES = { ...DEFAULT_FORCES, distance: 45, center: 0.12 };

/** Small graph of what a paper / page / idea is connected to (Obsidian's "local graph"). */
export function LocalGraph({ id, height = 200 }: { id: string; height?: number }) {
  const { t } = useI18n();
  const [data, setData] = useState<KGraph | null>(null);
  const [depth, setDepth] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = (force: boolean) =>
      loadGraph(force)
        .then((g) => alive && setData(g))
        .catch(() => {});
    void load(false);
    const un = onGraphChanged(() => void load(true));
    return () => {
      alive = false;
      un();
    };
  }, []);

  const view = useMemo(() => {
    if (!data) return null;
    const g = filterGraph(data, { query: "", kinds: ALL, tags: false, authors: false, citations: false, orphans: true, neighbors: false, center: id, depth });
    if (!g.nodes.some((n) => n.id === id)) return null;
    const index = new Map(g.nodes.map((n, i) => [n.id, i]));
    const nodes: ViewNode[] = g.nodes.map((n) => ({
      id: n.id,
      label: nodeTitle(n),
      color: KIND_COLOR[n.kind],
      r: n.id === id ? 7 : 4 + Math.min(5, Math.sqrt(g.degree.get(n.id) ?? 0)),
    }));
    const links: ViewLink[] = g.edges.map((e) => ({ s: index.get(e.s)!, t: index.get(e.t)!, dashed: e.kind === "project" || e.kind === "parent" }));
    return { nodes, links, count: g.nodes.length - 1 };
  }, [data, id, depth]);

  if (!view || view.count === 0) return null;

  return (
    <div className="local-graph">
      <div className="local-graph-head small">
        <Waypoints size={13} />
        <span>{t("kg.localTitle", { n: view.count })}</span>
        <span className="spacer" />
        <select value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
          {[1, 2].map((d) => (
            <option key={d} value={d}>
              {t("kg.depth", { n: d })}
            </option>
          ))}
        </select>
        <button className="link small" onClick={() => openKeroHref(`kero://graph/${id}`)}>
          {t("kg.openInGraph")}
        </button>
      </div>
      <div style={{ height }}>
        <GraphCanvas
          nodes={view.nodes}
          links={view.links}
          forces={FORCES}
          labelZoom={0.9}
          controls={false}
          selected={selected ?? id}
          onSelect={setSelected}
          onOpen={(nid) => {
            const href = nodeHref(nid);
            if (href && nid !== id) openKeroHref(href);
          }}
        />
      </div>
    </div>
  );
}
