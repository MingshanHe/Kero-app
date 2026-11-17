// 宠物小屋: the pet's home in the main window — adopt one, see how it's doing, shop, dress it,
// send it to work or lessons, board it, revive it, read its diary, manage its memory and set it up.
import { useEffect, useMemo, useState } from "react";
import { Loader2, Pin, PinOff, Trash2 } from "lucide-react";
import { api, errorText } from "../../lib/api";
import type { AppInfo } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { PetSprite } from "../../components/pet/PetSprite";
import { CHATTY_KEY, usePet, usePetSvg } from "../../lib/pet/store";
import {
  applyItem,
  board,
  buy,
  canWork,
  equip,
  expFor,
  goSchool,
  goWork,
  ADULT_LEVEL,
  eggProgress,
  HATCH_MS,
  isTestHatch,
  levelOf,
  setTestHatch,
  recall as recallPet,
  revive,
  reviveProgress,
  REVIVE_TASK,
  setAsleep,
  speciesFor,
  stageOf,
  TEEN_LEVEL,
  type ActionError,
  type ActionResult,
  type PetState,
} from "../../lib/pet/engine";
import { BOARD_PER_DAY, ITEMS, JOBS, LESSONS, nameOf, REVIVE_PRICE, type ItemKind } from "../../lib/pet/catalog";
import { EGG_PATTERNS, eggSvg, mysterySvg, petSvg, SPECIES, type PixelStage } from "../../lib/pet/pixel";
import { diaryFile, loadMemory, saveMemory, type Memory, type MemoryStore } from "../../lib/pet/memory";
import type { Act } from "../../components/pet/PetSprite";
import { CustomMaker } from "./CustomMaker";
import { PackPets } from "./PackPets";
import { Friends, friendsNews } from "./Friends";
import { RoomCard } from "./Room";
import { useSocial } from "../../lib/social/SocialProvider";

type Tab = "home" | "shop" | "wardrobe" | "work" | "friends" | "look" | "memory" | "settings";
const TABS: Tab[] = ["home", "shop", "wardrobe", "work", "friends", "look", "memory", "settings"];

export function PetHouse({ info, onInfo }: { info: AppInfo; onInfo: (i: AppInfo) => void }) {
  setTestHatch(info.version);
  const { t } = useI18n();
  const pet = usePet(undefined, 15_000);
  const [tab, setTab] = useState<Tab>("home");
  const [flash, setFlash] = useState<{ text: string; err?: boolean } | null>(null);
  const [act, setAct] = useState<Act | null>(null);
  const social = useSocial();
  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 3500);
    return () => window.clearTimeout(id);
  }, [flash]);

  const run = async (fn: (s: PetState) => ActionResult, ok?: string) => {
    const r = await pet.act(fn);
    if (!r.ok) setFlash({ text: t(`pet.err.${r.error}` as TKey), err: true });
    else {
      if (ok) setFlash({ text: ok });
      if (r.act) {
        setAct(r.act === "medicine" ? "medicine" : (r.act as Act));
        window.setTimeout(() => setAct(null), 2800);
      }
    }
    return r.ok;
  };

  if (!pet.loaded) return <div className="pet-house loading"><Loader2 className="spin" /></div>;
  if (!pet.profile || !pet.state)
    return (
      <div className="pet-house">
        <Adopt info={info} onInfo={onInfo} create={pet.create} />
      </div>
    );

  return (
    <div className="pet-house">
      <header className="pet-house-head" data-tauri-drag-region>
        <h1>{t("pet.houseTitle", { name: pet.profile.name || t("pet.noName") })}</h1>
        <nav className="seg">
          {TABS.map((id) => (
            <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
              {t(`pet.tab.${id}` as TKey)}
              {id === "friends" && friendsNews(social, pet) > 0 && <i className="pet-tab-badge">{friendsNews(social, pet)}</i>}
            </button>
          ))}
        </nav>
      </header>
      {flash && <div className={`banner ${flash.err ? "error" : "ok"} pet-flash`}>{flash.text}</div>}
      <div className="pet-house-body">
        <Portrait info={info} pet={pet} act={act} />
        <div className="pet-house-main">
          {tab === "home" && <Home pet={pet} run={run} />}
          {tab === "shop" && <Shop state={pet.state} run={run} />}
          {tab === "wardrobe" && <Wardrobe state={pet.state} run={run} />}
          {tab === "work" && <Work state={pet.state} run={run} />}
          {tab === "friends" && <Friends pet={pet} flash={(text, err) => setFlash({ text, err })} />}
          {tab === "look" && <Look info={info} pet={pet} />}
          {tab === "memory" && <MemoryTab />}
          {tab === "settings" && <PetSettings info={info} onInfo={onInfo} pet={pet} />}
        </div>
      </div>
    </div>
  );
}

