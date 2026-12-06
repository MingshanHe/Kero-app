// My cards: the owner's own small cards (no code) on Today and on this page,
// and where they are made, changed and put in order.
import "./cards.css";
import { useState } from "react";
import { isValid } from "date-fns";
import { ArrowDown, ArrowUp, CalendarDays, Check, CircleCheckBig, Coffee, ExternalLink, LayoutGrid, Lightbulb, Minus, NotebookPen, PenLine, Plus, ReceiptText, Trash2, type LucideIcon } from "lucide-react";
import { useI18n, type TKey } from "../../i18n";
import { api, errorText } from "../../lib/api";
import { fromYmd } from "../../lib/dates";
import { useM } from "../context";
import { Markdown } from "../Markdown";
import type { HubModule } from "../modules";
import { useNav } from "../nav";
import { Btn, Empty, Field, IconBtn, Item, List, Loading, Note, Page, Sec, Segmented, Stat, Toggle, toast } from "../ui";
import {
  blankCard,
  bumpCounter,
  cardReady,
  CARD_TYPES,
  cleanUrl,
  counterValue,
  daysLeft,
  habitDone,
  habitStreak,
  habitWeek,
  PRESET_KINDS,
  shortUrl,
  toggleHabit,
  useCards,
  type CardType,
  type CounterCard,
  type MyCard,
  type PresetKind,
  type Where,
} from "./model";

const TYPE_ICON: Record<CardType, LucideIcon> = { countdown: CalendarDays, counter: Coffee, habit: CircleCheckBig, note: NotebookPen, link: ExternalLink, capture: PenLine };
const KIND_ICON: Record<PresetKind, LucideIcon> = { idea: Lightbulb, note: PenLine, todo: CircleCheckBig, expenses: ReceiptText };
const KIND_LABEL: Record<PresetKind, TKey> = { idea: "m.cap.idea", note: "m.cap.note", todo: "m.cap.todo", expenses: "k.mod.expenses" };
const WHERE_LABEL: Record<Where, TKey> = { today: "k.cards.where.today", hub: "k.cards.where.hub", both: "k.cards.where.both" };
const typeName = (type: CardType) => `k.cards.type.${type}` as TKey;
const typeHint = (type: CardType) => `k.cards.hint.${type}` as TKey;
const titlePh = (type: CardType) => `k.cards.ph.${type}` as TKey;

// ---------------------------------------------------------------- one card

/**
 * A card as it looks on Today. `onChange` gets the card with its new state (a counter
 * tapped, a habit ticked). `still`: a preview, its link or shortcut does not open.
 */
function CardTile({ card, onChange, still }: { card: MyCard; onChange: (c: MyCard) => void; still?: boolean }) {
  const { t, fmt } = useI18n();
  const m = useM();
  const title = card.title.trim() || t(typeName(card.type));
  switch (card.type) {
    case "countdown": {
      const n = daysLeft(card);
      const d = fromYmd(card.date);
      return <Stat label={title} value={n === 0 ? t("k.cards.cd.today") : n > 0 ? t("k.cards.cd.left", { n }) : t("k.cards.cd.passed", { n: -n })} sub={isValid(d) ? fmt.date(d) : undefined} />;
    }
    case "counter": {
      const v = counterValue(card);
      return (
        <div className="k-card k-stat k-cards-tile">
          <div className="k-stat-label">{title}</div>
          <div className="k-stat-value k-num">
            {v}
            {card.unit && <small className="k-cards-unit">{card.unit}</small>}
          </div>
          <div className="k-cards-steps">
            <button className="k-cards-round" onClick={() => onChange(bumpCounter(card, -card.step))} disabled={v <= 0} aria-label={t("k.cards.minus")}>
              <Minus size={18} />
            </button>
            <button className="k-cards-round fill" onClick={() => onChange(bumpCounter(card, card.step))} aria-label={t("k.cards.plus")}>
              <Plus size={18} />
            </button>
          </div>
        </div>
      );
    }
    case "habit": {
      const done = habitDone(card);
      const streak = habitStreak(card);
      return (
        <div className="k-card k-stat k-cards-tile">
          <div className="k-stat-label">{title}</div>
          <div className="k-stat-value">{streak ? t("k.cards.habit.streak", { n: streak }) : t("k.cards.habit.start")}</div>
          <div className="k-cards-week" aria-hidden>
            {habitWeek(card).map((d) => (
              <i key={d.day} className={d.done ? "on" : undefined} />
            ))}
          </div>
          <button className={`k-cards-check${done ? " on" : ""}`} onClick={() => onChange(toggleHabit(card))} aria-pressed={done}>
            {done && <Check size={16} strokeWidth={2.6} />}
            {done ? t("k.cards.habit.done") : t("k.cards.habit.tick")}
          </button>
        </div>
      );
    }
    case "note":
      return (
        <div className="k-card k-cards-wide k-cards-note">
          {card.title.trim() && <div className="k-stat-label">{card.title}</div>}
          <Markdown text={card.text || t("k.cards.ph.noteText")} />
        </div>
      );
    case "link": {
      const url = cleanUrl(card.url);
      const open = () => {
        if (!still && url) void api.openUrl(url).catch((e) => toast(errorText(e)));
      };
      return (
        <button className="k-card k-cards-go tap" onClick={open}>
          <ExternalLink size={20} className="k-cards-go-icon" />
          <span className="k-cards-go-title">{title}</span>
          <span className="k-cards-go-sub">{shortUrl(url || card.url) || t("k.cards.f.url")}</span>
        </button>
      );
    }
    case "capture": {
      const Icon = KIND_ICON[card.kind];
      return (
        <button className="k-card k-cards-go tap" onClick={() => !still && m.openCapture(card.kind)}>
          <Icon size={20} className="k-cards-go-icon" />
          <span className="k-cards-go-title">{title}</span>
          <span className="k-cards-go-sub">{t(KIND_LABEL[card.kind])}</span>
        </button>
      );
    }
  }
}

