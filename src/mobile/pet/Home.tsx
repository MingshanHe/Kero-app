// The pet's page: the pet on its stage, how it is doing, what you can do for it right now, and
// the way to work, the shop, the wardrobe, its diary, a chat and its friends.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Briefcase, MessageSquare, Package, Settings2, Sparkles, Users } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { useI18n, type TKey } from "../../i18n";
import { PetSprite } from "../../components/pet/PetSprite";
import type { UsePet } from "../../lib/pet/store";
import {
  applyItem,
  buy,
  eggProgress,
  expFor,
  HATCH_MS,
  isTestHatch,
  levelOf,
  localDate,
  pat,
  recall,
  revive,
  reviveProgress,
  REVIVE_TASK,
  setAsleep,
  speciesFor,
  stageOf,
  type ActionResult,
  type PetEvent,
  type PetState,
  type Reward,
} from "../../lib/pet/engine";
import { ITEMS, jobById, lessonById, nameOf, REVIVE_PRICE, type Names } from "../../lib/pet/catalog";
import { EGG_PATTERNS, eggSvg, hatchingSvg } from "../../lib/pet/pixel";
import { loadFriends, loadLog } from "../../lib/social/local";
import { useM } from "../context";
import { useNav } from "../nav";
import { useLoad } from "../store";
import { Btn, Card, IconBtn, Item, List, Loading, Note, Page, Sec, Sheet, Tag, toast } from "../ui";
import { Bar, Coins, effectText, openPetPage, Pic, Progress, sayOf, Sprite, useRun, useThePet } from "./shared";
import { ShopPage, WardrobePage } from "./Shop";
import { WorkPage } from "./Work";
import { DiaryPage } from "./Diary";
import { ChatPage } from "./Chat";
import { FriendsPage } from "./Friends";
import { PetSettingsPage } from "./Settings";

const NO_NAME: Names = { zh: "", en: "", ja: "", ko: "" };
/** The same checkpoint the computer's pet keeps (per device; what was paid is in the synced state). */
const ACTIVITY_KEY = "kero.pet.lastActivity";

/** Something the pet remembers from a friend's place (the same visit always gives the same one). */
const SOUVENIRS = 6;
function souvenirOf(id: string, day: string): number {
  let h = 0;
  for (const ch of id + day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % SOUVENIRS) + 1;
}

type Use = "food" | "clean" | "toy" | "medicine";
const USE_TITLE: Record<Use, TKey> = { food: "pet.feed", clean: "pet.bath", toy: "pet.play", medicine: "pet.meds" };

