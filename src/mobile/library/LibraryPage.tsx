// The library: search, collections as chips, and the list of papers.
import { useMemo, useState } from "react";
import { LibraryBig, Plus, Search, Star } from "lucide-react";
import { collectionTree, descendantIds, visibleRows } from "../../lib/collections";
import type { PaperMeta } from "../../lib/types";
import { useI18n } from "../../i18n";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { Chips, Empty, IconBtn, Item, List, Loading, Page, Tag } from "../ui";
import { LIB_KEY, loadLibrary, STATUS_LABEL, STATUS_TONE, statusOf, titleOf } from "./data";
import { PaperPage } from "./PaperPage";
import { AddPage } from "./AddPage";

type Sort = "added" | "year";
const SORT_KEY = "kero.m.library.sort";
/** Papers drawn at once (more on request). */
const STEP = 150;

function savedSort(): Sort {
  try {
    return localStorage.getItem(SORT_KEY) === "year" ? "year" : "added";
  } catch {
    return "added";
  }
}

export function LibraryPage() {
  const { t } = useI18n();
  const nav = useNav();
  const { data, loading, error } = useLoad(LIB_KEY, loadLibrary);
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("all");
  const [sort, setSort] = useState<Sort>(savedSort);
  const [limit, setLimit] = useState(STEP);

  const papers = data?.papers ?? [];
  const collections = data?.collections ?? [];

  // Each collection with everything under it.
  const scope = useMemo(() => new Map(collections.map((c) => [c.id, new Set(descendantIds(collections, c.id))])), [collections]);
  const inGroup = (p: PaperMeta, g: string) => {
    if (g === "unread") return statusOf(p) === "unread";
    if (g === "fav") return p.favorite;
    if (g.startsWith("c:")) {
      const ids = scope.get(g.slice(2));
      return !!ids && p.collections.some((x) => ids.has(x));
    }
    return true;
  };

  const chips = useMemo(
    () => [
      { id: "all", label: t("k.library.all"), n: papers.length },
      { id: "unread", label: t("lib.status.unread"), n: papers.filter((p) => inGroup(p, "unread")).length },
      { id: "fav", label: t("k.library.fav"), n: papers.filter((p) => p.favorite).length },
      ...visibleRows(collectionTree(collections), new Set()).map((n) => ({
        id: `c:${n.c.id}`,
        label: n.depth > 0 ? `· ${n.c.name}` : n.c.name,
        n: papers.filter((p) => inGroup(p, `c:${n.c.id}`)).length,
      })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [papers, collections, scope, t],
  );
  // A collection deleted on the computer while its chip was chosen.
  const current = chips.some((c) => c.id === group) ? group : "all";

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = papers.filter((p) => {
      if (!inGroup(p, current)) return false;
      if (!needle) return true;
      return [p.title, p.authors.join(" "), p.venue, String(p.year ?? ""), p.tags.join(" ")].join(" ").toLowerCase().includes(needle);
    });
    return list.sort((a, b) => (sort === "year" ? (b.year ?? 0) - (a.year ?? 0) : 0) || b.addedAt.localeCompare(a.addedAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [papers, current, q, sort, scope]);

  const pickSort = (s: Sort) => {
    setSort(s);
    try {
      localStorage.setItem(SORT_KEY, s);
    } catch {
      /* not kept */
    }
  };

  const authorsShort = (p: PaperMeta) => (p.authors.length > 2 ? t("k.library.etal", { a: p.authors[0] }) : p.authors.join(", "));
  const sub = (p: PaperMeta) => [authorsShort(p), [p.venue, p.year ?? ""].filter(Boolean).join(" ")].filter(Boolean).join(" · ");

  return (
    <Page title={t("k.mod.library")} right={<IconBtn icon={<Plus size={20} />} label={t("k.library.add")} tone="tint" onClick={() => nav.push(() => <AddPage />)} />}>
      {!data && loading ? (
        <Loading />
      ) : !data ? (
        <Empty icon={<LibraryBig size={30} />} title={t("k.library.loadFailed")} body={error ?? undefined} />
      ) : papers.length === 0 ? (
        <Empty icon={<LibraryBig size={30} />} title={t("k.library.empty")} body={t("k.library.emptyBody")} />
      ) : (
        <>
          <div className="k-search k-library-search">
            <Search size={17} />
            <input
              value={q}
              placeholder={t("k.library.search")}
              enterKeyHint="search"
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(e) => {
                setQ(e.target.value);
                setLimit(STEP);
              }}
            />
          </div>
          <Chips
            value={current}
            options={chips}
            onChange={(g) => {
              setGroup(g);
              setLimit(STEP);
            }}
          />
          <div className="k-library-bar">
            <span>{t("k.library.count", { n: visible.length })}</span>
            <span className="k-library-sort">
              <button className={sort === "added" ? "on" : ""} onClick={() => pickSort("added")}>
                {t("k.library.sortAdded")}
              </button>
              <button className={sort === "year" ? "on" : ""} onClick={() => pickSort("year")}>
                {t("k.library.sortYear")}
              </button>
            </span>
          </div>
          {visible.length === 0 ? (
            <Empty title={t("k.library.none")} />
          ) : (
            <List>
              {visible.slice(0, limit).map((p) => (
                <Item
                  key={p.id}
                  title={titleOf(p)}
                  sub={sub(p)}
                  onClick={() => nav.push(() => <PaperPage id={p.id} />)}
                  trail={
                    <span className="k-library-trail">
                      {p.favorite && <Star size={15} className="k-library-star" fill="currentColor" />}
                      <Tag tone={STATUS_TONE[statusOf(p)]}>{t(STATUS_LABEL[statusOf(p)])}</Tag>
                    </span>
                  }
                />
              ))}
            </List>
          )}
          {visible.length > limit && (
            <button className="k-linkbtn k-library-more" onClick={() => setLimit((n) => n + STEP)}>
              {t("k.library.more", { n: Math.min(STEP, visible.length - limit) })}
            </button>
          )}
        </>
      )}
    </Page>
  );
}