type Pet = ReturnType<typeof usePet>;
type Run = (fn: (s: PetState) => ActionResult, ok?: string) => Promise<boolean>;

// ---------------------------------------------------------------- the pet, big

function Portrait({ info, pet, act }: { info: AppInfo; pet: Pet; act: Act | null }) {
  const { t } = useI18n();
  const s = pet.state!;
  const p = pet.profile!;
  const svg = usePetSvg(p, s);
  const stage = stageOf(s);
  const egg = eggProgress(s);
  const lvl = levelOf(s.exp);
  const progress = (s.exp - expFor(lvl)) / Math.max(1, expFor(lvl + 1) - expFor(lvl));
  const base: Act = s.dead ? "dead" : s.away ? "idle" : s.asleep ? "sleep" : s.sick ? "sick" : s.stats.hunger < 25 ? "hungry" : s.stats.clean < 25 ? "dirty" : s.stats.mood < 25 ? "sad" : "idle";
  return (
    <aside className="pet-portrait card">
      <div className="pet-stage-bg">
        {svg && <PetSprite svg={svg} act={act ?? base} stage={stage} outfit={s.outfit} size={220} sticker={info.pet.sticker} className={stage === "egg" && egg >= 0.9 ? "pet-egg-hot" : undefined} />}
        {s.away && <div className="pet-away-badge">{t(`pet.away.${s.away.kind}` as TKey)}</div>}
      </div>
      <h2>{p.name || t("pet.noName")}</h2>
      <p className="muted small">
        {s.dead ? t("pet.dead") : stage === "egg" ? t("pet.stage.egg") : `${t(`pet.sp.${s.species ?? speciesFor(s.seed)}` as TKey)} · ${t(`pet.stage.${stage}` as TKey)} · Lv ${lvl}`}
        {s.sick ? ` · ${t(s.sick === 2 ? "pet.sick2" : "pet.sick1")}` : ""}
      </p>
      {stage !== "egg" && !s.dead && (
        <div className="pet-exp" title={`${Math.floor(s.exp)} / ${expFor(lvl + 1)}`}>
          <b style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      {stage === "egg" && (
        <div className="pet-exp egg" title={`${Math.floor(egg * 100)}%`}>
          <b style={{ width: `${Math.round(egg * 100)}%` }} />
        </div>
      )}
      <div className="pet-stats">
        {(["hunger", "clean", "mood", "energy", "health"] as const).map((k) => (
          <div className="pet-bar" key={k}>
            <span>{t(`pet.stat.${k}` as TKey)}</span>
            <i>
              <b style={{ width: `${s.stats[k]}%` }} className={s.stats[k] < 25 ? "low" : s.stats[k] < 50 ? "mid" : ""} />
            </i>
            <em>{Math.round(s.stats[k])}</em>
          </div>
        ))}
      </div>
      <div className="pet-attrs">
        <span title={t("pet.attr.int")}>🧠 {Math.floor(s.attrs.int)}</span>
        <span title={t("pet.attr.str")}>💪 {Math.floor(s.attrs.str)}</span>
        <span title={t("pet.attr.charm")}>✨ {Math.floor(s.attrs.charm)}</span>
        <span title={t("pet.affinity")}>❤️ {s.affinity}</span>
        <span title={t("pet.coins")}>🪙 {Math.floor(s.coins)}</span>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- home: care, revive, how to earn

function Home({ pet, run }: { pet: Pet; run: Run }) {
  const { t, lang } = useI18n();
  const s = pet.state!;
  if (s.dead) {
    const progress = reviveProgress(s);
    return (
      <section className="card">
        <h3>😇 {t("pet.deadTitle")}</h3>
        <p className="muted">{t("pet.deadDesc")}</p>
        <div className="pet-revive">
          <div>
            <b>{t("pet.reviveTask")}</b>
            <p className="small muted">{t("pet.reviveTaskDesc", { n: REVIVE_TASK })}</p>
            <div className="pet-exp">
              <b style={{ width: `${Math.min(100, (progress / REVIVE_TASK) * 100)}%` }} />
            </div>
            <button className="btn primary" disabled={progress < REVIVE_TASK} onClick={() => void run((st) => revive(st, "task"), t("pet.revived"))}>
              {t("pet.reviveNow")} ({progress}/{REVIVE_TASK})
            </button>
          </div>
          <div>
            <b>{t("pet.reviveMed")}</b>
            <p className="small muted">{t("pet.reviveMedDesc", { n: REVIVE_PRICE })}</p>
            <button className="btn" onClick={() => void run((st) => revive(st, "medicine"), t("pet.revived"))}>
              💊 {REVIVE_PRICE} 🪙
            </button>
          </div>
        </div>
      </section>
    );
  }
  const owned = (kind: ItemKind) => ITEMS.filter((i) => i.kind === kind && (s.items[i.id] ?? 0) > 0);
  const group = (kind: ItemKind, title: string) => (
    <div className="pet-care-group">
      <h4>{title}</h4>
      <div className="pet-care-items">
        {owned(kind).map((it) => (
          <button key={it.id} className="pet-item" onClick={() => void run((st) => applyItem(st, it.id))}>
            <span className="pet-item-emoji">{it.emoji}</span>
            <span>{nameOf(it.name, lang)}</span>
            {it.consumable && <em>×{s.items[it.id]}</em>}
          </button>
        ))}
        {owned(kind).length === 0 && <span className="muted small">{t("pet.noItems")}</span>}
      </div>
    </div>
  );
  return (
    <>
      {s.away && (
        <section className="card">
          <h3>{t(`pet.away.${s.away.kind}` as TKey)}</h3>
          <p className="muted">{t("pet.awayUntil", { time: new Date(s.away.until).toLocaleString() })}</p>
          <button className="btn" onClick={() => void run((st) => recallPet(st))}>
            ↩️ {t("pet.recall")}
          </button>
        </section>
      )}
      {!s.hatched && <EggCard s={s} />}
      {s.hatched && !s.away && (
        <section className="card">
          <div className="subsection-head">
            <h3>{t("pet.care")}</h3>
            <button className="btn small" onClick={() => void run((st) => setAsleep(st, !st.asleep))}>
              {s.asleep ? `☀️ ${t("pet.wake")}` : `🌙 ${t("pet.sleep")}`}
            </button>
          </div>
          {group("food", t("pet.feed"))}
          {group("clean", t("pet.bath"))}
          {group("toy", t("pet.play"))}
          {s.sick ? group("medicine", t("pet.meds")) : null}
        </section>
      )}
      {s.hatched && <HomeRoom pet={pet} run={run} />}
      <section className="card">
        <h3>{t("pet.earnTitle")}</h3>
        <ul className="pet-earn">
          <li>📝 {t("pet.earn.journal")}</li>
          <li>⏱️ {t("pet.earn.focus")}</li>
          <li>✅ {t("pet.earn.task")}</li>
          <li>📖 {t("pet.earn.paper")}</li>
          <li>📮 {t("pet.earn.submit")}</li>
        </ul>
        <p className="muted small">{t("pet.earnCap")}</p>
      </section>
    </>
  );
}

function HomeRoom({ pet, run }: { pet: Pet; run: Run }) {
  const svg = usePetSvg(pet.profile, pet.state);
  return <RoomCard state={pet.state!} svg={svg} stage={stageOf(pet.state!)} run={(fn) => run(fn)} />;
}

function EggCard({ s }: { s: PetState }) {
  const { t } = useI18n();
  const p = eggProgress(s);
  const left = Math.max(0, ((1 - p) * HATCH_MS) / 3600e3);
  return (
    <section className="card">
      <h3>🥚 {t("pet.eggTitle")}</h3>
      <p className="muted">{t("pet.eggDesc")}</p>
      <div className="pet-exp egg">
        <b style={{ width: `${Math.round(p * 100)}%` }} />
      </div>
      <p className="small">{left * 60 < 2 ? t("pet.eggSoon") : left < 1 ? t("pet.eggLeftMin", { n: Math.ceil(left * 60) }) : t("pet.eggLeft", { n: Math.ceil(left) })}</p>
      <p className="muted small">{isTestHatch() ? t("pet.eggTest") : t("pet.eggHintV1")}</p>
    </section>
  );
}

// ---------------------------------------------------------------- shop

function Shop({ state, run }: { state: PetState; run: Run }) {
  const { t, lang } = useI18n();
  const kinds: ItemKind[] = ["food", "clean", "medicine", "toy", "hat", "face", "neck", "furniture"];
  return (
    <>
      {kinds.map((k) => (
        <section className="card" key={k}>
          <h3>{t(`pet.kind.${k}` as TKey)}</h3>
          <div className="pet-shop">
            {ITEMS.filter((i) => i.kind === k).map((it) => {
              const have = state.items[it.id] ?? 0;
              return (
                <div className="pet-shop-item" key={it.id}>
                  <span className="pet-item-emoji">{it.emoji}</span>
                  <div className="grow">
                    <b>{nameOf(it.name, lang)}</b>
                    <div className="muted small">{it.kind === "furniture" ? t("pet.forRoom") : effectText(it.effect, t)}</div>
                  </div>
                  {have > 0 && <span className="muted small">{it.consumable ? `×${have}` : t("pet.owned")}</span>}
                  {(it.consumable || !have) && (
                    <button className="btn small" disabled={state.coins < it.price} onClick={() => void run((s) => buy(s, it.id, 1), t("pet.bought", { item: nameOf(it.name, lang) }))}>
                      🪙 {it.price}
                    </button>
                  )}
                  {it.consumable && (
                    <button className="btn small ghost" disabled={state.coins < it.price * 5} onClick={() => void run((s) => buy(s, it.id, 5), t("pet.bought", { item: `${nameOf(it.name, lang)} ×5` }))}>
                      ×5
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}

function effectText(e: { hunger?: number; clean?: number; mood?: number; energy?: number; health?: number; cure?: number } | undefined, t: (k: TKey) => string): string {
  if (!e) return t("pet.outfitHint");
  const parts: string[] = [];
  const add = (k: "hunger" | "clean" | "mood" | "energy" | "health", v?: number) => v && parts.push(`${t(`pet.stat.${k}` as TKey)} ${v > 0 ? "+" : ""}${v}`);
  add("hunger", e.hunger);
  add("clean", e.clean);
  add("mood", e.mood);
  add("energy", e.energy);
  add("health", e.health);
  if (e.cure) parts.push(t(e.cure === 2 ? "pet.cure2" : "pet.cure1"));
  return parts.join(" · ");
}

// ---------------------------------------------------------------- wardrobe

function Wardrobe({ state, run }: { state: PetState; run: Run }) {
  const { t, lang } = useI18n();
  const slots: { slot: "hat" | "face" | "neck"; kind: ItemKind }[] = [
    { slot: "hat", kind: "hat" },
    { slot: "face", kind: "face" },
    { slot: "neck", kind: "neck" },
  ];
  return (
    <>
      {slots.map(({ slot, kind }) => {
        const owned = ITEMS.filter((i) => i.kind === kind && state.items[i.id]);
        return (
          <section className="card" key={slot}>
            <h3>{t(`pet.kind.${kind}` as TKey)}</h3>
            <div className="pet-care-items">
              <button className={`pet-item ${!state.outfit[slot] ? "on" : ""}`} onClick={() => void run((s) => equip(s, slot, null))}>
                <span className="pet-item-emoji">∅</span>
                <span>{t("pet.none")}</span>
              </button>
              {owned.map((it) => (
                <button key={it.id} className={`pet-item ${state.outfit[slot] === it.id ? "on" : ""}`} onClick={() => void run((s) => equip(s, slot, it.id))}>
                  <span className="pet-item-emoji">{it.emoji}</span>
                  <span>{nameOf(it.name, lang)}</span>
                </button>
              ))}
              {owned.length === 0 && <span className="muted small">{t("pet.noOutfit")}</span>}
            </div>
          </section>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- work, lessons, boarding

function Work({ state, run }: { state: PetState; run: Run }) {
  const { t, lang } = useI18n();
  const [hours, setHours] = useState(4);
  const [days, setDays] = useState(3);
  const errText = (e: ActionError | null) => (e ? t(`pet.err.${e}` as TKey) : "");
  return (
    <>
      <section className="card">
        <div className="subsection-head">
          <h3>💼 {t("pet.jobs")}</h3>
          <div className="seg small">
            {[2, 4, 8].map((h) => (
              <button key={h} className={hours === h ? "on" : ""} onClick={() => setHours(h)}>
                {t("pet.hours", { n: h })}
              </button>
            ))}
          </div>
        </div>
        <p className="muted small">{t("pet.jobsHint")}</p>
        <div className="pet-shop">
          {JOBS.map((j) => {
            const err = canWork(state, j.id);
            const needs = Object.entries(j.needs ?? {})
              .map(([k, v]) => `${t(`pet.attr.${k}` as TKey)} ≥ ${v}`)
              .join(" · ");
            return (
              <div className="pet-shop-item" key={j.id}>
                <span className="pet-item-emoji">{j.emoji}</span>
                <div className="grow">
                  <b>{nameOf(j.name, lang)}</b>
                  <div className="muted small">
                    🪙 {j.rate}/h{needs ? ` · ${needs}` : ""}
                  </div>
                </div>
                <button className="btn small" disabled={!!err} title={errText(err)} onClick={() => void run((s) => goWork(s, j.id, hours), t("pet.wentWork"))}>
                  {t("pet.goWork")}
                </button>
              </div>
            );
          })}
        </div>
      </section>
      <section className="card">
        <h3>🏫 {t("pet.lessons")}</h3>
        <div className="pet-shop">
          {LESSONS.map((l) => (
            <div className="pet-shop-item" key={l.id}>
              <span className="pet-item-emoji">{l.emoji}</span>
              <div className="grow">
                <b>{nameOf(l.name, lang)}</b>
                <div className="muted small">
                  {t("pet.hours", { n: l.hours })} ·{" "}
                  {Object.entries(l.gain)
                    .map(([k, v]) => `${t(`pet.attr.${k}` as TKey)} +${v}`)
                    .join(" · ")}
                </div>
              </div>
              <button className="btn small" disabled={state.coins < l.price || !!state.away || !!state.dead} onClick={() => void run((s) => goSchool(s, l.id), t("pet.wentSchool"))}>
                🪙 {l.price}
              </button>
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <h3>🏨 {t("pet.board")}</h3>
        <p className="muted small">{t("pet.boardHint", { n: BOARD_PER_DAY })}</p>
        <div className="inline-row">
          <input type="number" min={1} max={30} value={days} onChange={(e) => setDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} style={{ width: 70 }} />
          <span>{t("pet.days")}</span>
          <button className="btn" disabled={state.coins < days * BOARD_PER_DAY || !!state.away || !!state.dead} onClick={() => void run((s) => board(s, days), t("pet.boarded"))}>
            🪙 {days * BOARD_PER_DAY}
          </button>
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- 图鉴: how it grows, who else can hatch

function Look({ info, pet }: { info: AppInfo; pet: Pet }) {
  const { t } = useI18n();
  const s = pet.state!;
  const stage = stageOf(s);
  const sp = s.species ?? speciesFor(s.seed);
  const steps: { stage: PixelStage; level: number }[] = [
    { stage: "baby", level: 1 },
    { stage: "teen", level: TEEN_LEVEL },
    { stage: "adult", level: ADULT_LEVEL },
  ];
  const order = ["egg", "baby", "teen", "adult"];
  const reached = (st: string) => order.indexOf(stage) >= order.indexOf(st);
  return (
    <>
      <section className="card">
        <h3>{t("pet.dexLine")}</h3>
        <p className="muted small">{t("pet.dexLineHint")}</p>
        <div className="pet-dex-line">
          <figure className={stage === "egg" ? "on" : ""}>
            <PetSprite svg={eggSvg(s.pattern, 0)} stage="egg" size={92} />
            <figcaption>{t("pet.stage.egg")}</figcaption>
          </figure>
          {steps.map(({ stage: st, level }) => (
            <figure key={st} className={`${stage === st ? "on" : ""} ${reached(st) ? "" : "locked"}`}>
              {reached(st) ? <PetSprite svg={petSvg(sp, st, s.pattern)} stage={st} size={92} /> : <PetSprite svg={mysterySvg()} stage="teen" size={92} />}
              <figcaption>
                {t(`pet.stage.${st}` as TKey)}
                <span className="muted small"> · Lv {level}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section className="card">
        <h3>{t("pet.dexAll")}</h3>
        <p className="muted small">{t("pet.dexAllHint")}</p>
        <div className="pet-dex-all">
          {SPECIES.map((id) => {
            const known = !!s.hatched && id === sp;
            return (
              <figure key={id} className={known ? "on" : "locked"}>
                <PetSprite svg={petSvg(id, "teen", s.pattern)} stage="teen" size={84} className={known ? undefined : "pet-silhouette"} />
                <figcaption>{known ? t(`pet.sp.${id}` as TKey) : "？？？"}</figcaption>
              </figure>
            );
          })}
        </div>
      </section>
      <PackPets pet={pet} />
      <CustomMaker info={info} pet={pet} />
    </>
  );
}

// ---------------------------------------------------------------- memory and diary

function MemoryTab() {
  const { t } = useI18n();
  const [mem, setMem] = useState<MemoryStore | null>(null);
  const [diary, setDiary] = useState<{ month: string; text: string } | null>(null);
  const [about, setAbout] = useState("");
  useEffect(() => {
    void loadMemory().then((m) => {
      setMem(m);
      setAbout(m.about);
    });
    // This month and last (yesterday's diary may be in last month's file); newest first.
    const now = new Date();
    const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const month = ym(now);
    const prev = ym(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    void Promise.all([month, prev].map((m) => api.dataRead(diaryFile(m)).catch(() => ""))).then(([a, b]) => {
      const days = `${b}\n\n${a}`
        .split(/^## /m)
        .map((x) => x.trim())
        .filter(Boolean)
        .reverse();
      setDiary({ month, text: days.map((d) => `## ${d}`).join("\n\n") });
    });
  }, []);
  if (!mem) return <Loader2 className="spin" />;
  const save = async (m: MemoryStore) => {
    setMem(m);
    await saveMemory(m);
  };
  const patch = (id: string, p: Partial<Memory>) => void save({ ...mem, items: mem.items.map((m) => (m.id === id ? { ...m, ...p } : m)) });
  const sorted = [...mem.items].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at.localeCompare(a.at));
  return (
    <>
      <section className="card">
        <div className="subsection-head">
          <h3>📔 {t("pet.diary")}</h3>
          <span className="muted small">{diary?.month}</span>
        </div>
        {diary?.text.trim() ? <div className="pet-diary pre">{diary.text}</div> : <p className="muted small">{t("pet.diaryEmpty")}</p>}
      </section>
      <section className="card">
        <div className="subsection-head">
          <h3>🧠 {t("pet.aboutYou")}</h3>
          <label className="check small">
            <input type="checkbox" checked={!!mem.paused} onChange={(e) => void save({ ...mem, paused: e.target.checked })} /> {t("pet.memPause")}
          </label>
        </div>
        <p className="muted small">{t("pet.aboutHint")}</p>
        <textarea className="pet-about" rows={5} value={about} onChange={(e) => setAbout(e.target.value)} onBlur={() => about !== mem.about && void save({ ...mem, about })} />
      </section>
      <section className="card">
        <h3>
          {t("pet.memories")} <span className="muted small">({mem.items.length})</span>
        </h3>
        {sorted.length === 0 && <p className="muted small">{t("pet.memEmpty")}</p>}
        <ul className="pet-mems">
          {sorted.map((m) => (
            <li key={m.id} className={m.pinned ? "pinned" : ""}>
              <span className="pet-mem-kind">{t(`pet.memKind.${m.kind}` as TKey)}</span>
              <input value={m.text} onChange={(e) => setMem({ ...mem, items: mem.items.map((x) => (x.id === m.id ? { ...x, text: e.target.value } : x)) })} onBlur={() => void save(mem)} />
              <span className="muted small">{m.at.slice(0, 10)}</span>
              <button className="icon-btn tiny" title={m.pinned ? t("pet.unpin") : t("pet.pin")} onClick={() => patch(m.id, { pinned: !m.pinned })}>
                {m.pinned ? <PinOff size={13} /> : <Pin size={13} />}
              </button>
              <button className="icon-btn tiny" title={t("common.delete")} onClick={() => void save({ ...mem, items: mem.items.filter((x) => x.id !== m.id) })}>
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- settings

function PetSettings({ info, onInfo, pet }: { info: AppInfo; onInfo: (i: AppInfo) => void; pet: Pet }) {
  const { t } = useI18n();
  const p = pet.profile!;
  const [name, setName] = useState(p.name);
  const [personality, setPersonality] = useState(p.personality);
  const [error, setError] = useState<string | null>(null);
  const cfg = info.pet;
  const set = async (input: Parameters<typeof api.petConfigure>[0]) => {
    setError(null);
    try {
      onInfo(await api.petConfigure(input));
    } catch (e) {
      setError(errorText(e));
    }
  };
  const [chatty, setChatty] = useState(() => {
    try {
      return localStorage.getItem(CHATTY_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [limit, setLimit] = useState(() => {
    try {
      return Number(localStorage.getItem("kero.pet.dailyLimit")) || 80;
    } catch {
      return 80;
    }
  });
  return (
    <>
      <section className="card">
        <h3>{t("pet.onDesktop")}</h3>
        <label className="check">
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => void set({ enabled: e.target.checked })} /> {t("pet.showOnDesktop")}
        </label>
        <label className="check">
          <input type="checkbox" checked={cfg.top} onChange={(e) => void set({ top: e.target.checked })} /> {t("pet.onTop")}
        </label>
        <label className="check">
          <input type="checkbox" checked={cfg.sticker} onChange={(e) => void set({ sticker: e.target.checked })} /> {t("pet.sticker")}
        </label>
        <label className="check">
          <input type="checkbox" checked={cfg.walk} onChange={(e) => void set({ walk: e.target.checked })} /> {t("pet.walk")}
        </label>
        <label className="check">
          <input type="checkbox" checked={cfg.reminders} onChange={(e) => void set({ reminders: e.target.checked })} /> {t("pet.reminders")}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={chatty}
            onChange={(e) => {
              setChatty(e.target.checked);
              try {
                localStorage.setItem(CHATTY_KEY, e.target.checked ? "1" : "0");
              } catch {
                /* ignore */
              }
            }}
          />{" "}
          {t("pet.chatty")}
        </label>
        <label className="field">
          <span>{t("pet.size")}</span>
          <input type="range" min={0.6} max={1.6} step={0.1} value={cfg.size} onChange={(e) => void set({ size: Number(e.target.value) })} />
        </label>
        <p className="muted small">{t("pet.desktopHint")}</p>
        {error && <div className="banner error pre">{error}</div>}
      </section>
      <section className="card">
        <h3>{t("pet.persona")}</h3>
        <label className="field">
          <span>{t("pet.name")}</span>
          <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} onBlur={() => name !== p.name && void pet.updateProfile({ name: name.trim() })} />
        </label>
        <label className="field">
          <span>{t("pet.personality")}</span>
          <textarea rows={3} value={personality} placeholder={t("pet.personalityPh")} onChange={(e) => setPersonality(e.target.value)} onBlur={() => personality !== p.personality && void pet.updateProfile({ personality })} />
        </label>
        <div className="field-row">
          <label className="field">
            <span>{t("pet.sleepFrom")}</span>
            <select value={p.sleepFrom} onChange={(e) => void pet.updateProfile({ sleepFrom: Number(e.target.value) })}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("pet.sleepTo")}</span>
            <select value={p.sleepTo} onChange={(e) => void pet.updateProfile({ sleepTo: Number(e.target.value) })}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
      <section className="card">
        <h3>{t("pet.aiTitle")}</h3>
        <p className="muted small">{t("pet.aiHint", { model: info.ai.petModel || info.ai.model || "—" })}</p>
        <label className="field">
          <span>{t("pet.dailyLimit")}</span>
          <input
            type="number"
            min={5}
            max={1000}
            value={limit}
            onChange={(e) => {
              const n = Math.max(5, Math.min(1000, Number(e.target.value) || 80));
              setLimit(n);
              try {
                localStorage.setItem("kero.pet.dailyLimit", String(n));
              } catch {
                /* ignore */
              }
            }}
            style={{ width: 90 }}
          />
        </label>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- adopt: take a digital egg

function Adopt({ info, onInfo, create }: { info: AppInfo; onInfo: (i: AppInfo) => void; create: Pet["create"] }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Like a capsule machine: the eggs go round until you take one.
  const [spin, setSpin] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSpin((n) => n + 1), 700);
    return () => window.clearInterval(id);
  }, []);
  const eggs = useMemo(() => EGG_PATTERNS.map((p) => eggSvg(p, 0)), []);
  const adopt = async () => {
    setBusy(true);
    setError(null);
    try {
      // What you've already done doesn't count (no flood of old rewards).
      const seed = await api.petActivity(new Date(Date.now() - 14 * 86400e3).toISOString()).catch(() => []);
      await create(name.trim() || "Kero", seed);
      if (!info.pet.enabled) onInfo(await api.petConfigure({ enabled: true }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="pet-adopt-page">
      <h1>{t("pet.adoptTitleV1")}</h1>
      <p className="muted">{t("pet.adoptDescV1")}</p>
      <div className="pet-adopt-grid">
        <div className="card pet-adopt-preview">
          <PetSprite svg={eggs[spin % eggs.length]} stage="egg" size={200} />
          <label className="field">
            <span>{t("pet.name")}</span>
            <input value={name} maxLength={20} placeholder="Kero" onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="btn primary" disabled={busy} onClick={() => void adopt()}>
            {busy ? <Loader2 size={14} className="spin" /> : "🥚"} {t("pet.adoptBtnV1")}
          </button>
          {error && <div className="banner error pre">{error}</div>}
        </div>
        <div>
          <section className="card">
            <h3>{t("pet.adoptHowTitle")}</h3>
            {isTestHatch() && <p className="banner">{t("pet.eggTest")}</p>}
            <ol className="pet-adopt-how">
              <li>{t("pet.adoptHow1")}</li>
              <li>{t("pet.adoptHow2")}</li>
              <li>{t("pet.adoptHow3")}</li>
              <li>{t("pet.adoptHow4")}</li>
            </ol>
          </section>
          <section className="card">
            <h3>{t("pet.dexAll")}</h3>
            <div className="pet-dex-all">
              {SPECIES.map((id) => (
                <figure key={id} className="locked">
                  <PetSprite svg={petSvg(id, "teen", "dots")} stage="teen" size={76} className="pet-silhouette" />
                  <figcaption>？？？</figcaption>
                </figure>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