export function PetPage() {
  const { t, lang, fmt } = useI18n();
  const nav = useNav();
  const store = useM().info.license.store;
  const [news, setNews] = useState<string[]>([]);
  const [hatching, setHatching] = useState(false);
  const say = useCallback((text: string) => setNews((l) => [...l.filter((x) => x !== text), text].slice(-3)), []);

  const onEvents = useCallback(
    (events: PetEvent[]) => {
      for (const e of events) {
        if (e.type === "hatched") {
          // The shell flies open, then the little one appears.
          setHatching(true);
          window.setTimeout(() => setHatching(false), 2600);
          say(t("pet.say.hatchedAs", { species: t(`pet.sp.${e.species}` as TKey) }));
        } else if (e.type === "sick") say(t(e.level === 2 ? "pet.say.sick2" : "pet.say.sick1"));
        else if (e.type === "died") say(t("pet.say.died"));
        else if (e.type === "levelUp") say(t("pet.say.level", { n: e.level }));
        else if (e.type === "stage") say(t(`pet.say.stage.${e.stage}` as TKey));
        else if (e.type === "back")
          say(
            e.kind === "work"
              ? t("pet.say.backWork", { job: nameOf(jobById(e.id)?.name ?? NO_NAME, lang), n: e.coins ?? 0 })
              : e.kind === "school"
                ? t("pet.say.backSchool", { lesson: nameOf(lessonById(e.id)?.name ?? NO_NAME, lang) })
                : e.kind === "visit"
                  ? t("pet.say.backVisit", { who: e.id, line: t(`pet.souvenir.${souvenirOf(e.id, localDate(new Date()))}` as TKey) })
                  : t("pet.say.backBoard"),
          );
      }
    },
    [say, t, lang],
  );

  const pet = useThePet(onEvents, 15_000);
  // What the small pet on Today saw happen before this page opened.
  useEffect(() => {
    const page = openPetPage();
    if (page.missed.length) onEvents(page.missed);
    return page.close;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { act, run, play } = useRun(pet);
  const [sheet, setSheet] = useState<Use | null>(null);

  // Work done on the computer (or here) feeds the pet: the same check the computer's pet runs.
  useRewards(pet, (rewards) => {
    rewards
      .slice(0, 3)
      .forEach((r) => say(r.egg ? t("pet.reward.egg", { label: r.label, n: Math.round(r.egg * 10) / 10 }) : t(`pet.reward.${r.kind}` as TKey, { n: r.coins, label: r.label })));
    play("happy", 2400);
  });

  const settings = <IconBtn icon={<Settings2 size={18} />} label={t("k.me.settings")} onClick={() => nav.push(() => <PetSettingsPage />)} />;

  if (!pet.loaded)
    return (
      <Page title={t("k.mod.pet")}>
        <Loading />
      </Page>
    );
  const s = pet.state;
  const p = pet.profile;
  if (!s || !p)
    return (
      <Page title={t("k.mod.pet")} right={settings}>
        <Adopt pet={pet} />
      </Page>
    );

  const stage = stageOf(s);
  const lvl = levelOf(s.exp);
  const egg = eggProgress(s);
  const away = s.away && !s.dead ? s.away : null;
  const caring = !!s.hatched && !s.dead && !away;

  const awayText = (): string => {
    if (!away) return "";
    const until = fmt.time(new Date(away.until));
    if (away.kind === "board") return t("pet.awayBoard", { until: fmt.monthDay(new Date(away.until)) });
    if (away.kind === "visit") return t("pet.awayVisit", { who: away.id, until });
    const what = nameOf((away.kind === "work" ? jobById(away.id)?.name : lessonById(away.id)?.name) ?? NO_NAME, lang);
    return t(away.kind === "work" ? "pet.awayWork" : "pet.awaySchool", { what, until });
  };
  // What it says: what just happened, or what is up now.
  const lines = news.length ? news : [away ? awayText() : sayOf(t, s, p)].filter(Boolean);

  const onPat = async () => {
    if (s.dead || away) return;
    try {
      const r = await pet.act((st) => pat(st));
      if (!r.ok) return;
      if (s.hatched) play("happy", 1800);
      else toast(t("pet.say.eggWarm", { n: Math.floor(eggProgress(r.state) * 100) }));
    } catch (e) {
      toast(errorText(e));
    }
  };

  const callBack = async () => {
    if (await api.confirm(t("k.pet.recallAsk"))) void run((st) => recall(st));
  };

  return (
    <Page title={p.name || t("pet.noName")} right={settings}>
      <div className="k-pet-stage">
        <button className={`k-pet-stage-pet${away ? " away" : ""}`} onClick={() => void onPat()} aria-label={t("pet.pat")}>
          {hatching ? <PetSprite svg={hatchingSvg(s.pattern)} act="happy" stage="egg" size={196} className="pet-hatching" /> : <Sprite pet={pet} size={196} act={act} />}
        </button>
        {lines.length > 0 && (
          <button className="k-pet-say" onClick={() => setNews([])}>
            {lines.map((l, i) => (
              <span key={i}>{l}</span>
            ))}
          </button>
        )}
      </div>

      <div className="k-pet-who">
        <div className="k-grow">
          <div className="k-pet-name">{p.name || t("pet.noName")}</div>
          <div className="k-pet-meta">
            {s.dead ? t("pet.dead") : stage === "egg" ? t("pet.stage.egg") : `${t(`pet.sp.${s.species ?? speciesFor(s.seed)}` as TKey)} · ${t(`pet.stage.${stage}` as TKey)} · Lv ${lvl}`}
          </div>
        </div>
        <Coins n={s.coins} />
      </div>
      {!s.dead && <Progress value={stage === "egg" ? egg : (s.exp - expFor(lvl)) / Math.max(1, expFor(lvl + 1) - expFor(lvl))} />}

      {s.dead && <Dead s={s} run={run} />}
      {!s.hatched && !s.dead && <Egg s={s} />}

      {away && (
        <Sec>
          <Card>
            <div className="k-strong">{t(`pet.away.${away.kind}` as TKey)}</div>
            <div className="k-mute k-small k-pet-gap">{awayText()}</div>
            <Btn kind="ghost" onClick={() => void callBack()}>
              {t("pet.recall")}
            </Btn>
          </Card>
        </Sec>
      )}

      {caring && (
        <Sec>
          {(s.sick > 0 || s.stats.health < 60) && (
            <Card tone="warn">
              <div className="k-rowflex">
                <div className="k-grow">
                  <div className="k-strong">{s.sick ? t(s.sick === 2 ? "pet.sick2" : "pet.sick1") : t("k.pet.weak")}</div>
                  <div className="k-small k-mute">
                    {t("pet.stat.health")} {Math.round(s.stats.health)}
                  </div>
                </div>
                <Btn kind="ink" small onClick={() => setSheet("medicine")}>
                  {t("pet.meds")}
                </Btn>
              </div>
            </Card>
          )}
          <div className="k-grid2 k-pet-care">
            <CareTile label={t("pet.stat.hunger")} value={s.stats.hunger} action={t("pet.feed")} onClick={() => setSheet("food")} />
            <CareTile label={t("pet.stat.clean")} value={s.stats.clean} action={t("pet.bath")} onClick={() => setSheet("clean")} />
            <CareTile label={t("pet.stat.mood")} value={s.stats.mood} action={t("pet.play")} onClick={() => setSheet("toy")} />
            <CareTile label={t("pet.stat.energy")} value={s.stats.energy} action={s.asleep ? t("pet.wake") : t("pet.sleep")} onClick={() => void run((st) => setAsleep(st, !st.asleep))} />
          </div>
          <Note>{t("k.pet.patHint")}</Note>
        </Sec>
      )}

      <Sec>
        <List>
          {s.hatched && !s.dead && (
            <Item lead={<Briefcase size={19} />} title={t("pet.tab.work")} value={away ? t(`pet.away.${away.kind}` as TKey) : undefined} chevron onClick={() => nav.push(() => <WorkPage />)} />
          )}
          <Item lead={<Package size={19} />} title={t("pet.tab.shop")} chevron onClick={() => nav.push(() => <ShopPage />)} />
          <Item lead={<Sparkles size={19} />} title={t("pet.tab.wardrobe")} chevron onClick={() => nav.push(() => <WardrobePage />)} />
          <Item lead={<BookOpen size={19} />} title={t("pet.diary")} chevron onClick={() => nav.push(() => <DiaryPage />)} />
          <Item lead={<MessageSquare size={19} />} title={t("pet.chat")} chevron onClick={() => nav.push(() => <ChatPage />)} />
          {/* App Store builds leave pet friends out for now: other people's messages need Report and Block first (guideline 1.2). */}
          {!store && <Item lead={<Users size={19} />} title={t("social.friends")} trail={<FriendsNews s={s} />} chevron onClick={() => nav.push(() => <FriendsPage />)} />}
        </List>
        <Note>{t("k.pet.earnNote")}</Note>
      </Sec>

      {sheet && <UseSheet kind={sheet} s={s} run={run} onPat={() => void onPat()} onClose={() => setSheet(null)} />}
    </Page>
  );
}

type Run = (fn: (s: PetState) => ActionResult, ok?: string) => Promise<boolean>;

/** One need and the thing to do about it, as one big button. */
function CareTile({ label, value, action, onClick }: { label: string; value: number; action: string; onClick: () => void }) {
  return (
    <button className="k-card tap k-pet-tile" onClick={onClick}>
      <Bar label={label} value={value} />
      <span className="k-pet-tile-act">{action}</span>
    </button>
  );
}

/** Requests waiting and gifts not taken yet (read from the synced files; no sign-in needed to count). */
function FriendsNews({ s }: { s: PetState }) {
  const { data } = useLoad("pet.social.news", async () => {
    const [friends, log] = await Promise.all([loadFriends(), loadLog()]);
    return { pending: Object.keys(friends.incoming).length, gifts: log.filter((e) => e.kind === "gift" && e.dir === "in" && e.gift).map((e) => e.id) };
  });
  const n = (data?.pending ?? 0) + (data?.gifts ?? []).filter((id) => !s.awards[`gift:${id}`]).length;
  return n > 0 ? <Tag tone="tint">{n}</Tag> : null;
}

// ---------------------------------------------------------------- research rewards

/**
 * Pay the pet for research done since the last check, as the computer's pet does: ask the backend
 * what happened, and let the engine pay each thing once (what was paid is kept in the synced
 * state, so the phone and the computer never pay the same thing twice).
 */
function useRewards(pet: UsePet, onRewards: (r: Reward[]) => void) {
  const m = useM();
  const petRef = useRef(pet);
  petRef.current = pet;
  const cb = useRef(onRewards);
  cb.current = onRewards;
  const busy = useRef(false);
  const ready = pet.loaded && !!pet.state;
  // While a sync is running the pet's file may be about to change: wait for it.
  const syncing = m.sync?.state === "syncing";
  useEffect(() => {
    if (!ready || syncing) return;
    const check = async () => {
      const cur = petRef.current;
      if (!cur.state || busy.current) return;
      busy.current = true;
      try {
        let since = "";
        try {
          since = localStorage.getItem(ACTIVITY_KEY) || "";
        } catch {
          /* ignore */
        }
        if (!since) since = cur.state.born;
        const started = Date.now();
        // A failed check leaves the checkpoint where it was.
        const acts = await api.petActivity(since).catch(() => null);
        if (!acts) return;
        const rewards = await petRef.current.reward(acts);
        try {
          localStorage.setItem(ACTIVITY_KEY, new Date(started - 3600e3).toISOString());
        } catch {
          /* ignore */
        }
        if (rewards.length) cb.current(rewards);
      } catch {
        /* next time */
      } finally {
        busy.current = false;
      }
    };
    void check();
    const id = window.setInterval(() => void check(), 5 * 60_000);
    let un: (() => void) | undefined;
    let alive = true;
    void api
      .onVaultChanged((paths) => {
        if (paths.some((x) => /^(journal|focus|projects|library|submissions)\//.test(x))) void check();
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      window.clearInterval(id);
      alive = false;
      un?.();
    };
  }, [ready, syncing]);
}

// ---------------------------------------------------------------- feed, wash, play, medicine

function UseSheet({ kind, s, run, onPat, onClose }: { kind: Use; s: PetState; run: Run; onPat: () => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const all = ITEMS.filter((i) => i.kind === kind);
  const owned = all.filter((i) => (s.items[i.id] ?? 0) > 0);
  const toBuy = all.filter((i) => i.consumable || !s.items[i.id]);
  const use = async (id: string) => {
    if (await run((st) => applyItem(st, id))) onClose();
  };
  return (
    <Sheet title={t(USE_TITLE[kind])} onClose={onClose}>
      <Sec title={t("k.pet.bag")}>
        {owned.length > 0 || kind === "toy" ? (
          <List>
            {owned.map((it) => (
              <Item key={it.id} lead={<Pic emoji={it.emoji} />} title={nameOf(it.name, lang)} sub={effectText(it.effect, t)} value={it.consumable ? `×${s.items[it.id]}` : undefined} onClick={() => void use(it.id)} />
            ))}
            {kind === "toy" && (
              <Item
                lead={<Pic emoji="🤲" />}
                title={t("pet.pat")}
                sub={`${t("pet.stat.mood")} +3`}
                onClick={() => {
                  onPat();
                  onClose();
                }}
              />
            )}
          </List>
        ) : (
          <Card tone="plain">
            <span className="k-mute k-small">{t("k.pet.bagEmpty")}</span>
          </Card>
        )}
      </Sec>
      {toBuy.length > 0 && (
        <Sec title={t("pet.tab.shop")} action={<Coins n={s.coins} />}>
          <List>
            {toBuy.map((it) => (
              <Item
                key={it.id}
                lead={<Pic emoji={it.emoji} />}
                title={nameOf(it.name, lang)}
                sub={effectText(it.effect, t)}
                trail={
                  <Btn small kind="soft" disabled={s.coins < it.price} onClick={() => void run((st) => buy(st, it.id, 1), t("pet.bought", { item: nameOf(it.name, lang) }))}>
                    <Coins n={it.price} />
                  </Btn>
                }
              />
            ))}
          </List>
        </Sec>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- egg, gone, none yet

function Egg({ s }: { s: PetState }) {
  const { t } = useI18n();
  const left = Math.max(0, ((1 - eggProgress(s)) * HATCH_MS) / 3600e3);
  return (
    <Sec>
      <Card>
        <div className="k-strong">{left * 60 < 2 ? t("pet.eggSoon") : left < 1 ? t("pet.eggLeftMin", { n: Math.ceil(left * 60) }) : t("pet.eggLeft", { n: Math.ceil(left) })}</div>
        <div className="k-mute k-small k-pet-gap">{t("pet.eggDesc")}</div>
        <div className="k-mute k-small">{isTestHatch() ? t("pet.eggTest") : t("k.pet.eggHint")}</div>
      </Card>
    </Sec>
  );
}

function Dead({ s, run }: { s: PetState; run: Run }) {
  const { t } = useI18n();
  const done = reviveProgress(s);
  return (
    <Sec>
      <Card>
        <div className="k-pet-name">{t("pet.deadTitle")}</div>
        <div className="k-mute k-small k-pet-gap">{t("pet.deadDesc")}</div>
        <div className="k-strong">{t("pet.reviveTask")}</div>
        <div className="k-mute k-small k-pet-gap">{t("pet.reviveTaskDesc", { n: REVIVE_TASK })}</div>
        <Progress value={done / REVIVE_TASK} />
        <div className="k-pet-btns">
          <Btn kind="fill" disabled={done < REVIVE_TASK} onClick={() => void run((st) => revive(st, "task"), t("pet.revived"))}>
            {t("pet.reviveNow")} {Math.min(done, REVIVE_TASK)}/{REVIVE_TASK}
          </Btn>
          <Btn kind="ghost" disabled={s.coins < REVIVE_PRICE} onClick={() => void run((st) => revive(st, "medicine"), t("pet.revived"))}>
            {t("pet.reviveMed")} <Coins n={REVIVE_PRICE} />
          </Btn>
        </div>
      </Card>
    </Sec>
  );
}

/** No pet yet: take a digital egg (the same start as on the computer). */
function Adopt({ pet }: { pet: UsePet }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // Like a capsule machine: the eggs go round until you take one.
  const [spin, setSpin] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSpin((n) => n + 1), 900);
    return () => window.clearInterval(id);
  }, []);
  const eggs = useMemo(() => EGG_PATTERNS.map((x) => eggSvg(x, 0)), []);
  const adopt = async () => {
    setBusy(true);
    try {
      // What you've already done doesn't count (no flood of old rewards).
      const seed = await api.petActivity(new Date(Date.now() - 14 * 86400e3).toISOString()).catch(() => []);
      await pet.create(name.trim() || "Kero", seed);
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="k-pet-stage">
        <PetSprite svg={eggs[spin % eggs.length]} stage="egg" size={180} />
      </div>
      <div className="k-pet-adopt">
        <div className="k-pet-name">{t("pet.adoptTitleV1")}</div>
        <p className="k-mute">{t("k.pet.adoptDesc")}</p>
      </div>
      <div className="k-card flush">
        <label className="k-field">
          <span className="k-field-label">{t("pet.name")}</span>
          <span className="k-field-ctl">
            <input value={name} maxLength={20} placeholder="Kero" onChange={(e) => setName(e.target.value)} />
          </span>
        </label>
      </div>
      <div className="k-pet-btns">
        <Btn kind="fill" wide busy={busy} onClick={() => void adopt()}>
          {t("pet.adoptBtnV1")}
        </Btn>
      </div>
      <Note>{t("k.pet.adoptNote")}</Note>
    </>
  );
}
