// The pet's friends on the phone: sign in to the pet plaza with GitHub, see your friends and
// their pets, add one, send your pet over, a gift or a note, and take what they sent. The same
// files and the same code as on the computer (lib/social). The plaza, studying together, card
// files and leaving for good stay in the computer's pet house.
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Minus, Plus, RefreshCw, UserPlus, Users } from "lucide-react";
import { api } from "../../lib/api";
import { useI18n, type TKey } from "../../i18n";
import { PetSprite } from "../../components/pet/PetSprite";
import { GIFT_COINS_MAX, receiveGift, VISIT_MIN, type Gift } from "../../lib/pet/engine";
import { ITEMS, nameOf } from "../../lib/pet/catalog";
import type { UsePet } from "../../lib/pet/store";
import { errorOf, SocialProvider, useSocial, type Social } from "../../lib/social/SocialProvider";
import { BIO_MAX, cardSvg, isOnline, sharesPresence, type PetCard } from "../../lib/social/card";
import { closeLevel, closeness, COINS_SENT_PER_DAY, coinsSentToday, GIFTS_SENT_PER_DAY, key, sentToday, type Friend, type SocialEvent } from "../../lib/social/local";
import { NOTE_MAX } from "../../lib/social/msg";
import { homeUrl } from "../../lib/social/transport";
import { useM } from "../context";
import { invalidate } from "../store";
import { Btn, Card, Empty, IconBtn, Item, List, Loading, Note, Page, Sec, Sheet, toast } from "../ui";
import { Pic, useThePet } from "./shared";

export function FriendsPage() {
  const m = useM();
  // Pet friends run while this page is open (on the computer the main window keeps them going).
  return (
    <SocialProvider enabled={!!m.info.dataDir}>
      <Body />
    </SocialProvider>
  );
}

