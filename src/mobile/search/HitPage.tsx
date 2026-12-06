// What a search result opens: a small read-only page with the thing's title,
// a few facts and its text. It reads the data itself (no other phone module is
// involved), so every kind of result opens the same way.
import { useI18n, type Lang, type TFn, type TKey } from "../../i18n";
import { api } from "../../lib/api";
import { fromYmd } from "../../lib/dates";
import { money, statusLabel, type Expense } from "../../lib/expenses";
import { msDir, toManuscript } from "../../lib/manuscripts";
import { IDEAS_DIR, pagesDir, REVIEWS_DIR, toIdea, toPage } from "../../lib/notebook";
import { cardsDir, SUBMISSIONS_DIR, toCard, toSubmission } from "../../lib/records";
import type { SearchHit } from "../../lib/types";
import { useM } from "../context";
import type { DueItem, MobileData } from "../data";
import { Markdown } from "../Markdown";
import { useLoad } from "../store";
import { Card, Empty, Loading, Note, Page, Sec } from "../ui";
import type { Result, Target } from "./find";

interface Detail {
  title: string;
  facts: { label: string; value: string }[];
  sections: { title?: string; text: string }[];
}

interface Ctx {
  t: TFn;
  lang: Lang;
  /** "2026-12-08" as a date in the user's language. */
  day: (s: string) => string;
  longDay: (s: string) => string;
  data: MobileData;
}

const fact = (label: string, value: string | null | undefined) => (value && value.trim() ? [{ label, value }] : []);
const section = (text: string | null | undefined, title?: string) => (text && text.trim() ? [{ title, text }] : []);

/** Something the index knows (or the same kind found in memory); null when it is not on this phone. */
async function loadDoc(kind: SearchHit["kind"], key: string, c: Ctx): Promise<Detail | null> {
  const { t, data } = c;
  // Things inside a project have the key "<project>/<id>".
  const [pid, rid = ""] = key.split("/");
  const project = (id: string) => fact(t("k.search.f.project"), data.projects.find((p) => p.id === id)?.name);

  if (kind === "journal") {
    const text = await api.journalRead(key);
    return text === null ? null : { title: c.longDay(key), facts: [], sections: section(text) };
  }
  if (kind === "weekly") {
    const text = await api.weeklyRead(key);
    return text === null ? null : { title: key, facts: [], sections: section(text) };
  }
  if (kind === "review") {
    const r = (await api.recordsList(REVIEWS_DIR)).find((x) => x.id === key);
    if (!r) return null;
    return { title: typeof r.meta.title === "string" && r.meta.title ? r.meta.title : key, facts: [], sections: section(r.body) };
  }
  if (kind === "paper" || kind === "paper-notes" || kind === "paper-annotations") {
    const p = (await api.libraryList()).find((x) => x.id === key);
    if (!p) return null;
    const notes = section(await api.paperNotesRead(key).catch(() => null), t("k.search.f.notes"));
    const abstract = section(p.abstract, t("k.search.f.abstract"));
    return {
      title: p.title,
      facts: [
        ...fact(t("k.search.f.authors"), p.authors.join(", ")),
        ...fact(t("k.search.f.venue"), [p.venue, p.year ? String(p.year) : ""].filter(Boolean).join(" · ")),
        ...fact(t("k.search.f.tags"), p.tags.join(" · ")),
      ],
      // Found in the notes: the notes come first.
      sections: kind === "paper" ? [...abstract, ...notes] : [...notes, ...abstract],
    };
  }
  if (kind === "project") {
    const p = data.projects.find((x) => x.id === key) ?? (await api.projectsList()).find((x) => x.id === key);
    if (!p) return null;
    const notes = await api.projectNotesRead(key).catch(() => "");
    return {
      title: p.name,
      facts: [...fact(t("k.search.f.question"), p.question), ...fact(t("k.search.f.keywords"), (p.keywords ?? []).join(" · "))],
      sections: [...section(p.description, t("k.search.f.about")), ...section(notes, t("k.search.f.notes"))],
    };
  }
  if (kind === "card") {
    const r = (await api.recordsList(cardsDir(pid))).find((x) => x.id === rid);
    if (!r) return null;
    const card = toCard(r);
    return {
      title: card.title,
      facts: [...project(pid), ...fact(t("k.search.f.due"), c.day(card.due)), ...fact(t("k.search.f.tags"), card.labels.join(" · "))],
      sections: section(card.body),
    };
  }
  if (kind === "page") {
    const r = (await api.recordsList(pagesDir(pid))).find((x) => x.id === rid);
    if (!r) return null;
    const page = toPage(r);
    const exp = page.exp;
    return {
      title: page.title,
      facts: [...project(pid), ...(exp ? fact(t("k.search.f.date"), [c.day(exp.date), exp.end ? c.day(exp.end) : ""].filter(Boolean).join(" → ")) : [])],
      sections: [...(exp ? [...section(exp.goal, t("exp.goal")), ...section(exp.result, t("exp.result")), ...section(exp.conclusion, t("exp.conclusion"))] : []), ...section(page.body)],
    };
  }
  if (kind === "manuscript") {
    const r = (await api.recordsList(msDir(pid))).find((x) => x.id === rid);
    if (!r) return null;
    const ms = toManuscript(r);
    return {
      title: ms.title,
      facts: [...project(pid), ...fact(t("k.search.f.venue"), ms.venue), ...fact(t("k.search.f.authors"), ms.authors.join(", "))],
      sections: section(ms.body),
    };
  }
  if (kind === "idea") {
    const idea = data.ideas.find((x) => x.id === key) ?? (await api.recordsList(IDEAS_DIR)).map(toIdea).find((x) => x.id === key);
    if (!idea) return null;
    return {
      title: idea.title || t("nb.untitled"),
      facts: [...fact(t("k.search.f.status"), t(`idea.status.${idea.status}` as TKey)), ...fact(t("k.search.f.tags"), idea.tags.join(" · "))],
      sections: section(idea.body),
    };
  }
  // A submission.
  const sub = data.submissions.find((x) => x.id === key) ?? (await api.recordsList(SUBMISSIONS_DIR)).map(toSubmission).find((x) => x.id === key);
  if (!sub) return null;
  return {
    title: sub.title || sub.venue || t("nb.untitled"),
    facts: [...fact(t("k.search.f.venue"), sub.venue), ...fact(t("k.search.f.status"), t(`sub.status.${sub.status}` as TKey)), ...fact(t("k.search.f.due"), c.day(sub.deadline)), ...project(sub.projectId)],
    sections: section(sub.body),
  };
}