/** Cards two to a row; notes take the whole row. */
function CardGrid({ cards, onChange }: { cards: MyCard[]; onChange: (c: MyCard) => void }) {
  return (
    <div className="k-grid2">
      {cards.map((c) => (
        <CardTile key={c.id} card={c} onChange={onChange} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Today, hub

/** On Today: the cards placed there. */
function TodayCards() {
  const { t } = useI18n();
  const nav = useNav();
  const { cards, put } = useCards();
  const mine = cards.filter((c) => c.where !== "hub");
  if (!mine.length) return null;
  return (
    <Sec title={t("k.mod.cards")} action={<button onClick={() => nav.push(() => <CardsPage />)}>{t("k.cards.manage")}</button>}>
      <CardGrid cards={mine} onChange={put} />
    </Sec>
  );
}

function CardsInfo() {
  const { t } = useI18n();
  const { cards } = useCards();
  return cards.length ? <>{t("k.cards.count", { n: cards.length })}</> : null;
}

// ---------------------------------------------------------------- the cards page

/** The cards kept here, then every card in order: tap one to change it, the arrows move it. */
function CardsPage() {
  const { t } = useI18n();
  const nav = useNav();
  const { cards, loading, full, put, move } = useCards();
  const here = cards.filter((c) => c.where !== "today");
  const add = () => {
    if (full) toast(t("k.cards.full"));
    else nav.push(() => <PickTypePage />);
  };
  return (
    <Page title={t("k.mod.cards")} right={<IconBtn icon={<Plus size={20} />} label={t("k.cards.new")} tone="tint" onClick={add} />}>
      {loading ? (
        <Loading />
      ) : cards.length === 0 ? (
        <Empty icon={<LayoutGrid size={30} />} title={t("k.cards.empty")} body={t("k.cards.emptyBody")}>
          <Btn kind="fill" icon={<Plus size={18} />} onClick={add}>
            {t("k.cards.new")}
          </Btn>
        </Empty>
      ) : (
        <>
          {here.length > 0 && <CardGrid cards={here} onChange={put} />}
          <Sec title={t("k.cards.all")}>
            <div className="k-card flush k-list">
              {cards.map((c, i) => {
                const Icon = TYPE_ICON[c.type];
                return (
                  <div key={c.id} className="k-item k-cards-row">
                    <button className="k-cards-row-main" onClick={() => nav.push(() => <EditPage initial={c} />)}>
                      <span className="k-item-lead">
                        <Icon size={20} />
                      </span>
                      <span className="k-item-main">
                        <span className="k-item-title">{c.title.trim() || t(typeName(c.type))}</span>
                        <span className="k-item-sub">{`${t(typeName(c.type))} · ${t(WHERE_LABEL[c.where])}`}</span>
                      </span>
                    </button>
                    <button className="k-cards-arrow" onClick={() => move(c.id, -1)} disabled={i === 0} aria-label={t("k.cards.up")}>
                      <ArrowUp size={17} />
                    </button>
                    <button className="k-cards-arrow" onClick={() => move(c.id, 1)} disabled={i === cards.length - 1} aria-label={t("k.cards.down")}>
                      <ArrowDown size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
            <Note>{t("k.cards.allHint")}</Note>
          </Sec>
        </>
      )}
    </Page>
  );
}

/** A new card, step one: which kind. */
function PickTypePage() {
  const { t } = useI18n();
  const nav = useNav();
  return (
    <Page title={t("k.cards.new")}>
      <List>
        {CARD_TYPES.map((type) => {
          const Icon = TYPE_ICON[type];
          return <Item key={type} lead={<Icon size={22} />} title={t(typeName(type))} sub={t(typeHint(type))} chevron onClick={() => nav.push(() => <EditPage initial={blankCard(type)} isNew />)} />;
        })}
      </List>
    </Page>
  );
}

/** The counter's own lines: unit, step, a fresh start every day. */
function CounterFields({ card, onChange }: { card: CounterCard; onChange: (c: CounterCard) => void }) {
  const { t } = useI18n();
  // The step as typed ("0." while typing 0.5); the card gets it once it is a number above 0.
  const [stepText, setStepText] = useState(String(card.step));
  return (
    <>
      <Field label={t("k.cards.f.unit")}>
        <input value={card.unit} maxLength={8} placeholder={t("k.cards.ph.unit")} onChange={(e) => onChange({ ...card, unit: e.target.value })} />
      </Field>
      <Field label={t("k.cards.f.step")}>
        <input
          inputMode="decimal"
          value={stepText}
          onChange={(e) => {
            setStepText(e.target.value);
            const n = Number(e.target.value);
            if (Number.isFinite(n) && n > 0) onChange({ ...card, step: n });
          }}
        />
      </Field>
      <Field label={t("k.cards.f.daily")}>
        <Toggle checked={card.daily} onChange={(daily) => onChange({ ...card, daily })} label={t("k.cards.f.daily")} />
      </Field>
    </>
  );
}

/** The form of a card with the card itself above it, as it will look. */
function EditPage({ initial, isNew }: { initial: MyCard; isNew?: boolean }) {
  const { t } = useI18n();
  const nav = useNav();
  const { put, remove } = useCards();
  const [card, setCard] = useState<MyCard>(initial);
  const ready = cardReady(card);

  const save = () => {
    if (!ready) return;
    put(card.type === "link" ? { ...card, title: card.title.trim(), url: cleanUrl(card.url) } : { ...card, title: card.title.trim() });
    toast(t("k.cards.saved"));
    nav.pop();
    // A new card came through the list of kinds: back to the cards.
    if (isNew) nav.pop();
  };
  const del = async () => {
    try {
      if (!(await api.confirm(t("k.cards.deleteConfirm", { name: card.title.trim() || t(typeName(card.type)) })))) return;
      remove(card.id);
      nav.pop();
    } catch (e) {
      toast(errorText(e));
    }
  };

  return (
    <Page
      title={t(typeName(card.type))}
      footer={
        <Btn kind="fill" onClick={save} disabled={!ready}>
          {t("m.save")}
        </Btn>
      }
    >
      <div className={`k-cards-preview${card.type === "note" ? " wide" : ""}`}>
        <CardTile card={card} onChange={setCard} still />
      </div>

      <Sec>
        <div className="k-card flush">
          <Field label={t("k.cards.f.title")}>
            <input value={card.title} maxLength={40} placeholder={t(titlePh(card.type))} onChange={(e) => setCard({ ...card, title: e.target.value })} />
          </Field>
          {card.type === "countdown" && (
            <Field label={t("k.cards.f.date")}>
              <input type="date" value={card.date} onChange={(e) => setCard({ ...card, date: e.target.value })} />
            </Field>
          )}
          {card.type === "counter" && <CounterFields card={card} onChange={setCard} />}
          {card.type === "note" && (
            <Field label={t("k.cards.f.text")} stack>
              <textarea rows={5} value={card.text} maxLength={4000} placeholder={t("k.cards.ph.noteText")} onChange={(e) => setCard({ ...card, text: e.target.value })} />
            </Field>
          )}
          {card.type === "link" && (
            <Field label={t("k.cards.f.url")}>
              <input type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={card.url} placeholder="example.com" onChange={(e) => setCard({ ...card, url: e.target.value })} />
            </Field>
          )}
          {card.type === "capture" && (
            <Field label={t("k.cards.f.kind")} stack>
              <Segmented<PresetKind> value={card.kind} options={PRESET_KINDS.map((k) => ({ id: k, label: t(KIND_LABEL[k]) }))} onChange={(kind) => setCard({ ...card, kind })} />
            </Field>
          )}
        </div>
        <Note>{t(typeHint(card.type))}</Note>
      </Sec>

      <Sec title={t("k.cards.where")}>
        <Segmented<Where> value={card.where} options={(["today", "hub", "both"] as const).map((w) => ({ id: w, label: t(WHERE_LABEL[w]) }))} onChange={(where) => setCard({ ...card, where })} />
      </Sec>

      {!isNew && (
        <Sec>
          <Btn kind="danger" wide icon={<Trash2 size={17} />} onClick={() => void del()}>
            {t("k.cards.delete")}
          </Btn>
        </Sec>
      )}
    </Page>
  );
}

export const cardsModule: HubModule = {
  id: "cards",
  icon: LayoutGrid,
  title: "k.mod.cards",
  open: (nav) => nav.push(() => <CardsPage />),
  Info: CardsInfo,
  Section: TodayCards,
};