type Run = (id: string, fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;

function useBusy(): { busy: string; run: Run } {
  const { t } = useI18n();
  const [busy, setBusy] = useState("");
  const run: Run = async (id, fn, ok) => {
    setBusy(id);
    try {
      await fn();
      if (ok) toast(ok);
      return true;
    } catch (e) {
      toast(errorOf(t, e));
      return false;
    } finally {
      setBusy("");
    }
  };
  return { busy, run };
}

function CardPet({ card, size }: { card: PetCard; size: number }) {
  const svg = useMemo(() => cardSvg(card), [card]);
  return <PetSprite svg={svg} act={card.status === "focus" && isOnline(card) ? "read" : "idle"} stage={card.stage} outfit={card.outfit} size={size} />;
}

function Body() {
  const { t, lang, fmt } = useI18n();
  const social = useSocial();
  const pet = useThePet(undefined, 60_000);
  const { busy, run } = useBusy();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // A sign-in service that doesn't answer shouldn't leave a spinner for ever.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setWaited(true), 6000);
    return () => {
      window.clearTimeout(id);
      // The pet page counts requests and gifts from the same files.
      invalidate("pet.social.news");
    };
  }, []);

  const title = t("social.title");
  if (!social?.enabled)
    return (
      <Page title={title}>
        <Empty icon={<Users size={36} />} title={t("social.needData")} />
      </Page>
    );
  const { status } = social;
  if (!status)
    return (
      <Page title={title}>
        {waited ? (
          <Empty icon={<Users size={36} />} title={t("social.conn.offline")}>
            <Btn onClick={() => void social.recheck()}>{t("k.pet.fr.retry")}</Btn>
          </Empty>
        ) : (
          <Loading />
        )}
      </Page>
    );
  if (!status.ready)
    return (
      <Page title={title}>
        <Empty icon={<Users size={36} />} title={t("k.pet.fr.notReady")} />
      </Page>
    );
  if (!status.signedIn)
    return (
      <Page title={title}>
        <SignIn social={social} busy={busy} run={run} />
      </Page>
    );
  const me = social.me;
  if (!me)
    return (
      <Page title={title}>
        <Loading />
        <Note>{t("social.opening")}</Note>
      </Page>
    );

  const friends = Object.values(social.friends.friends).sort((a, b) => closeness(social.log, b.login) - closeness(social.log, a.login));
  const incoming = Object.values(social.friends.incoming);
  const outgoing = Object.values(social.friends.outgoing);
  const awards = pet.state?.awards ?? {};
  const gifts = social.log.filter((e) => e.kind === "gift" && e.dir === "in" && !!e.gift && !awards[`gift:${e.id}`]).reverse();
  const recent = [...social.log]
    .reverse()
    .filter((e) => e.dir === "in" && (e.kind === "note" || e.kind === "visit"))
    .slice(0, 5);
  const opened = open ? social.friends.friends[open] : undefined;

  const giftText = (g: Gift | undefined): string => {
    if (!g) return "";
    const it = g.item ? ITEMS.find((i) => i.id === g.item) : undefined;
    return [it ? `${nameOf(it.name, lang)} ×${g.n ?? 1}` : "", g.coins ? `${g.coins} ${t("pet.coins")}` : ""].filter(Boolean).join(" + ");
  };
  const take = async (e: SocialEvent) => {
    const g = e.gift;
    if (!g) return;
    try {
      const r = await pet.act((s) => receiveGift(s, `gift:${e.id}`, g));
      toast(r.ok ? t("social.taken") : t(`pet.err.${r.error}` as TKey));
    } catch (err) {
      toast(errorOf(t, err));
    }
  };
  const statusText = (c: PetCard): string => {
    if (!sharesPresence(c)) return "";
    if (!isOnline(c)) {
      const d = new Date(c.seen);
      return t("social.seen", { time: `${fmt.monthDay(d)} ${fmt.time(d)}` });
    }
    return t(`social.st.${c.status}` as TKey);
  };
  const copyName = () => void navigator.clipboard?.writeText(me.login).then(() => toast(t("social.nameCopied")));
  const signOut = async () => {
    if (await api.confirm(t("k.pet.fr.signOutAsk"))) void run("logout", social.logout, t("k.pet.fr.signedOut"));
  };

  return (
    <Page
      title={title}
      right={
        <>
          <IconBtn icon={<RefreshCw size={18} className={busy === "refresh" ? "m-spin" : undefined} />} label={t("social.refresh")} onClick={() => void run("refresh", social.refresh)} />
          <IconBtn icon={<UserPlus size={18} />} label={t("social.add")} tone="tint" onClick={() => setAdding(true)} />
        </>
      }
    >
      <List>
        <Item
          title={`@${me.login}`}
          sub={social.conn ? t(`social.conn.${social.conn}` as TKey) : t("social.conn.wait")}
          trail={
            <Btn small kind="ghost" icon={<Copy size={14} />} onClick={copyName}>
              {t("social.copy")}
            </Btn>
          }
        />
      </List>
      <Note>{t("k.pet.fr.shareHint")}</Note>

      {(incoming.length > 0 || outgoing.length > 0) && (
        <Sec title={t("social.requests")}>
          <List>
            {incoming.map((r) => (
              <Item
                key={r.login}
                lead={r.card ? <CardPet card={r.card} size={44} /> : undefined}
                title={r.card?.name || r.login}
                sub={r.text ? `@${r.login} · ${r.text}` : `@${r.login}`}
                trail={
                  <>
                    <Btn small kind="fill" busy={busy === `a${r.login}`} onClick={() => void run(`a${r.login}`, () => social.accept(r.login), t("social.nowFriends", { who: r.login }))}>
                      {t("social.accept")}
                    </Btn>
                    <Btn small kind="ghost" onClick={() => void social.decline(r.login)}>
                      {t("social.decline")}
                    </Btn>
                  </>
                }
              />
            ))}
            {outgoing.map((r) => (
              <Item key={r.login} lead={r.card ? <CardPet card={r.card} size={44} /> : undefined} title={r.card?.name || r.login} sub={t("social.waitingFor", { who: `@${r.login}` })} />
            ))}
          </List>
        </Sec>
      )}

      {gifts.length > 0 && (
        <Sec title={t("k.pet.fr.gifts")}>
          <List>
            {gifts.map((e) => (
              <Item
                key={e.id}
                title={giftText(e.gift)}
                sub={`@${e.with} · ${fmt.monthDay(new Date(e.at))}`}
                trail={
                  <Btn small kind="fill" onClick={() => void take(e)}>
                    {t("social.take")}
                  </Btn>
                }
              />
            ))}
          </List>
        </Sec>
      )}

      <Sec title={t("social.friends")}>
        {friends.length > 0 ? (
          <List>
            {friends.map((f) => {
              const c = f.card;
              const st = c ? statusText(c) : "";
              return (
                <Item
                  key={key(f.login)}
                  lead={c ? <CardPet card={c} size={44} /> : undefined}
                  title={c?.name || f.login}
                  sub={[`@${f.login}`, c ? `Lv ${c.level}` : "", st].filter(Boolean).join(" · ")}
                  value={t(`social.close.${closeLevel(closeness(social.log, f.login))}` as TKey)}
                  chevron
                  onClick={() => setOpen(key(f.login))}
                />
              );
            })}
          </List>
        ) : (
          <Card tone="plain">
            <span className="k-mute k-small">{t("k.pet.fr.none")}</span>
          </Card>
        )}
      </Sec>

      {recent.length > 0 && (
        <Sec title={t("social.activity")}>
          <List>
            {recent.map((e) => (
              <Item key={e.id} title={e.kind === "note" ? (e.text ?? "") : t("k.pet.fr.visited")} sub={`@${e.with} · ${fmt.monthDay(new Date(e.at))} ${fmt.time(new Date(e.at))}`} />
            ))}
          </List>
        </Sec>
      )}

      <Sec>
        <List>
          <Item title={t("social.openHome")} lead={<ExternalLink size={18} />} onClick={() => void api.openUrl(homeUrl(me.issue))} />
          <Item title={t("social.signOut")} tone="danger" onClick={() => void signOut()} />
        </List>
        <Note>{t("k.pet.fr.more")}</Note>
      </Sec>

      {adding && <AddSheet social={social} busy={busy} run={run} onClose={() => setAdding(false)} />}
      {opened && <FriendSheet social={social} pet={pet} friend={opened} status={opened.card ? statusText(opened.card) : ""} onClose={() => setOpen(null)} />}
    </Page>
  );
}