function dueDetail(item: DueItem, c: Ctx): Detail {
  const { t } = c;
  return {
    title: item.title,
    facts: [...fact(t("k.search.f.kind"), t(`m.kind.${item.kind}` as TKey)), ...fact(t("k.search.f.from"), item.sub), ...fact(t("k.search.f.due"), [c.day(item.due), item.time].filter(Boolean).join(" "))],
    sections: [],
  };
}

function expenseDetail(e: Expense, c: Ctx): Detail {
  const { t } = c;
  return {
    title: e.title || e.vendor || t("nb.untitled"),
    facts: [
      ...fact(t("k.search.f.amount"), money(e.amount, e.currency, c.lang)),
      ...fact(t("k.search.f.vendor"), e.vendor),
      ...fact(t("k.search.f.date"), c.day(e.date)),
      ...fact(t("k.search.f.status"), statusLabel(e.status, e.paidBy, t)),
      ...fact(t("k.search.f.project"), c.data.projects.find((p) => p.id === e.project)?.name),
      ...fact(t("k.search.f.fund"), e.fund),
      ...fact(
        t("k.search.f.items"),
        e.items
          .map((i) => i.name)
          .filter(Boolean)
          .join(", "),
      ),
    ],
    sections: section(e.notes, t("k.search.f.notes")),
  };
}

async function loadDetail(target: Target, c: Ctx): Promise<Detail | null> {
  if (target.type === "due") return dueDetail(target.item, c);
  if (target.type === "expense") return expenseDetail(target.expense, c);
  return loadDoc(target.kind, target.key, c);
}

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export function HitPage({ result }: { result: Result }) {
  const { t, fmt, lang } = useI18n();
  const m = useM();
  const ctx: Ctx = {
    t,
    lang,
    day: (s) => (isDay(s) ? fmt.date(fromYmd(s)) : s),
    longDay: (s) => (isDay(s) ? fmt.longDate(fromYmd(s)) : s),
    data: m.data,
  };
  const { data, loading, error } = useLoad<Detail | null>(`search.detail.${result.id}`, () => loadDetail(result.target, ctx));
  return (
    <Page title={t(result.kind)}>
      <div className="k-search-head">
        <h2>{data?.title || result.title}</h2>
      </div>
      {data ? (
        <>
          {data.facts.length > 0 && (
            <Card>
              {data.facts.map((f) => (
                <div key={f.label} className="k-search-fact">
                  <small>{f.label}</small>
                  <p>{f.value}</p>
                </div>
              ))}
            </Card>
          )}
          {data.sections.map((s, i) => (
            <Sec key={i} title={s.title}>
              <Card>
                <Markdown text={s.text} />
              </Card>
            </Sec>
          ))}
          {data.facts.length + data.sections.length === 0 && <Note>{t("k.search.nothingMore")}</Note>}
        </>
      ) : loading ? (
        <Loading />
      ) : (
        <Empty title={t("k.search.gone")} body={error ?? t("k.search.goneBody")} />
      )}
    </Page>
  );
}
