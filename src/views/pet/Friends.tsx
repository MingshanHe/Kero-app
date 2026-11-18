// 宠物小屋 → 朋友: sign in with GitHub (only the pet plaza), your pet's public card, friends and
// requests, sending your pet over, gifts and notes, what came in, guests, card files, and leaving.
import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { api } from "../../lib/api";
import { useI18n, type TKey } from "../../i18n";
import { PetSprite } from "../../components/pet/PetSprite";
import { usePet, usePetSvg } from "../../lib/pet/store";
import { GIFT_COINS_MAX, receiveGift, stageOf, VISIT_MIN, type Gift } from "../../lib/pet/engine";
import { ITEMS, nameOf } from "../../lib/pet/catalog";
import { errorOf, useSocial, type Social } from "../../lib/social/SocialProvider";
import { BIO_MAX, cardSvg, isOnline, sharesPresence, type PetCard } from "../../lib/social/card";
import { closeLevel, closeness, CLOSE_LEVELS, COINS_SENT_PER_DAY, cofocusMinutes, coinsSentToday, GIFTS_SENT_PER_DAY, GUEST_WINDOW_MS, key, sentToday, type SocialEvent } from "../../lib/social/local";
import { NOTE_MAX } from "../../lib/social/msg";
import { homeUrl } from "../../lib/social/transport";
import { BADGES, badgeById, earnedBadges } from "../../lib/social/badges";
import { photoPng, photoSvg } from "../../lib/social/photo";
import { eventProgress, isCurrent, loadPlaza, sample, type Plaza, type PlazaEvent } from "../../lib/social/plaza";
import { grant, localDate } from "../../lib/pet/engine";
import { startFocus, getFocus } from "../../lib/focus";
import { RoomScene } from "./Room";

type Pet = ReturnType<typeof usePet>;
type Flash = (text: string, err?: boolean) => void;

/** Requests waiting and gifts not taken yet (the tab's badge). */
export function friendsNews(social: Social | null, pet: Pet): number {
  if (!social?.enabled) return 0;
  const awards = pet.state?.awards ?? {};
  return social.pending + social.log.filter((e) => e.kind === "gift" && e.dir === "in" && !awards[`gift:${e.id}`]).length;
}

function useRun(flash: Flash) {
  const { t } = useI18n();
  const [busy, setBusy] = useState("");
  const run = async (id: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(id);
    try {
      await fn();
      if (ok) flash(ok);
      return true;
    } catch (e) {
      flash(errorOf(t, e), true);
      return false;
    } finally {
      setBusy("");
    }
  };
  return { busy, run };
}

function CardPet({ card, size = 84, act }: { card: PetCard; size?: number; act?: "idle" | "read" | "happy" | "wave" }) {
  const svg = useMemo(() => cardSvg(card), [card]);
  return <PetSprite svg={svg} act={act ?? (card.status === "focus" && isOnline(card) ? "read" : "idle")} stage={card.stage} outfit={card.outfit} size={size} />;
}