// ---------------------------------------------------------------- signing in

function SignIn({ social, busy, run }: { social: Social; busy: string; run: Run }) {
  const { t } = useI18n();
  const code = social.signin;
  const copyAndOpen = () => {
    if (!code) return;
    void navigator.clipboard?.writeText(code.userCode).catch(() => {});
    void api.openUrl(code.verificationUri);
  };
  return (
    <>
      <Card>
        <p className="k-pet-lede">{t("social.intro")}</p>
        <ul className="k-pet-points">
          <li>{t("social.public")}</li>
          <li>{t("social.sealed")}</li>
          <li>{t("social.scope")}</li>
          <li>{t("social.leaveAny")}</li>
        </ul>
      </Card>
      {code ? (
        <Card tone="tint">
          <div className="k-small">{t("ob.gh.code")}</div>
          <div className="k-pet-code">{code.userCode}</div>
          <Btn kind="fill" wide icon={<ExternalLink size={16} />} onClick={copyAndOpen}>
            {t("ob.gh.codeOpen")}
          </Btn>
          <div className="k-rowflex k-pet-wait">
            <span className="k-grow k-small">{t("social.waiting")}</span>
            <Btn small kind="ghost" onClick={social.cancelLogin}>
              {t("social.cancel")}
            </Btn>
          </div>
        </Card>
      ) : (
        <div className="k-pet-btns">
          <Btn kind="fill" wide busy={busy === "login"} onClick={() => void run("login", social.startLogin, t("social.signedIn"))}>
            {t("social.signIn")}
          </Btn>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- adding a friend

function AddSheet({ social, busy, run, onClose }: { social: Social; busy: string; run: Run; onClose: () => void }) {
  const { t } = useI18n();
  const [who, setWho] = useState("");
  const [text, setText] = useState("");
  const send = () =>
    void run("add", async () => {
      const login = await social.request(who, text);
      toast(t("social.requested", { who: login }));
      onClose();
    });
  return (
    <Sheet title={t("social.add")} onClose={onClose} onDone={send} doneLabel={t("social.send")} doneDisabled={!who.trim() || busy === "add"}>
      <div className="k-card flush">
        <label className="k-field stack">
          <span className="k-field-label">{t("social.addHint")}</span>
          <span className="k-field-ctl">
            <input value={who} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="octocat" onChange={(e) => setWho(e.target.value)} />
          </span>
        </label>
        <label className="k-field stack">
          <span className="k-field-label">{t("social.addMsg")}</span>
          <span className="k-field-ctl">
            <input value={text} maxLength={BIO_MAX} onChange={(e) => setText(e.target.value)} />
          </span>
        </label>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- one friend

const PRESETS = ["social.preset.hi", "social.preset.study", "social.preset.cheer", "social.preset.thanks", "social.preset.night", "social.preset.miss"] as const;

function FriendSheet({ social, pet, friend, status, onClose }: { social: Social; pet: UsePet; friend: Friend; status: string; onClose: () => void }) {
  const { t, lang, fmt } = useI18n();
  const { busy, run } = useBusy();
  const [view, setView] = useState<"main" | "gift" | "note">("main");
  const c = friend.card;
  const who = friend.login;
  const name = c?.name || who;
  const s = pet.state;
  const lvl = closeLevel(closeness(social.log, who));

  // a gift
  const owned = ITEMS.filter((i) => i.consumable && (s?.items[i.id] ?? 0) > 0);
  const [item, setItem] = useState("");
  const [n, setN] = useState(1);
  const [coins, setCoins] = useState(0);
  const giftsLeft = GIFTS_SENT_PER_DAY - sentToday(social.log, "gift").length;
  const coinsLeft = Math.max(0, Math.min(GIFT_COINS_MAX, COINS_SENT_PER_DAY - coinsSentToday(social.log), Math.floor(s?.coins ?? 0)));
  const have = item ? (s?.items[item] ?? 0) : 0;
  const gift: Gift = { ...(item ? { item, n: Math.max(1, Math.min(n, have, 3)) } : {}), ...(coins > 0 ? { coins: Math.min(coins, coinsLeft) } : {}) };
  // a note
  const [text, setText] = useState("");

  const visit = async () => {
    if (await run("visit", () => social.visit(who), t("social.visiting", { who: name }))) onClose();
  };
  const unfriend = async () => {
    if (!(await api.confirm(t("social.unfriendAsk", { who })))) return;
    if (await run("bye", () => social.unfriend(who), t("social.unfriended", { who }))) onClose();
  };

  return (
    <Sheet title={name} onClose={onClose}>
      <div className="k-pet-friend">
        {c && <CardPet card={c} size={120} />}
        <div className="k-mute k-small">{[`@${who}`, c ? `Lv ${c.level}` : "", status, t(`social.close.${lvl}` as TKey)].filter(Boolean).join(" · ")}</div>
        {c?.bio && <div className="k-pet-bio">{c.bio}</div>}
      </div>

      {view === "main" && (
        <>
          <div className="k-sheet-pad k-pet-btns col">
            <Btn kind="fill" wide busy={busy === "visit"} disabled={!s?.hatched || !!s.away || !!s.dead} onClick={() => void visit()}>
              {t("social.visit")}
            </Btn>
            <Btn kind="soft" wide onClick={() => setView("gift")}>
              {t("social.gift")}
            </Btn>
            <Btn kind="soft" wide onClick={() => setView("note")}>
              {t("social.note")}
            </Btn>
          </div>
          <div className="k-sheet-pad">
            <Note>{t("social.visitHint", { n: VISIT_MIN })}</Note>
          </div>
          <Sec>
            <List>
              <Item title={t("social.theirHome")} sub={t("social.since", { date: fmt.date(new Date(friend.since)) })} lead={<ExternalLink size={18} />} onClick={() => void api.openUrl(homeUrl(friend.issue))} />
              <Item title={t("social.unfriend")} tone="danger" onClick={() => void unfriend()} />
            </List>
          </Sec>
        </>
      )}

      {view === "gift" && (
        <>
          <Sec title={t("k.pet.bag")}>
            {owned.length > 0 ? (
              <List>
                {owned.map((i) => (
                  <Item
                    key={i.id}
                    lead={<Pic emoji={i.emoji} />}
                    title={nameOf(i.name, lang)}
                    value={`×${s?.items[i.id] ?? 0}`}
                    trail={item === i.id ? <Check size={18} className="k-pet-on" /> : undefined}
                    onClick={() => {
                      setItem(item === i.id ? "" : i.id);
                      setN(1);
                    }}
                  />
                ))}
              </List>
            ) : (
              <Card tone="plain">
                <span className="k-mute k-small">{t("social.noGiftItems")}</span>
              </Card>
            )}
          </Sec>
          <Sec>
            <div className="k-card flush">
              {item && (
                <div className="k-field">
                  <span className="k-field-label">{t("social.howMany")}</span>
                  <span className="k-field-ctl">
                    <Stepper value={Math.min(n, have, 3)} min={1} max={Math.min(3, have)} step={1} onChange={setN} />
                  </span>
                </div>
              )}
              <div className="k-field">
                <span className="k-field-label">{t("pet.coins")}</span>
                <span className="k-field-ctl">
                  <Stepper value={Math.min(coins, coinsLeft)} min={0} max={coinsLeft} step={10} onChange={setCoins} />
                </span>
              </div>
            </div>
            <Note>{t("social.giftLimits", { n: Math.max(0, giftsLeft), max: GIFTS_SENT_PER_DAY, coins: COINS_SENT_PER_DAY })}</Note>
          </Sec>
          <div className="k-sheet-pad k-pet-btns">
            <Btn kind="ghost" onClick={() => setView("main")}>
              {t("k.back")}
            </Btn>
            <Btn kind="fill" busy={busy === "gift"} disabled={giftsLeft <= 0 || (!gift.item && !gift.coins)} onClick={() => void run("gift", () => social.gift(who, gift), t("social.giftSent", { who: name })).then((ok) => ok && onClose())}>
              {t("social.send")}
            </Btn>
          </div>
        </>
      )}

      {view === "note" && (
        <>
          <div className="k-sheet-pad k-pet-presets">
            {PRESETS.map((k) => (
              <button key={k} className="k-chip" onClick={() => setText(t(k))}>
                {t(k)}
              </button>
            ))}
          </div>
          <div className="k-card">
            <textarea className="k-textarea" rows={3} value={text} maxLength={NOTE_MAX} placeholder={t("social.noteHint")} onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="k-sheet-pad k-pet-btns">
            <Btn kind="ghost" onClick={() => setView("main")}>
              {t("k.back")}
            </Btn>
            <Btn kind="fill" busy={busy === "note"} disabled={!text.trim()} onClick={() => void run("note", () => social.note(who, text), t("social.noteSent", { who: name })).then((ok) => ok && onClose())}>
              {t("social.send")}
            </Btn>
          </div>
        </>
      )}
    </Sheet>
  );
}

function Stepper({ value, min, max, step, onChange }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <span className="k-pet-stepper">
      <button className="k-pet-step" aria-label={`-${step}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>
        <Minus size={18} />
      </button>
      <span className="k-pet-days">{value}</span>
      <button className="k-pet-step" aria-label={`+${step}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>
        <Plus size={18} />
      </button>
    </span>
  );
}
