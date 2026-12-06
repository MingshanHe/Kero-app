// Search on the phone: one field, results as you type, grouped by what they
// are. The full-text index (journal, ideas, papers, projects…) is asked after a
// short pause; to-dos and expenses are searched in memory. A result opens a small
// read-only page (HitPage).
import "./search.css";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, CircleCheckBig, Clock, Folder, Lightbulb, NotebookPen, Receipt, Search, Send, X, type LucideIcon } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { EXPENSES_DIR, toExpense } from "../../lib/expenses";
import type { SearchHit } from "../../lib/types";
import type { HubModule } from "../modules";
import { useM } from "../context";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { Empty, Item, List, Loading, Page, Sec } from "../ui";
import { buildResults, GROUPS, markIn, type Group, type Result } from "./find";
import { HitPage } from "./HitPage";

const GROUP_ICON: Record<Group, LucideIcon> = {
  journal: NotebookPen,
  ideas: Lightbulb,
  papers: BookOpen,
  projects: Folder,
  submissions: Send,
  todo: CircleCheckBig,
  expenses: Receipt,
};
/** Groups that hold several kinds of things: each line says which it is. */
const MIXED: Group[] = ["journal", "papers", "projects", "todo"];
/** Lines of a group before "all". */
const SHORT = 5;

const RECENT_KEY = "kero.m.search.recent";

function readRecent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

function writeRecent(list: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

/** Text with its matches (between \u0001 and \u0002) highlighted. */
function Marked({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let rest = text;
  let i = 0;
  while (rest.length) {
    const a = rest.indexOf("\u0001");
    if (a < 0) {
      parts.push(rest);
      break;
    }
    const b = rest.indexOf("\u0002", a);
    parts.push(rest.slice(0, a));
    parts.push(
      <mark key={i++} className="k-search-mark">
        {rest.slice(a + 1, b < 0 ? undefined : b)}
      </mark>,
    );
    rest = b < 0 ? "" : rest.slice(b + 1);
  }
  return <>{parts}</>;
}

function SearchPage() {
  const { t, lang } = useI18n();
  const m = useM();
  const nav = useNav();
  const [q, setQ] = useState("");
  /** What was last searched for: `q` after a pause in typing. */
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [full, setFull] = useState<Group | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // Expenses are not in the index: their titles and shops are searched here.
  const expenses = useLoad("search.expenses", async () => (await api.recordsList(EXPENSES_DIR)).map(toExpense));

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    const id = window.setTimeout(() => setTerm(q.trim()), 250);
    return () => window.clearTimeout(id);
  }, [q]);

  useEffect(() => {
    setFull(null);
    if (!term) {
      setHits([]);
      setError(null);
      setBusy(false);
      return;
    }
    let alive = true;
    setBusy(true);
    api
      .search(term)
      .then((h) => {
        if (!alive) return;
        setHits(h);
        setError(null);
      })
      .catch((e) => {
        if (!alive) return;
        setHits([]);
        setError(errorText(e));
      })
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [term]);

  const results = useMemo(() => (term ? buildResults(term, hits, m.data, expenses.data ?? [], { t, lang }) : []), [term, hits, m.data, expenses.data, t, lang]);
  const groups = GROUPS.map((g) => ({ g, list: results.filter((r) => r.group === g) })).filter((x) => x.list.length > 0);

  const remember = (text: string) => {
    const s = text.trim();
    if (!s) return;
    const next = [s, ...recent.filter((x) => x !== s)].slice(0, 8);
    setRecent(next);
    writeRecent(next);
  };
  const open = (r: Result) => {
    remember(term);
    nav.push(() => <HitPage result={r} />);
  };

  const typed = q.trim();
  const box = (
    <form
      className="k-search k-search-box"
      onSubmit={(e) => {
        e.preventDefault();
        remember(q);
        input.current?.blur();
      }}
    >
      <Search size={17} />
      <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("k.search.placeholder")} autoFocus autoCapitalize="off" autoCorrect="off" enterKeyHint="search" />
      {q && (
        <button
          type="button"
          aria-label={t("k.search.clear")}
          onClick={() => {
            setQ("");
            input.current?.focus();
          }}
        >
          <X size={16} />
        </button>
      )}
    </form>
  );

  return (
    <Page title={box}>
      {!typed ? (
        recent.length > 0 ? (
          <Sec
            title={t("k.search.recent")}
            action={
              <button
                onClick={() => {
                  setRecent([]);
                  writeRecent([]);
                }}
              >
                {t("k.search.clearRecent")}
              </button>
            }
          >
            <List>
              {recent.map((r) => (
                <Item key={r} lead={<Clock size={18} />} title={r} onClick={() => setQ(r)} />
              ))}
            </List>
          </Sec>
        ) : (
          <Empty icon={<Search size={36} />} title={t("k.search.hintTitle")} body={t("k.search.hint")} />
        )
      ) : groups.length > 0 ? (
        <div className="k-search-results">
          {groups.map(({ g, list }) => {
            const Icon = GROUP_ICON[g];
            const all = full === g || list.length <= SHORT;
            return (
              <Sec key={g} title={t(`k.search.g.${g}` as TKey)} action={all ? undefined : <button onClick={() => setFull(g)}>{t("k.search.all", { n: list.length })}</button>}>
                <List>
                  {(all ? list : list.slice(0, SHORT)).map((r) => (
                    <Item
                      key={r.id}
                      lead={<Icon size={19} />}
                      title={<Marked text={markIn(r.title, term)} />}
                      sub={r.snippet ? <Marked text={r.snippet} /> : undefined}
                      value={MIXED.includes(g) ? t(r.kind) : undefined}
                      onClick={() => open(r)}
                    />
                  ))}
                </List>
              </Sec>
            );
          })}
        </div>
      ) : busy || typed !== term ? (
        <Loading />
      ) : (
        <Empty icon={<Search size={36} />} title={t("k.search.none")} body={error ?? t("k.search.noneBody")} />
      )}
    </Page>
  );
}

export const searchModule: HubModule = {
  id: "search",
  icon: Search,
  title: "k.mod.search",
  hidden: true,
  open: (nav) => nav.push(() => <SearchPage />),
};