export function Friends({ pet, flash }: { pet: Pet; flash: Flash }) {
  const { t } = useI18n();
  const social = useSocial();
  // Pet friends may have opened since Kero started (the plaza publishes the App).
  const ready = !!social?.status?.ready;
  const recheck = social?.recheck;
  useEffect(() => {
    if (social?.status && !ready) void recheck?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!social?.enabled) return <section className="card muted">{t("social.needData")}</section>;
  const { status } = social;
  if (!status) return <section className="card"><Loader2 className="spin" /></section>;
  return (
    <>
      {!status.ready && (
        <section className="card">
          <h3>🐾 {t("social.title")}</h3>
          <p className="muted">{t("social.notReady")}</p>
        </section>
      )}
      {status.ready && !status.signedIn && <SignIn social={social} flash={flash} />}
      {status.ready && status.signedIn && social.me && (
        <>
          <MyHome social={social} pet={pet} flash={flash} />
          <Events social={social} pet={pet} flash={flash} />
          <AddFriend social={social} flash={flash} />
          <Requests social={social} flash={flash} />
          <FriendList social={social} pet={pet} flash={flash} />
          <Activity social={social} pet={pet} flash={flash} />
          <PlazaCard social={social} flash={flash} />
          <Badges social={social} pet={pet} />
        </>
      )}
      {status.ready && status.signedIn && !social.me && (
        <section className="card">
          <p className="muted">
            <Loader2 className="spin" size={14} /> {t("social.opening")}
          </p>
        </section>
      )}
      <Guests social={social} pet={pet} flash={flash} />
      <CardFiles social={social} flash={flash} />
      {status.signedIn && <Leave social={social} flash={flash} />}
    </>
  );
}

// ---------------------------------------------------------------- signing in

function SignIn({ social, flash }: { social: Social; flash: Flash }) {
  const { t } = useI18n();
  const { busy, run } = useRun(flash);
  const code = social.signin;
  return (
    <section className="card social-intro">
      <h3>🐾 {t("social.title")}</h3>
      <p>{t("social.intro")}</p>
      <ul className="social-points">
        <li>🪪 {t("social.public")}</li>
        <li>🔒 {t("social.sealed")}</li>
        <li>🔑 {t("social.scope")}</li>
        <li>🚪 {t("social.leaveAny")}</li>
      </ul>
      {code ? (
        <div className="social-code">
          <p className="small">{t("social.codeHint")}</p>
          <div className="social-code-row">
            <code>{code.userCode}</code>
            <button className="btn small" onClick={() => void navigator.clipboard?.writeText(code.userCode).then(() => flash(t("social.copied")))}>
              <Copy size={14} /> {t("social.copy")}
            </button>
            <button className="btn small" onClick={() => void api.openUrl(code.verificationUri)}>
              <ExternalLink size={14} /> github.com/login/device
            </button>
          </div>
          <p className="small muted">
            <Loader2 className="spin" size={13} /> {t("social.waiting")}{" "}
            <button className="link small" onClick={social.cancelLogin}>
              {t("social.cancel")}
            </button>
          </p>
        </div>
      ) : (
        <button className="btn primary" disabled={!!busy} onClick={() => void run("login", social.startLogin, t("social.signedIn"))}>
          {busy ? <Loader2 className="spin" size={14} /> : "🐙"} {t("social.signIn")}
        </button>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- your home

function MyHome({ social, pet, flash }: { social: Social; pet: Pet; flash: Flash }) {
  const { t } = useI18n();
  const { busy, run } = useRun(flash);
  const me = social.me!;
  const svg = usePetSvg(pet.profile, pet.state);
  const [bio, setBio] = useState(me.bio);
  const conn = social.conn;
  return (
    <section className="card social-me">
      <div className="social-me-head">
        {svg && pet.state && <PetSprite svg={svg} stage={stageOf(pet.state)} outfit={pet.state.outfit} size={84} />}
        <div className="social-me-who">
          <b>{pet.profile?.name || t("pet.noName")}</b>
          <span className="muted small">@{me.login}</span>
          <span className={`social-conn ${conn}`}>{conn ? t(`social.conn.${conn}` as TKey) : t("social.conn.wait")}</span>
        </div>
        <div className="social-me-actions">
          <button className="btn small" title={t("social.refresh")} disabled={!!busy} onClick={() => void run("refresh", social.refresh)}>
            <RefreshCw size={14} className={busy === "refresh" ? "spin" : ""} />
          </button>
          <button className="btn small" title={t("social.openHome")} onClick={() => void api.openUrl(homeUrl(me.issue))}>
            <ExternalLink size={14} />
          </button>
          <button className="btn small" onClick={() => void navigator.clipboard?.writeText(me.login).then(() => flash(t("social.nameCopied")))}>
            <Copy size={14} /> {t("social.shareName")}
          </button>
        </div>
      </div>
      {social.buddies.length > 0 && (
        <div className="banner ok social-buddies">
          📚 {t("social.studyingWith", { who: social.buddies.map((b) => b.name || b.login).join(", ") })}
        </div>
      )}
      <label className="social-field">
        <span>{t("social.bio")}</span>
        <input
          value={bio}
          maxLength={BIO_MAX}
          placeholder={t("social.bioHint")}
          onChange={(e) => setBio(e.target.value)}
          onBlur={() => bio !== me.bio && void run("bio", () => social.setBio(bio), t("social.saved"))}
        />
      </label>
      <label className="check">
        <input type="checkbox" checked={me.plaza} onChange={(e) => void run("plaza", () => social.setPlaza(e.target.checked))} /> {t("social.plaza")}
      </label>
      <label className="check">
        <input type="checkbox" checked={!!me.presence} onChange={(e) => void run("presence", () => social.setPresence(e.target.checked))} /> {t("social.presence")}
      </label>
      <p className="small muted">{t("social.presenceNote")}</p>
      <p className="small muted">{t("social.publicNote")}</p>
      <p className="small muted">
        {t("social.emailNote")}{" "}
        <button className="link small" onClick={() => void api.openUrl(homeUrl(me.issue))}>
          {t("social.openHome")}
        </button>
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- adding friends

function AddFriend({ social, flash }: { social: Social; flash: Flash }) {
  const { t } = useI18n();
  const { busy, run } = useRun(flash);
  const [who, setWho] = useState("");
  const [text, setText] = useState("");
  const send = () =>
    void run("add", async () => {
      const login = await social.request(who, text);
      setWho("");
      setText("");
      flash(t("social.requested", { who: login }));
    });
  return (
    <section className="card">
      <h3>{t("social.add")}</h3>
      <div className="social-add">
        <input value={who} placeholder={t("social.addHint")} onChange={(e) => setWho(e.target.value)} onKeyDown={(e) => e.key === "Enter" && who.trim() && send()} />
        <input value={text} maxLength={BIO_MAX} placeholder={t("social.addMsg")} onChange={(e) => setText(e.target.value)} />
        <button className="btn primary" disabled={!who.trim() || !!busy} onClick={send}>
          {busy ? <Loader2 className="spin" size={14} /> : null} {t("social.sendReq")}
        </button>
      </div>
    </section>
  );
}

function Requests({ social, flash }: { social: Social; flash: Flash }) {
  const { t, fmt } = useI18n();
  const { busy, run } = useRun(flash);
  const inc = Object.values(social.friends.incoming);
  const out = Object.values(social.friends.outgoing);
  if (!inc.length && !out.length) return null;
  return (
    <section className="card">
      <h3>{t("social.requests")}</h3>
      {inc.map((r) => (
        <div className="social-req" key={r.login}>
          {r.card && <CardPet card={r.card} size={56} act="wave" />}
          <div className="social-req-who">
            <b>{r.card?.name || r.login}</b> <span className="muted small">@{r.login}</span>
            {r.text && <p className="small">“{r.text}”</p>}
            <span className="muted small">{fmt.monthDay(new Date(r.at))}</span>
          </div>
          <div className="social-req-actions">
            <button className="btn primary small" disabled={!!busy} onClick={() => void run(r.login, () => social.accept(r.login), t("social.nowFriends", { who: r.login }))}>
              {t("social.accept")}
            </button>
            <button className="btn small" onClick={() => void social.decline(r.login)}>
              {t("social.decline")}
            </button>
            <button className="btn small danger-ghost" onClick={() => void run("block", () => social.block(r.login), t("social.blocked", { who: r.login }))}>
              {t("social.block")}
            </button>
          </div>
        </div>
      ))}
      {out.map((r) => (
        <div className="social-req out" key={r.login}>
          {r.card && <CardPet card={r.card} size={48} />}
          <span className="muted small">{t("social.waitingFor", { who: r.login })}</span>
        </div>
      ))}
    </section>
  );
}

// ---------------------------------------------------------------- friends

function statusText(t: ReturnType<typeof useI18n>["t"], fmt: ReturnType<typeof useI18n>["fmt"], c: PetCard): string {
  if (!isOnline(c)) {
    const d = new Date(c.seen);
    return d.getTime() > 0 ? t("social.seen", { time: `${fmt.monthDay(d)} ${fmt.time(d)}` }) : t("social.offline");
  }
  return t(`social.st.${c.status}` as TKey);
}

function FriendList({ social, pet, flash }: { social: Social; pet: Pet; flash: Flash }) {
  const { t, fmt } = useI18n();
  const { busy, run } = useRun(flash);
  const [open, setOpen] = useState<{ who: string; what: "gift" | "note" | "more" | "photo" } | null>(null);
  const list = Object.values(social.friends.friends).sort((a, b) => closeness(social.log, b.login) - closeness(social.log, a.login));
  const away = !!pet.state?.away;
  return (
    <section className="card">
      <h3>
        {t("social.friends")} <span className="muted small">{list.length || ""}</span>
      </h3>
      {!list.length && <p className="muted small">{t("social.noFriends")}</p>}
      <div className="social-friends">
        {list.map((f) => {
          const c = f.card;
          const pts = closeness(social.log, f.login);
          const lvl = closeLevel(pts);
          const next = CLOSE_LEVELS[lvl + 1];
          const k = key(f.login);
          const isOpen = open?.who === k;
          return (
            <div className={`social-friend ${isOpen ? "open" : ""}`} key={k}>
              <div className="social-friend-row">
                {c?.room?.length ? (
                  <div className="social-friend-pet room">
                    <FriendRoom card={c} />
                  </div>
                ) : (
                  <div className="social-friend-pet">{c ? <CardPet card={c} /> : <span className="social-egg">🥚</span>}</div>
                )}
                <div className="social-friend-info">
                  <b>{c?.name || f.login}</b> <span className="muted small">@{f.login}</span>
                  {c && (
                    <span className="small">
                      Lv {c.level}
                      {sharesPresence(c) && (
                        <>
                          {" · "}
                          <span className={`social-st ${isOnline(c) ? c.status : "off"}`}>{statusText(t, fmt, c)}</span>
                        </>
                      )}
                    </span>
                  )}
                  <span className="social-close small" title={next ? t("social.closeNext", { n: next - pts }) : ""}>
                    {"♥".repeat(lvl + 1)}
                    <em>{"♡".repeat(4 - lvl)}</em> {t(`social.close.${lvl}` as TKey)}
                  </span>
                  {c?.bio && <p className="small muted">{c.bio}</p>}
                  {!!c?.badges.length && (
                    <span className="social-badges">
                      {c.badges.map((b) => badgeById(b)).filter((b) => !!b).map((b) => (
                        <i key={b!.id} title={t(`badge.${b!.id}` as TKey)}>
                          {b!.emoji}
                        </i>
                      ))}
                    </span>
                  )}
                  {cofocusMinutes(social.log, f.login) > 0 && <span className="muted small">📚 {t("social.studiedWith", { h: (cofocusMinutes(social.log, f.login) / 60).toFixed(1) })}</span>}
                </div>
              </div>
              <div className="social-friend-actions">
                <button className="btn small" disabled={!!busy || away || !pet.state?.hatched} title={away ? t("pet.err.away") : t("social.visitHint", { n: VISIT_MIN })} onClick={() => void run(`v${k}`, () => social.visit(f.login), t("social.visiting", { who: c?.name || f.login }))}>
                  🏡 {t("social.visit")}
                </button>
                <button className={`btn small ${isOpen && open?.what === "gift" ? "on" : ""}`} onClick={() => setOpen(isOpen && open?.what === "gift" ? null : { who: k, what: "gift" })}>
                  🎁 {t("social.gift")}
                </button>
                <button className={`btn small ${isOpen && open?.what === "note" ? "on" : ""}`} onClick={() => setOpen(isOpen && open?.what === "note" ? null : { who: k, what: "note" })}>
                  💌 {t("social.note")}
                </button>
                <button className="btn small" disabled={!!busy} title={t("social.inviteHint")} onClick={() => void run(`i${k}`, () => social.invite(f.login, 25), t("social.invited", { who: f.login }))}>
                  📚 {t("social.invite")}
                </button>
                <button className="btn small" onClick={() => setOpen(isOpen && open?.what === "more" ? null : { who: k, what: "more" })}>
                  ⋯
                </button>
              </div>
              {isOpen && open?.what === "gift" && <GiftForm social={social} pet={pet} who={f.login} flash={flash} onDone={() => setOpen(null)} />}
              {isOpen && open?.what === "note" && <NoteForm social={social} who={f.login} flash={flash} onDone={() => setOpen(null)} />}
              {isOpen && open?.what === "photo" && c && <Photo pet={pet} friend={c} flash={flash} onDone={() => setOpen(null)} />}
              {isOpen && open?.what === "more" && (
                <div className="social-more">
                  <span className="muted small">{t("social.since", { date: fmt.longDate(new Date(f.since)) })}</span>
                  <button className="btn small" disabled={!c || lvl < 1 || !pet.state?.hatched} title={lvl < 1 ? t("social.photoLocked") : ""} onClick={() => setOpen({ who: k, what: "photo" })}>
                    📷 {t("social.photo")}
                  </button>
                  <button className="btn small" onClick={() => void api.openUrl(homeUrl(f.issue))}>
                    <ExternalLink size={13} /> {t("social.theirHome")}
                  </button>
                  <button
                    className="btn small"
                    onClick={async () => {
                      if (await api.confirm(t("social.unfriendAsk", { who: f.login }))) void run("bye", () => social.unfriend(f.login), t("social.unfriended", { who: f.login }));
                    }}
                  >
                    {t("social.unfriend")}
                  </button>
                  <button
                    className="btn small danger-ghost"
                    onClick={async () => {
                      if (await api.confirm(t("social.blockAsk", { who: f.login }))) void run("block", () => social.block(f.login), t("social.blocked", { who: f.login }));
                    }}
                  >
                    {t("social.block")}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function GiftForm({ social, pet, who, flash, onDone }: { social: Social; pet: Pet; who: string; flash: Flash; onDone: () => void }) {
  const { t, lang } = useI18n();
  const { busy, run } = useRun(flash);
  const s = pet.state;
  const owned = ITEMS.filter((i) => i.consumable && (s?.items[i.id] ?? 0) > 0);
  const [item, setItem] = useState("");
  const [n, setN] = useState(1);
  const [coins, setCoins] = useState(0);
  const left = GIFTS_SENT_PER_DAY - sentToday(social.log, "gift").length;
  const coinsLeft = Math.max(0, Math.min(GIFT_COINS_MAX, COINS_SENT_PER_DAY - coinsSentToday(social.log), Math.floor(s?.coins ?? 0)));
  const gift: Gift = { ...(item ? { item, n: Math.min(n, s?.items[item] ?? 0) } : {}), ...(coins > 0 ? { coins } : {}) };
  return (
    <div className="social-form">
      <div className="social-gift-items">
        {owned.map((i) => (
          <button key={i.id} className={`pet-item ${item === i.id ? "on" : ""}`} onClick={() => setItem(item === i.id ? "" : i.id)}>
            <span className="pet-item-emoji">{i.emoji}</span>
            <span>{nameOf(i.name, lang)}</span>
            <em>×{s?.items[i.id]}</em>
          </button>
        ))}
        {!owned.length && <span className="muted small">{t("social.noGiftItems")}</span>}
      </div>
      <div className="social-form-row">
        {item && (
          <label>
            {t("social.howMany")}
            <select value={n} onChange={(e) => setN(Number(e.target.value))}>
              {[1, 2, 3].filter((x) => x <= (s?.items[item] ?? 0)).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          🪙
          <input type="number" min={0} max={coinsLeft} value={coins} onChange={(e) => setCoins(Math.max(0, Math.min(coinsLeft, Math.floor(Number(e.target.value) || 0))))} />
        </label>
        <button className="btn primary small" disabled={!!busy || left <= 0 || (!item && coins <= 0)} onClick={() => void run("gift", () => social.gift(who, gift), t("social.giftSent", { who })).then((ok) => ok && onDone())}>
          {t("social.send")}
        </button>
      </div>
      <p className="small muted">{t("social.giftLimits", { n: Math.max(0, left), max: GIFTS_SENT_PER_DAY, coins: COINS_SENT_PER_DAY })}</p>
    </div>
  );
}

const PRESETS = ["social.preset.hi", "social.preset.study", "social.preset.cheer", "social.preset.thanks", "social.preset.night", "social.preset.miss"] as const;

function NoteForm({ social, who, flash, onDone }: { social: Social; who: string; flash: Flash; onDone: () => void }) {
  const { t } = useI18n();
  const { busy, run } = useRun(flash);
  const [text, setText] = useState("");
  return (
    <div className="social-form">
      <div className="social-presets">
        {PRESETS.map((p) => (
          <button key={p} className="chip" onClick={() => setText(t(p))}>
            {t(p)}
          </button>
        ))}
      </div>
      <div className="social-form-row">
        <input value={text} maxLength={NOTE_MAX} placeholder={t("social.noteHint")} onChange={(e) => setText(e.target.value)} />
        <span className="muted small">{NOTE_MAX - text.length}</span>
        <button className="btn primary small" disabled={!!busy || !text.trim()} onClick={() => void run("note", () => social.note(who, text), t("social.noteSent", { who })).then((ok) => ok && onDone())}>
          {t("social.send")}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- what happened

function Activity({ social, pet, flash }: { social: Social; pet: Pet; flash: Flash }) {
  const { t, lang, fmt } = useI18n();
  const [all, setAll] = useState(false);
  const awards = pet.state?.awards ?? {};
  const events = [...social.log].reverse().filter((e) => e.kind !== "friend" || e.dir === "in");
  const shown = all ? events.slice(0, 80) : events.slice(0, 8);
  const giftText = (g: Gift | undefined) => {
    if (!g) return "";
    const it = g.item ? ITEMS.find((i) => i.id === g.item) : undefined;
    return [it ? `${it.emoji} ${nameOf(it.name, lang)} ×${g.n ?? 1}` : "", g.coins ? `🪙 ${g.coins}` : ""].filter(Boolean).join(" + ");
  };
  const take = async (e: SocialEvent) => {
    const r = await pet.act((s) => receiveGift(s, `gift:${e.id}`, e.gift!));
    flash(r.ok ? t("social.taken") : t(`pet.err.${r.error}` as TKey), !r.ok);
  };
  const line = (e: SocialEvent) => {
    const who = e.with;
    if (e.kind === "friend") return t("social.ev.friend", { who });
    if (e.kind === "focus") return t("social.ev.focus", { who, n: e.minutes ?? 0 });
    if (e.kind === "invite") return e.dir === "in" ? t("social.ev.inviteIn", { who, n: e.minutes ?? 25 }) : t("social.ev.inviteOut", { who, n: e.minutes ?? 25 });
    if (e.kind === "note") return e.dir === "in" ? t("social.ev.noteIn", { who, text: e.text ?? "" }) : t("social.ev.noteOut", { who, text: e.text ?? "" });
    if (e.kind === "visit") return e.dir === "in" ? t("social.ev.visitIn", { who }) : t("social.ev.visitOut", { who });
    if (e.treat) return e.dir === "in" ? t("social.ev.treatIn", { who, gift: giftText(e.gift) }) : t("social.ev.treatOut", { who, gift: giftText(e.gift) });
    return e.dir === "in" ? t("social.ev.giftIn", { who, gift: giftText(e.gift) }) : t("social.ev.giftOut", { who, gift: giftText(e.gift) });
  };
  if (!events.length) return null;
  return (
    <section className="card">
      <h3>{t("social.activity")}</h3>
      <ul className="social-log">
        {shown.map((e) => (
          <li key={e.id} className={e.dir}>
            <span className="social-log-time muted small">
              {fmt.monthDay(new Date(e.at))} {fmt.time(new Date(e.at))}
            </span>
            <span className="social-log-text">{line(e)}</span>
            {e.kind === "gift" && e.dir === "in" && e.gift && (awards[`gift:${e.id}`] ? <span className="muted small">{t("social.tookIt")}</span> : <button className="btn primary small" onClick={() => void take(e)}>{t("social.take")}</button>)}
            {e.kind === "invite" && e.dir === "in" && Date.now() - Date.parse(e.at) < 30 * 60_000 && (
              <button
                className="btn primary small"
                disabled={getFocus().phase === "focus"}
                onClick={() => {
                  startFocus(e.minutes ?? 25);
                  flash(t("social.focusStarted", { n: e.minutes ?? 25 }));
                }}
              >
                {t("social.startFocus")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {events.length > 8 && (
        <button className="link small" onClick={() => setAll(!all)}>
          {all ? t("social.less") : t("social.more", { n: events.length - 8 })}
        </button>
      )}
    </section>
  );
}

function Guests({ social, pet, flash }: { social: Social; pet: Pet; flash: Flash }) {
  const { t, lang, fmt } = useI18n();
  const { busy, run } = useRun(flash);
  const recent = social.guests.filter((g) => Date.now() - Date.parse(g.at) < GUEST_WINDOW_MS).reverse();
  const food = ITEMS.filter((i) => i.kind === "food" && (pet.state?.items[i.id] ?? 0) > 0);
  if (!recent.length) return null;
  return (
    <section className="card">
      <h3>{t("social.guests")}</h3>
      {recent.map((g) => (
        <div className="social-req" key={g.id}>
          <CardPet card={g.card} size={56} act="happy" />
          <div className="social-req-who">
            <b>{g.card.name || g.login || "?"}</b> {g.login && <span className="muted small">@{g.login}</span>}
            <span className="muted small">
              {g.source === "card" ? t("social.guestCard") : t("social.guestVisit")} · {fmt.time(new Date(g.at))}
            </span>
          </div>
          <div className="social-req-actions">
            {g.treated ? (
              <span className="muted small">{t("social.treatedIt")}</span>
            ) : (
              food.slice(0, 4).map((i) => (
                <button key={i.id} className="btn small" title={t("social.treatWith", { item: nameOf(i.name, lang) })} disabled={!!busy} onClick={() => void run("treat", () => social.treat(g.id, i.id), t("social.treated"))}>
                  {i.emoji}
                </button>
              ))
            )}
            {!g.treated && !food.length && <span className="muted small">{t("social.noFood")}</span>}
          </div>
        </div>
      ))}
    </section>
  );
}

// ---------------------------------------------------------------- card files, leaving

function CardFiles({ social, flash }: { social: Social; flash: Flash }) {
  const { t } = useI18n();
  const { run } = useRun(flash);
  const input = useRef<HTMLInputElement>(null);
  const exportIt = () =>
    run("export", async () => {
      const text = await social.exportCard();
      const path = await api.saveFileDialog(t("social.exportCard"), "my-pet.kerocard");
      if (path) {
        await api.saveTextFile(path, text);
        flash(t("social.exported"));
      }
    });
  const importIt = (file: File) =>
    run("import", async () => {
      const card = await social.importCard(await file.text());
      flash(t("social.imported", { name: card.name || "🐾" }));
    });
  return (
    <section className="card">
      <h3>{t("social.cardFiles")}</h3>
      <p className="small muted">{t("social.cardFilesDesc")}</p>
      <div className="social-buttons">
        <button className="btn small" onClick={() => void exportIt()}>
          {t("social.exportCard")}
        </button>
        <button className="btn small" onClick={() => input.current?.click()}>
          {t("social.importCard")}
        </button>
        <input ref={input} type="file" accept=".kerocard,.json" hidden onChange={(e) => e.target.files?.[0] && void importIt(e.target.files[0]).finally(() => (e.target.value = ""))} />
      </div>
    </section>
  );
}

function Leave({ social, flash }: { social: Social; flash: Flash }) {
  const { t } = useI18n();
  const { busy, run } = useRun(flash);
  const blocked = social.friends.blocked;
  return (
    <section className="card">
      <h3>{t("social.privacy")}</h3>
      {blocked.length > 0 && (
        <div className="social-blocked">
          <span className="small">{t("social.blockedList")}</span>
          {blocked.map((b) => (
            <button key={b} className="chip" title={t("social.unblock")} onClick={() => void social.unblock(b)}>
              @{b} ✕
            </button>
          ))}
        </div>
      )}
      <p className="small muted">{t("social.leaveDesc")}</p>
      <div className="social-buttons">
        <button className="btn small" disabled={!!busy} onClick={() => void run("logout", social.logout, t("social.signedOut"))}>
          {t("social.signOut")}
        </button>
        <button
          className="btn small danger-ghost"
          disabled={!!busy}
          onClick={async () => {
            if (await api.confirm(t("social.leaveAsk"))) void run("leave", social.leave, t("social.left"));
          }}
        >
          {busy === "leave" ? <Loader2 className="spin" size={14} /> : null} {t("social.leave")}
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- rooms, photos, badges, the plaza, events

function FriendRoom({ card }: { card: PetCard }) {
  const svg = useMemo(() => cardSvg(card), [card]);
  return <RoomScene placed={card.room ?? []} svg={svg} stage={card.stage} outfit={card.outfit} petSize={58} act={card.status === "focus" && isOnline(card) ? "read" : "idle"} />;
}

function Photo({ pet, friend, flash, onDone }: { pet: Pet; friend: PetCard; flash: Flash; onDone: () => void }) {
  const { t, fmt } = useI18n();
  const mine = usePetSvg(pet.profile, pet.state);
  const svg = useMemo(
    () => (mine ? photoSvg({ svg: mine, name: pet.profile?.name || "🐾" }, { svg: cardSvg(friend), name: friend.name || friend.login }, pet.state?.room ?? [], `${fmt.longDate(new Date())} · Kero`) : ""),
    [mine, friend, pet.profile?.name, pet.state?.room, fmt],
  );
  const save = async () => {
    try {
      const png = await photoPng(svg);
      const path = await api.saveFileDialog(t("social.photo"), `${(pet.profile?.name || "pet").replace(/[\\/:*?"<>|]/g, "")}-${(friend.name || friend.login).replace(/[\\/:*?"<>|]/g, "")}.png`);
      if (!path) return;
      await api.saveBase64File(path, png);
      flash(t("social.photoSaved"));
      onDone();
    } catch (e) {
      flash(String(e), true);
    }
  };
  return (
    <div className="social-form">
      {svg && <img className="social-photo" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={t("social.photo")} />}
      <div className="social-form-row">
        <button className="btn primary small" onClick={() => void save()}>
          {t("social.photoSave")}
        </button>
        <button className="btn small" onClick={onDone}>
          {t("social.cancel")}
        </button>
      </div>
    </div>
  );
}

function Badges({ social, pet }: { social: Social; pet: Pet }) {
  const { t } = useI18n();
  if (!pet.state) return null;
  const got = new Set(earnedBadges(pet.state, social.log, Object.keys(social.friends.friends).length));
  return (
    <section className="card">
      <h3>
        {t("social.badges")} <span className="muted small">{got.size} / {BADGES.length}</span>
      </h3>
      <div className="social-badge-grid">
        {BADGES.map((b) => (
          <div key={b.id} className={`social-badge ${got.has(b.id) ? "on" : ""}`} title={t(`badge.${b.id}.how` as TKey)}>
            <span className="social-badge-emoji">{b.emoji}</span>
            <span className="small">{t(`badge.${b.id}` as TKey)}</span>
          </div>
        ))}
      </div>
      <p className="small muted">{t("social.badgesNote")}</p>
    </section>
  );
}

const SPECIES_FILTER = ["", "dino", "cat", "bun", "peng"] as const;

function PlazaCard({ social, flash }: { social: Social; flash: Flash }) {
  const { t } = useI18n();
  const { busy, run } = useRun(flash);
  const [plaza, setPlaza] = useState<Plaza | null>(null);
  const [loading, setLoading] = useState(false);
  const [species, setSpecies] = useState<string>("");
  const [minLevel, setMinLevel] = useState(1);
  const [seed, setSeed] = useState(0);
  const load = async (force = false) => {
    setLoading(true);
    try {
      setPlaza(await loadPlaza(force));
      setSeed((x) => x + 1);
    } finally {
      setLoading(false);
    }
  };
  const me = key(social.me?.login ?? "");
  const known = new Set([...Object.keys(social.friends.friends), ...Object.keys(social.friends.outgoing), ...social.friends.blocked, me]);
  const picked = new Set((plaza?.featured ?? []).map((f) => key(f.login)));
  const pool = (plaza?.homes ?? []).filter((c) => !known.has(key(c.login)) && !picked.has(key(c.login)) && (!species || c.species === species) && c.level >= minLevel);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => sample(pool, 30), [seed, species, minLevel, plaza]);
  const featured = (plaza?.featured ?? []).map((f) => ({ ...f, card: plaza?.homes.find((c) => key(c.login) === key(f.login)) })).filter((f) => f.card && !known.has(key(f.login)));
  const hi = (login: string) => run(`hi${login}`, () => social.request(login, "👋"), t("social.requested", { who: login }));
  const tile = (c: PetCard, note?: string) => (
    <div className="social-plaza-pet" key={c.login}>
      <CardPet card={c} size={72} />
      <b className="small">{c.name || c.login}</b>
      <span className="muted small">
        @{c.login} · Lv {c.level}
      </span>
      {note && <span className="small social-featured">⭐ {note}</span>}
      <button className="btn small" disabled={!!busy} onClick={() => void hi(c.login)}>
        👋 {t("social.sayHi")}
      </button>
    </div>
  );
  return (
    <section className="card">
      <div className="subsection-head">
        <h3>{t("social.plazaTitle")}</h3>
        <button className="btn small" disabled={loading} onClick={() => void load(!!plaza)}>
          {loading ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />} {plaza ? t("social.plazaShuffle") : t("social.plazaOpen")}
        </button>
      </div>
      {!plaza && <p className="small muted">{t("social.plazaDesc")}</p>}
      {plaza && (
        <>
          <div className="social-form-row">
            <label>
              {t("social.species")}
              <select value={species} onChange={(e) => setSpecies(e.target.value)}>
                {SPECIES_FILTER.map((sp) => (
                  <option key={sp} value={sp}>
                    {sp ? t(`pet.sp.${sp}` as TKey) : t("social.any")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("social.minLevel")}
              <select value={minLevel} onChange={(e) => setMinLevel(Number(e.target.value))}>
                {[1, 5, 10, 20].map((n) => (
                  <option key={n} value={n}>
                    Lv {n}+
                  </option>
                ))}
              </select>
            </label>
            <span className="muted small">{t("social.plazaCount", { n: plaza.homes.length })}</span>
          </div>
          {featured.length > 0 && <div className="social-plaza">{featured.map((f) => tile(f.card!, f.note || t("social.featured")))}</div>}
          <div className="social-plaza">{shown.map((c) => tile(c))}</div>
          {!shown.length && <p className="small muted">{t("social.plazaEmpty")}</p>}
        </>
      )}
    </section>
  );
}

function Events({ social, pet, flash }: { social: Social; pet: Pet; flash: Flash }) {
  const { t, lang, fmt } = useI18n();
  const [events, setEvents] = useState<PlazaEvent[]>([]);
  const today = localDate(new Date());
  // The plaza's events (from the hourly cache; nothing to show when it can't be reached).
  useEffect(() => {
    let alive = true;
    void loadPlaza()
      .then((p) => alive && setEvents(p.events))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const current = events.filter((e) => isCurrent(e, today));
  if (!current.length || !pet.state) return null;
  const friends = Object.values(social.friends.friends);
  const text = (m: Partial<Record<string, string>> | undefined) => (m ? (m[lang] ?? m.en ?? Object.values(m)[0] ?? "") : "");
  return (
    <section className="card">
      <h3>🎪 {t("social.events")}</h3>
      {current.map((e) => {
        const done = Math.min(e.goal.n, eventProgress(e, social.log, friends));
        const key = `event:${e.id}`;
        const claimed = !!pet.state!.awards[key];
        const reward = [e.reward.coins ? `🪙 ${e.reward.coins}` : "", e.reward.item ? `${ITEMS.find((i) => i.id === e.reward.item)?.emoji ?? "🎁"} ${nameOf(ITEMS.find((i) => i.id === e.reward.item)?.name ?? { zh: e.reward.item, en: e.reward.item, ja: e.reward.item, ko: e.reward.item }, lang)}` : ""].filter(Boolean).join(" + ");
        return (
          <div className="social-event" key={e.id}>
            <div className="social-event-head">
              <b>{text(e.title)}</b>
              <span className="muted small">{t("social.eventUntil", { date: fmt.monthDay(new Date(`${e.end}T12:00:00`)) })}</span>
            </div>
            {text(e.desc) && <p className="small muted">{text(e.desc)}</p>}
            <div className="pet-exp" title={`${done} / ${e.goal.n}`}>
              <b style={{ width: `${Math.round((done / e.goal.n) * 100)}%` }} />
            </div>
            <div className="social-form-row">
              <span className="small">
                {t(`social.goal.${e.goal.kind}` as TKey, { n: e.goal.kind === "cofocus" ? Math.round(e.goal.n / 60) : e.goal.n })} · {e.goal.kind === "cofocus" ? `${Math.floor(done / 60)}h ${done % 60}m` : `${done} / ${e.goal.n}`}
              </span>
              <span className="small muted">{t("social.reward", { r: reward })}</span>
              {claimed ? (
                <span className="muted small">{t("social.tookIt")}</span>
              ) : (
                <button
                  className="btn primary small"
                  disabled={done < e.goal.n}
                  onClick={async () => {
                    const r = await pet.act((s) => grant(s, key, e.reward));
                    flash(r.ok ? t("social.taken") : t(`pet.err.${r.error}` as TKey), !r.ok);
                  }}
                >
                  {t("social.take")}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}

