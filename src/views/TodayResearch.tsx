import { useEffect, useMemo, useState } from "react";
import { BellRing, CalendarRange, Lightbulb, Play, Receipt, Shuffle, Timer } from "lucide-react";
import { api } from "../lib/api";
import { checkIfDue, loadState, type FeedItem } from "../lib/feeds";
import { minutesByDay, onSession, sessionsBetween, startFocus, useFocus, mmss, remainingMs } from "../lib/focus";
import { fromIdea, IDEAS_DIR, REVIEWS_DIR, toIdea } from "../lib/notebook";
import { anniversaries, useMarks } from "../lib/marks";
import { EXPENSES_DIR, isPending, moneyList, toExpense, totals as expenseTotals } from "../lib/expenses";
import type { Idea, JumpTarget, ViewId } from "../lib/types";
import { useI18n } from "../i18n";

const pad = (n: number) => String(n).padStart(2, "0");
const ymdOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Research widgets on the Today page: review reminder, focus, new papers, an idea to revisit. */
export function TodayResearch({ go }: { go: (view: ViewId, jump?: { kind: JumpTarget["kind"]; key: string }) => void }) {
  const { t, fmt, lang } = useI18n();
  const focus = useFocus();
  const [focusMin, setFocusMin] = useState<{ min: number; n: number } | null>(null);
  const [feed, setFeed] = useState<FeedItem[] | null>(null);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [shift, setShift] = useState(0);
  const [reviewDue, setReviewDue] = useState<{ key: string; label: string } | null>(null);
  const today = ymdOf(new Date());
  const [owed, setOwed] = useState<{ todo: number; process: number; rejected: number; amount: string } | null>(null);

  useEffect(() => {
    const load = () =>
      void sessionsBetween(today, today).then((s) => setFocusMin({ min: minutesByDay(s).get(today) ?? 0, n: s.length }));
    load();
    return onSession(load);
  }, [today]);

  useEffect(() => {
    let alive = true;
    void loadState().then((s) => alive && setFeed(s.items.filter((i) => i.state === "new")));
    void checkIfDue(() => api.libraryList()).then((r) => alive && r && setFeed(r.state.items.filter((i) => i.state === "new")));
    api
      .recordsList(IDEAS_DIR)
      .then((rs) => alive && setIdeas(rs.map(toIdea)))
      .catch(() => {});
    // Reimbursements still waiting (yours, not paid back yet).
    api
      .recordsList(EXPENSES_DIR)
      .then((rs) => {
        const out = rs.map(toExpense).filter(isPending);
        if (!alive || !out.length) return;
        setOwed({
          todo: out.filter((e) => e.status === "draft").length,
          process: out.filter((e) => e.status === "submitted" || e.status === "approved").length,
          rejected: out.filter((e) => e.status === "rejected").length,
          amount: moneyList(expenseTotals(out), "pending", lang, out[0].currency),
        });
      })
      .catch(() => {});
    // Month-end (or first days of the next month): offer the monthly review.
    const d = new Date();
    const target = d.getDate() >= 25 ? d : d.getDate() <= 3 ? new Date(d.getFullYear(), d.getMonth() - 1, 1) : null;
    if (target) {
      const key = `${target.getFullYear()}-${pad(target.getMonth() + 1)}`;
      api
        .recordsList(REVIEWS_DIR)
        .then((rs) => alive && !rs.some((r) => r.id === key && r.body.trim()) && setReviewDue({ key, label: fmt.month(target) }))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One idea a day that hasn't been touched for a week (spark / think).
  const resurfaced = useMemo(() => {
    const week = Date.now() - 7 * 86400_000;
    const pool = ideas.filter((i) => (i.status === "spark" || i.status === "think") && new Date(i.updatedAt || i.createdAt).getTime() < week);
    const list = pool.length ? pool : ideas.filter((i) => i.status === "spark" || i.status === "think");
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => a.id.localeCompare(b.id));
    return sorted[(hash(today) + shift) % sorted.length];
  }, [ideas, today, shift]);

  const shelve = async (i: Idea) => {
    const next = { ...i, status: "shelved" as const, updatedAt: new Date().toISOString() };
    setIdeas((xs) => xs.map((x) => (x.id === i.id ? next : x)));
    await api.recordSave(IDEAS_DIR, fromIdea(next)).catch(() => {});
  };

  const running = focus.phase !== "idle";
  const { marks } = useMarks();
  const annis = useMemo(() => anniversaries(marks, new Date(), 7), [marks]);

  return (
    <>
      {annis.length > 0 && (
        <div className="anniversaries">
          {annis.map((a) => (
            <button key={`${a.date}-${a.inDays}`} className={`anniversary ${a.inDays === 0 ? "today" : ""}`} onClick={() => go("journal", { kind: "journal", key: a.date })}>
              <span className="anni-emoji">{a.mark.emoji}</span>
              <span className="grow">
                <b>{a.inDays === 0 ? t("mark.todayYears", { n: a.years }) : t("mark.inDays", { d: a.inDays, n: a.years })}</b>
                {a.mark.label ? ` · ${a.mark.label}` : ""}
              </span>
              <span className="muted small">{a.date}</span>
            </button>
          ))}
        </div>
      )}
      {owed && (
        <div className="banner info exp-today">
          <Receipt size={15} />
          <span className="grow">
            {t("exp.todayOwed", { amount: owed.amount })}
            {owed.todo > 0 && ` · ${t("exp.todayTodo", { n: owed.todo })}`}
            {owed.process > 0 && ` · ${t("exp.todayProcess", { n: owed.process })}`}
            {owed.rejected > 0 && <b className="exp-today-rej"> · {t("exp.todayRejected", { n: owed.rejected })}</b>}
          </span>
          <button className="btn small" onClick={() => go("expenses", { kind: "expense", key: "outstanding" })}>
            {t("today.open")}
          </button>
        </div>
      )}
      {reviewDue && (
        <div className="banner info review-due">
          <CalendarRange size={15} />
          <span className="grow">{t("today.reviewDue", { month: reviewDue.label })}</span>
          <button className="btn small primary" onClick={() => go("journal", { kind: "review", key: reviewDue.key })}>
            {t("today.reviewOpen")}
          </button>
          <button className="icon-btn" onClick={() => setReviewDue(null)}>
            ×
          </button>
        </div>
      )}
      <div className="today-grid today-research">
        <section className="card">
          <div className="card-head">
            <h3>
              <Timer size={15} /> {t("today.focus")}
            </h3>
          </div>
          <div className="today-focus">
            <div>
              <b className="big-num">{focusMin?.min ?? 0}</b> <span className="muted small">min</span>
              <div className="muted small">{t("today.focusSessions", { n: focusMin?.n ?? 0 })}</div>
            </div>
            <span className="spacer" />
            {running ? (
              <span className="chip on">
                {focus.phase === "focus" ? "🍅" : "☕"} {mmss(remainingMs(focus))}
              </span>
            ) : (
              <button className="btn small primary" onClick={() => startFocus()}>
                <Play size={13} /> {t("focus.startN", { n: focus.config.focusMin })}
              </button>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h3>
              <BellRing size={15} /> {t("today.newPapers")}
            </h3>
            <span className="spacer" />
            <button className="link" onClick={() => go("library", { kind: "feeds", key: "" })}>
              {t("today.open")}
            </button>
          </div>
          {feed === null ? null : feed.length === 0 ? (
            <p className="muted small">{t("today.noNewPapers")}</p>
          ) : (
            <>
              <p className="small">{t("today.newPapersN", { n: feed.length })}</p>
              {feed.slice(0, 4).map((p) => (
                <div className="today-row" key={p.key}>
                  <span className="grow ellipsis" title={p.title}>
                    {p.title}
                  </span>
                  <span className="muted small">{p.date?.slice(5) ?? ""}</span>
                </div>
              ))}
            </>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h3>
              <Lightbulb size={15} /> {t("today.idea")}
            </h3>
            <span className="spacer" />
            <button className="link" onClick={() => go("ideas")}>
              {t("today.open")}
            </button>
          </div>
          {resurfaced ? (
            <div className="today-idea">
              <button className="link idea-title" onClick={() => go("ideas", { kind: "idea", key: resurfaced.id })}>
                {resurfaced.title || resurfaced.body.slice(0, 60)}
              </button>
              {resurfaced.body && <p className="muted small clamp3">{resurfaced.body.replace(/[#>*`[\]()]/g, "").slice(0, 220)}</p>}
              <div className="row gap">
                <button className="btn tiny" onClick={() => go("ideas", { kind: "idea", key: resurfaced.id })}>
                  {t("today.ideaThink")}
                </button>
                <button className="btn tiny ghost" onClick={() => void shelve(resurfaced)}>
                  {t("today.ideaShelve")}
                </button>
                <button className="icon-btn" title={t("today.ideaAnother")} onClick={() => setShift((s) => s + 1)}>
                  <Shuffle size={13} />
                </button>
              </div>
            </div>
          ) : (
            <p className="muted small">{t("today.noIdeas")}</p>
          )}
        </section>
      </div>
    </>
  );
}
