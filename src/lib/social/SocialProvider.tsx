// Pet friends, kept running in the main window (it stays open in the background): sign-in, your
// home, reading the inbox every few minutes, friends' cards every quarter of an hour, and every
// action (requests, notes, gifts, visits). The desktop pet only shows what arrives (guests and
// notes come to it as events).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, errorText } from "../api";
import type { DeviceCode, SocialStatus } from "../types";
import { useI18n } from "../../i18n";
import { actNow, avatarFile, customAvatar, loadProfile, loadState } from "../pet/store";
import { giveAway, goVisit, grant, recall, type Gift } from "../pet/engine";
import { earnedBadges } from "./badges";
import { getFocus } from "../focus";
import { cardBody, cardKey, cleanCard, myCard, parseCard, type CardStatus, type PetCard } from "./card";
import { commentBody, parseEnvelope, sealedOf, type Payload } from "./msg";
import { githubTransport, SocialError, validLogin, type Comment, type SocialTransport } from "./transport";
import * as L from "./local";

/** An error to show as `social.err.<code>` (or `pet.err.<x>` for "pet:<x>"). */
export class SocialUserError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export type Conn = "" | "ok" | "offline" | "rate" | "expired";

export interface Social {
  /** Off when there's no data folder or the pet module is off. */
  enabled: boolean;
  status: SocialStatus | null;
  me: L.Me | null;
  friends: L.Friends;
  log: L.SocialEvent[];
  guests: L.Guest[];
  /** Friends studying at the same time as you, right now. */
  buddies: PetCard[];
  conn: Conn;
  /** A device code to type in at github.com/login/device. */
  signin: DeviceCode | null;
  /** Requests waiting for you. */
  pending: number;
  startLogin(): Promise<void>;
  cancelLogin(): void;
  logout(): Promise<void>;
  leave(): Promise<void>;
  refresh(): Promise<void>;
  /** Ask again whether pet friends are set up (the plaza publishes the App's Client ID). */
  recheck(): Promise<void>;
  request(who: string, text?: string): Promise<string>;
  accept(who: string): Promise<void>;
  decline(who: string): Promise<void>;
  block(who: string): Promise<void>;
  unblock(who: string): Promise<void>;
  unfriend(who: string): Promise<void>;
  note(who: string, text: string): Promise<void>;
  gift(who: string, gift: Gift): Promise<void>;
  visit(who: string): Promise<void>;
  /** Ask a friend to study together (they get a note with a button to start). */
  invite(who: string, minutes: number): Promise<void>;
  treat(guestId: string, item: string): Promise<void>;
  setBio(bio: string): Promise<void>;
  setPlaza(on: boolean): Promise<void>;
  /** Show on the public card when you're online and focusing (needed to study together). */
  setPresence(on: boolean): Promise<void>;
  exportCard(): Promise<string>;
  importCard(text: string): Promise<PetCard>;
}

const Ctx = createContext<Social | null>(null);
export const useSocial = () => useContext(Ctx);

const MIN = 60_000;
const INBOX_EVERY = 3 * MIN;
const FRIENDS_EVERY = 15 * MIN;
const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
const rid = () => `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

function cardStatus(away: boolean): CardStatus {
  const f = getFocus();
  if (f.phase === "focus" && !f.paused) return "focus";
  return away ? "away" : "online";
}

export function SocialProvider({ enabled, children, transport = githubTransport }: { enabled: boolean; children: ReactNode; transport?: SocialTransport }) {
  const { t } = useI18n();
  const T = transport;
  const [status, setStatus] = useState<SocialStatus | null>(null);
  const [me, setMe] = useState<L.Me | null>(null);
  const [friends, setFriends] = useState<L.Friends>(L.emptyFriends);
  const [log, setLog] = useState<L.SocialEvent[]>([]);
  const [guests, setGuests] = useState<L.Guest[]>([]);
  const [conn, setConn] = useState<Conn>("");
  const [signin, setSignin] = useState<DeviceCode | null>(null);

  const meRef = useRef(me);
  const friendsRef = useRef(friends);
  const logRef = useRef(log);
  const guestsRef = useRef(guests);
  const inboxRef = useRef<L.Inbox | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  const tRef = useRef(t);
  tRef.current = t;

  // ---------------------------------------------------------------- local files
  const putMe = useCallback(async (m: L.Me | null) => {
    meRef.current = m;
    setMe(m);
    if (m) await L.saveMe(m);
  }, []);
  const mutFriends = useCallback(async (fn: (f: L.Friends) => L.Friends) => {
    const next = fn(friendsRef.current);
    friendsRef.current = next;
    setFriends(next);
    await L.saveFriends(next);
  }, []);
  const addLog = useCallback(async (more: L.SocialEvent[]) => {
    const next = L.addEvents(logRef.current, more);
    logRef.current = next;
    setLog(next);
    await L.saveLog(next);
  }, []);
  const mutGuests = useCallback(async (fn: (g: L.Guest[]) => L.Guest[]) => {
    const next = fn(guestsRef.current).slice(-30);
    guestsRef.current = next;
    setGuests(next);
    await L.saveGuests(next);
  }, []);

  const loadAll = useCallback(async () => {
    const [m, f, l, g, ib] = await Promise.all([L.loadMe(), L.loadFriends(), L.loadLog(), L.loadGuests(), L.loadInbox()]);
    meRef.current = m;
    friendsRef.current = f;
    logRef.current = l;
    guestsRef.current = g;
    inboxRef.current = ib;
    setMe(m);
    setFriends(f);
    setLog(l);
    setGuests(g);
  }, []);

  const refreshStatus = useCallback(async () => {
    const s = await api.socialStatus().catch(() => null);
    setStatus(s);
    return s;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refreshStatus();
    void loadAll();
    let alive = true;
    let un: (() => void) | undefined;
    // Friends and messages may arrive by sync from your other computers.
    void api
      .onVaultChanged((paths) => paths.some((p) => p.startsWith("social/")) && void loadAll())
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [enabled, loadAll, refreshStatus]);

  // ---------------------------------------------------------------- your card
  const buildCard = useCallback(async (login: string, pk: string, bio: string, plaza: boolean, presence = false): Promise<PetCard | null> => {
    const [p, s] = await Promise.all([loadProfile(), loadState()]);
    if (!p || !s) return null;
    const custom = customAvatar(p.avatar);
    const avatar = custom ? await api.dataRead(avatarFile(custom)).catch(() => "") : "";
    const badges = earnedBadges(s, logRef.current, Object.keys(friendsRef.current.friends).length);
    return myCard(p, s, { login, pk, bio, plaza, presence, status: cardStatus(!!s.away), avatar: avatar || undefined, badges });
  }, []);

  const publishing = useRef(false);
  /** Put the card on your home: when it changed (a new status within minutes), or every 20 minutes so friends see you're around. */
  const publish = useCallback(
    async (force = false) => {
      const m = meRef.current;
      if (!m || publishing.current) return;
      publishing.current = true;
      try {
        const pk = await api.socialPublicKey();
        const card = await buildCard(m.login, pk, m.bio, m.plaza, !!m.presence);
        if (!card) return;
        const k = cardKey(card);
        const age = Date.now() - (m.published ? Date.parse(m.published) : 0);
        const was = (() => {
          try {
            return m.card ? (JSON.parse(m.card) as PetCard) : null;
          } catch {
            return null;
          }
        })();
        // While you focus, friends check often (to study together): keep the card fresh.
        const beat = !m.presence ? Infinity : card.status === "focus" ? 5 * MIN : 20 * MIN;
        const due = force || age >= beat || (k !== m.card && age >= (was?.status !== card.status ? 2 * MIN : 10 * MIN));
        if (!due) return;
        try {
          await T.updateHome(m.issue, cardBody(card));
        } catch (e) {
          // The home is gone (deleted by the plaza's keepers): make a new one next time.
          if (e instanceof SocialError && (e.status === 404 || e.status === 410)) {
            meRef.current = null;
            setMe(null);
            return;
          }
          throw e;
        }
        await putMe({ ...m, card: k, published: new Date().toISOString() });
      } finally {
        publishing.current = false;
      }
    },
    [T, buildCard, putMe],
  );

  /** Find or open your home after signing in. */
  const ensureHome = useCallback(
    async (login: string) => {
      const m = meRef.current;
      if (m && L.key(m.login) === L.key(login)) return m;
      const found = await T.findHome(login);
      let next: L.Me;
      if (found?.open) {
        const old = parseCard(found.body, found.author);
        next = { login: found.author || login, issue: found.issue, bio: old?.bio ?? "", plaza: old?.plaza ?? true };
      } else {
        const pk = await api.socialPublicKey();
        const card = await buildCard(login, pk, "", true);
        if (!card) throw new SocialUserError("noPet");
        const issue = await T.createHome(login, cardBody(card));
        next = { login, issue, bio: "", plaza: true, card: cardKey(card), published: new Date().toISOString() };
      }
      // Read messages from the last month (someone may have written before this computer signed in).
      if (!inboxRef.current) inboxRef.current = { since: new Date(Date.now() - 30 * 24 * 3600_000).toISOString(), etag: "", seen: [] };
      await putMe(next);
      return next;
    },
    [T, buildCard, putMe],
  );

  // ---------------------------------------------------------------- sending
  /** Seal a message for someone's key and leave it in their home. */
  const sendTo = useCallback(
    async (to: { login: string; issue: number; pk: string }, payload: Payload) => {
      const m = meRef.current;
      if (!m) throw new SocialUserError("signIn");
      if (!to.pk) throw new SocialUserError("noKey");
      const env = { v: 1, ...payload, from: m.login, to: to.login, at: new Date().toISOString() };
      const sealed = await api.socialSeal(to.pk, JSON.stringify(env));
      try {
        return await T.post(to.issue, commentBody(sealed));
      } catch (e) {
        if (e instanceof SocialError && (e.status === 404 || e.status === 410 || e.status === 403)) throw new SocialUserError("theirHome");
        throw e;
      }
    },
    [T],
  );

  const friendTarget = (who: string) => {
    const f = friendsRef.current.friends[L.key(who)];
    if (!f) throw new SocialUserError("notFriend");
    if (!f.card?.pk) throw new SocialUserError("noKey");
    return { login: f.login, issue: f.issue, pk: f.card.pk };
  };

  // ---------------------------------------------------------------- reading the inbox
  /** The sender's card, if the key that sealed the message is the one on it. */
  /** Homes looked up during one read of the inbox (a flood from one account costs one lookup). */
  const homeCache = useRef(new Map<string, Promise<Awaited<ReturnType<SocialTransport["findHome"]>>>>());
  const senderCard = useCallback(
    async (who: string, pk: string): Promise<{ card: PetCard; issue: number } | null> => {
      const k = L.key(who);
      const f = friendsRef.current.friends[k];
      if (f?.card?.pk === pk) return { card: f.card, issue: f.issue };
      let lookup = homeCache.current.get(k);
      if (!lookup) {
        lookup = T.findHome(who);
        homeCache.current.set(k, lookup);
      }
      const home = await lookup;
      if (!home?.open) return null;
      const card = parseCard(home.body, home.author);
      if (!card || card.pk !== pk) return null;
      if (f) await mutFriends((fr) => ({ ...fr, friends: { ...fr.friends, [k]: { ...f, card, issue: home.issue, checked: new Date().toISOString() } } }));
      return { card, issue: home.issue };
    },
    [T, mutFriends],
  );

  const handle = useCallback(
    async (c: Comment, m: L.Me) => {
      const who = c.author;
      const k = L.key(who);
      if (!validLogin(who) || friendsRef.current.blocked.includes(k)) return;
      const sealed = sealedOf(c.body);
      if (!sealed) return;
      const opened = await api.socialOpen(sealed).catch(() => null);
      if (!opened) return;
      const env = parseEnvelope(opened.text);
      if (!env || L.key(env.from) !== k || L.key(env.to) !== L.key(m.login)) return;
      const sender = await senderCard(who, opened.from);
      if (!sender) return;
      const at = c.created || env.at;
      const id = `c${c.id}`;
      const tt = tRef.current;
      const fr = friendsRef.current;
      const isFriend = !!fr.friends[k];
      const name = sender.card.name || who;
      const befriend = async () => {
        await mutFriends((f) => ({
          ...f,
          incoming: L.omit(f.incoming, k),
          outgoing: L.omit(f.outgoing, k),
          friends: { ...f.friends, [k]: { login: who, since: at, issue: sender.issue, card: sender.card, checked: new Date().toISOString() } },
        }));
        await addLog([{ id, at, kind: "friend", with: who, dir: "in" }]);
      };
      switch (env.t) {
        case "req":
          if (isFriend || fr.outgoing[k]) {
            // Already friends (they started over), or you both asked: be friends. Answered at
            // most once a day (a stream of requests can't make your account post a stream of replies).
            if (!isFriend) await befriend();
            if (L.sentToday(logRef.current, "friend", new Date(), who).length) return;
            const cid = await sendTo({ login: who, issue: sender.issue, pk: sender.card.pk }, { t: "accept" }).catch(() => undefined);
            await addLog([{ id: rid(), at: new Date().toISOString(), kind: "friend", with: who, dir: "out", ...(cid ? { cid } : {}) }]);
            return;
          }
          await mutFriends((f) => ({ ...f, incoming: { ...f.incoming, [k]: { login: who, at, issue: sender.issue, card: sender.card, ...(env.text ? { text: env.text } : {}) } } }));
          void api.petSay(tt("social.say.request", { who }));
          return;
        case "accept":
          if (fr.outgoing[k]) {
            await befriend();
            void api.petSay(tt("social.say.accepted", { who: name }));
          }
          return;
        case "bye":
          await mutFriends((f) => ({ ...f, friends: L.omit(f.friends, k), incoming: L.omit(f.incoming, k) }));
          return;
      }
      if (!isFriend) return;
      if (env.t === "note") {
        await addLog([{ id, at, kind: "note", with: who, dir: "in", text: env.text }]);
        void api.petSay(tt("social.say.note", { who: name, text: env.text }));
      } else if (env.t === "gift") {
        await addLog([{ id, at, kind: "gift", with: who, dir: "in", gift: env.gift, ...(env.treat ? { treat: true } : {}) }]);
        void api.petSay(tt(env.treat ? "social.say.treated" : "social.say.gift", { who: name }));
      } else if (env.t === "focus") {
        await addLog([{ id, at, kind: "invite", with: who, dir: "in", minutes: env.minutes }]);
        void api.petSay(tt("social.say.invite", { who: name, n: env.minutes }));
      } else if (env.t === "visit") {
        await addLog([{ id, at, kind: "visit", with: who, dir: "in", until: env.until }]);
        if (Date.now() - Date.parse(at) < L.GUEST_WINDOW_MS) {
          const guest: L.Guest = { id, login: who, card: sender.card, at, source: "visit", close: L.closeLevel(L.closeness(logRef.current, who)) };
          await mutGuests((g) => [...g.filter((x) => x.id !== id), guest]);
          void api.socialGuest(guest);
        }
      }
    },
    [senderCard, mutFriends, addLog, mutGuests, sendTo],
  );

  const checkInbox = useCallback(async () => {
    const m = meRef.current;
    if (!m) return;
    const ib: L.Inbox = inboxRef.current ?? { since: new Date(Date.now() - 30 * 24 * 3600_000).toISOString(), etag: "", seen: [] };
    const r = await T.inbox(m.issue, ib.since, ib.etag || undefined);
    if (!r) return;
    const seen = new Set<number>(ib.seen);
    const fresh = r.comments.filter((c) => !seen.has(c.id)).sort((a, b) => a.created.localeCompare(b.created));
    homeCache.current = new Map();
    const perAuthor = new Map<string, number>();
    let complete = true;
    for (const c of fresh) {
      const who = L.key(c.author);
      // Someone who isn't a friend gets a few messages read per check; the rest are skipped.
      const n = (perAuthor.get(who) ?? 0) + 1;
      perAuthor.set(who, n);
      const skip = who === L.key(m.login) || (!friendsRef.current.friends[who] && n > 3);
      if (!skip) {
        try {
          await handle(c, m);
        } catch (e) {
          // Couldn't finish (GitHub unreachable…): this one and the rest are read next time.
          console.warn("[social]", e);
          complete = false;
          break;
        }
      }
      seen.add(c.id);
    }
    const since = complete ? r.comments.reduce((s, c) => (c.updated > s ? c.updated : s), ib.since) : ib.since;
    const next: L.Inbox = { since, etag: complete && since === ib.since ? r.etag : "", seen: [...seen] };
    inboxRef.current = next;
    await L.saveInbox(next);
  }, [T, handle]);

  const friendsAt = useRef(0);
  /** Friends' cards (304 when nothing changed, which costs nothing). */
  const checkFriends = useCallback(async () => {
    friendsAt.current = Date.now();
    for (const f of Object.values(friendsRef.current.friends) as L.Friend[]) {
      const r = await T.readHome(f.issue, f.etag).catch(() => null);
      if (!r) continue;
      const k = L.key(f.login);
      if (!r.home || !r.home.open) {
        // They left (or their home was closed): keep them until they come back.
        await mutFriends((fr) => (fr.friends[k] ? { ...fr, friends: { ...fr.friends, [k]: { ...fr.friends[k], etag: "", checked: new Date().toISOString() } } } : fr));
        continue;
      }
      const card = L.key(r.home.author) === k ? parseCard(r.home.body, r.home.author) : null;
      await mutFriends((fr) => (fr.friends[k] ? { ...fr, friends: { ...fr.friends, [k]: { ...fr.friends[k], ...(card ? { card } : {}), etag: r.etag, checked: new Date().toISOString() } } } : fr));
    }
  }, [T, mutFriends]);

  // ---------------------------------------------------------------- the loop
  const polling = useRef(false);
  const pausedUntil = useRef(0);
  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof SocialError && e.message === "rate") {
        pausedUntil.current = Date.now() + 15 * MIN;
        setConn("rate");
      } else if (/过期|expired/i.test(errorText(e))) {
        setConn("expired");
        void refreshStatus();
      } else if (!(e instanceof SocialError)) setConn("offline");
      console.warn("[social]", e);
    },
    [refreshStatus],
  );

  const poll = useCallback(async () => {
    const st = statusRef.current;
    if (polling.current || Date.now() < pausedUntil.current || !st?.signedIn) return;
    polling.current = true;
    try {
      const m = meRef.current ?? (await ensureHome(st.login));
      if (!m) return;
      await checkInbox();
      if (Date.now() - friendsAt.current >= FRIENDS_EVERY) await checkFriends();
      await publish(false);
      setConn("ok");
    } catch (e) {
      fail(e);
    } finally {
      polling.current = false;
    }
  }, [ensureHome, checkInbox, checkFriends, publish, fail]);

  // ---------------------------------------------------------------- studying together
  // Every minute you focus, friends whose card says they're focusing too (seen in the last few
  // minutes) count as studying with you; when the session ends it goes in the log, and 20 minutes
  // or more together gives a little bonus.
  const [buddies, setBuddies] = useState<PetCard[]>([]);
  const together = useRef<{ key: string; minutes: Record<string, number> }>({ key: "", minutes: {} });
  const finishSession = useCallback(async () => {
    const { key, minutes }: { key: string; minutes: Record<string, number> } = together.current;
    together.current = { key: "", minutes: {} };
    setBuddies([]);
    void api.socialBuddies([]);
    const at = new Date().toISOString();
    const done: [string, number][] = Object.entries(minutes).filter(([, n]) => n >= 5);
    if (!key || !done.length) return;
    await addLog(done.map(([who, n]) => ({ id: `f${key}-${L.key(who)}`, at, kind: "focus" as const, with: who, dir: "out" as const, minutes: n })));
    const best = Math.max(...done.map(([, n]) => n));
    if (best >= 20) {
      // A fifth more than a focus session's coins (15 per 25 minutes).
      const coins = Math.max(3, Math.round((best / 25) * 3));
      const r = await actNow((s) => grant(s, `cofocus:${key}`, { coins }));
      const who = done.sort((a, b) => b[1] - a[1])[0][0];
      const name = friendsRef.current.friends[L.key(who)]?.card?.name || who;
      if (r.ok) void api.petSay(tRef.current("social.say.cofocus", { who: name, n: best, coins }));
    }
  }, [addLog]);

  const minute = useCallback(async () => {
    const f = getFocus();
    const focusing = f.phase === "focus" && !f.paused;
    if (!focusing) {
      if (together.current.key) await finishSession();
      await publish(false).catch(() => {});
      return;
    }
    if (together.current.key && together.current.key !== f.startedAt) await finishSession();
    together.current.key = f.startedAt;
    await publish(false).catch(() => {});
    if (Date.now() - friendsAt.current >= 2 * MIN) await checkFriends().catch(() => {});
    const now = Date.now();
    const list = (Object.values(friendsRef.current.friends) as L.Friend[]).map((x) => x.card).filter((c): c is PetCard => !!c && c.status === "focus" && now - Date.parse(c.seen) < 12 * MIN);
    for (const c of list) together.current.minutes[c.login] = (together.current.minutes[c.login] ?? 0) + 1;
    setBuddies(list);
    void api.socialBuddies(list.slice(0, 2));
  }, [finishSession, publish, checkFriends]);

  const signedIn = enabled && !!status?.signedIn && !!status.ready;
  useEffect(() => {
    if (!signedIn) return;
    const first = window.setTimeout(() => void poll(), 4000);
    const id = window.setInterval(() => void poll(), INBOX_EVERY);
    // Focus starting or ending shows on the card within a couple of minutes.
    const st = window.setInterval(() => void minute(), MIN);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
      window.clearInterval(st);
    };
  }, [signedIn, poll, minute]);

  // ---------------------------------------------------------------- actions
  const guard = <R,>(fn: () => Promise<R>) =>
    fn().catch((e) => {
      if (!(e instanceof SocialUserError)) fail(e);
      throw e;
    });

  const loginRun = useRef(0);
  const startLogin = useCallback(async () => {
    const run = ++loginRun.current;
    const code = await api.socialLoginStart();
    setSignin(code);
    let interval = Math.max(5, code.interval);
    const deadline = Date.now() + code.expiresIn * 1000;
    try {
      while (loginRun.current === run && Date.now() < deadline) {
        await sleep(interval * 1000);
        if (loginRun.current !== run) return;
        const r = await api.socialLoginPoll(code.deviceCode);
        if (r.status === "slow_down") interval += 5;
        if (r.status === "ok") {
          const s = await refreshStatus();
          if (s?.signedIn) {
            await ensureHome(s.login);
            await publish(true).catch(() => {});
            void poll();
          }
          return;
        }
      }
      if (loginRun.current === run) throw new SocialUserError("codeExpired");
    } finally {
      if (loginRun.current === run) setSignin(null);
    }
  }, [refreshStatus, ensureHome, publish, poll]);

  const cancelLogin = useCallback(() => {
    loginRun.current++;
    setSignin(null);
  }, []);

  const value = useMemo<Social>(() => {
    const pending = Object.keys(friends.incoming).length;
    const v: Social = {
      enabled,
      status,
      me,
      friends,
      log,
      guests,
      buddies,
      conn,
      signin,
      pending,
      startLogin,
      cancelLogin,
      logout: async () => {
        await api.socialLogout();
        await refreshStatus();
      },
      leave: async () => {
        const m = meRef.current;
        if (m && statusRef.current?.signedIn) {
          // Take back what you sent (what the log remembers, and anything else of yours still in the
          // plaza), then empty and close your home. If the home can't be closed, nothing local is
          // deleted, so you can try again.
          const ids = new Set<number>((logRef.current as L.SocialEvent[]).filter((e) => e.dir === "out" && e.cid).map((e) => e.cid!));
          for (const id of await T.myComments(m.login).catch(() => [] as number[])) ids.add(id);
          for (const id of ids) await T.remove(id).catch(() => {});
          try {
            await T.updateHome(m.issue, "🐾 *（已离开 Kero 宠物社交 · Left Kero pet friends）*\n", true);
          } catch (e) {
            if (!(e instanceof SocialError && (e.status === 404 || e.status === 410))) throw e;
          }
        }
        await api.socialForget();
        meRef.current = null;
        friendsRef.current = L.emptyFriends();
        logRef.current = [];
        guestsRef.current = [];
        inboxRef.current = null;
        setMe(null);
        setFriends(L.emptyFriends());
        setLog([]);
        setGuests([]);
        setConn("");
        await refreshStatus();
      },
      recheck: async () => {
        await refreshStatus();
      },
      refresh: async () => {
        friendsAt.current = 0;
        await poll();
      },
      request: (input, text) =>
        guard(async () => {
          const m = meRef.current;
          if (!m) throw new SocialUserError("signIn");
          let who = input.trim().replace(/^@/, "");
          let home = null as Awaited<ReturnType<SocialTransport["findHome"]>>;
          const link = /pet-plaza\/issues\/(\d+)/.exec(who);
          if (link) {
            const r = await T.readHome(Number(link[1]));
            home = r?.home ?? null;
            who = home?.author ?? "";
          }
          if (!validLogin(who)) throw new SocialUserError("badName");
          const k = L.key(who);
          if (k === L.key(m.login)) throw new SocialUserError("self");
          const fr = friendsRef.current;
          if (fr.friends[k]) throw new SocialUserError("already");
          if (fr.incoming[k]) {
            await v.accept(who);
            return fr.incoming[k].login;
          }
          if (L.sentToday(logRef.current, "friend").length >= L.REQUESTS_PER_DAY) throw new SocialUserError("tooMany");
          home ??= await T.findHome(who);
          const card = home?.open ? parseCard(home.body, home.author) : null;
          if (!home || !card) throw new SocialUserError("noHome");
          const login = home.author || who;
          const cid = await sendTo({ login, issue: home.issue, pk: card.pk }, { t: "req", ...(text?.trim() ? { text: text.trim() } : {}) });
          await mutFriends((f) => ({ ...f, blocked: f.blocked.filter((b) => b !== k), outgoing: { ...f.outgoing, [k]: { login, at: new Date().toISOString(), issue: home!.issue, card } } }));
          await addLog([{ id: rid(), at: new Date().toISOString(), kind: "friend", with: login, dir: "out", cid }]);
          return login;
        }),
      accept: (who) =>
        guard(async () => {
          const k = L.key(who);
          const inc = friendsRef.current.incoming[k];
          if (!inc) return;
          if (!inc.card?.pk) throw new SocialUserError("noKey");
          const cid = await sendTo({ login: inc.login, issue: inc.issue, pk: inc.card.pk }, { t: "accept" });
          await mutFriends((f) => ({
            ...f,
            incoming: L.omit(f.incoming, k),
            friends: { ...f.friends, [k]: { login: inc.login, since: new Date().toISOString(), issue: inc.issue, card: inc.card, checked: new Date().toISOString() } },
          }));
          await addLog([{ id: rid(), at: new Date().toISOString(), kind: "friend", with: inc.login, dir: "out", cid }]);
        }),
      decline: async (who) => {
        const k = L.key(who);
        await mutFriends((f) => ({ ...f, incoming: L.omit(f.incoming, k) }));
      },
      block: async (who) => {
        const k = L.key(who);
        await mutFriends((f) => ({
          ...f,
          friends: L.omit(f.friends, k),
          incoming: L.omit(f.incoming, k),
          outgoing: L.omit(f.outgoing, k),
          blocked: [...new Set([...f.blocked, k])],
        }));
        await mutGuests((g) => g.filter((x) => L.key(x.login) !== k));
      },
      unblock: async (who) => {
        const k = L.key(who);
        await mutFriends((f) => ({ ...f, blocked: f.blocked.filter((b) => b !== k) }));
      },
      unfriend: (who) =>
        guard(async () => {
          const k = L.key(who);
          const f = friendsRef.current.friends[k];
          if (!f) return;
          if (f.card?.pk) await sendTo({ login: f.login, issue: f.issue, pk: f.card.pk }, { t: "bye" }).catch(() => {});
          await mutFriends((fr) => ({ ...fr, friends: L.omit(fr.friends, k) }));
        }),
      note: (who, text) =>
        guard(async () => {
          const body = text.trim();
          if (!body) return;
          if (L.sentToday(logRef.current, "note", new Date(), who).length >= L.NOTES_PER_DAY) throw new SocialUserError("tooMany");
          const to = friendTarget(who);
          const cid = await sendTo(to, { t: "note", text: body });
          await addLog([{ id: rid(), at: new Date().toISOString(), kind: "note", with: to.login, dir: "out", text: body, cid }]);
        }),
      gift: (who, gift) =>
        guard(async () => {
          const to = friendTarget(who);
          if (L.sentToday(logRef.current, "gift").length >= L.GIFTS_SENT_PER_DAY) throw new SocialUserError("giftsToday");
          if ((gift.coins ?? 0) + L.coinsSentToday(logRef.current) > L.COINS_SENT_PER_DAY) throw new SocialUserError("coinsToday");
          const r = await actNow((s) => giveAway(s, gift));
          if (!r.ok) throw new SocialUserError(`pet:${r.error}`);
          try {
            const cid = await sendTo(to, { t: "gift", gift });
            await addLog([{ id: rid(), at: new Date().toISOString(), kind: "gift", with: to.login, dir: "out", gift, cid }]);
          } catch (e) {
            // It didn't go out: put it back.
            await actNow((s) => ({ ok: true, state: { ...s, coins: s.coins + (gift.coins ?? 0), items: gift.item ? { ...s.items, [gift.item]: (s.items[gift.item] ?? 0) + (gift.n ?? 1) } : s.items } }));
            throw e;
          }
        }),
      invite: (who, minutes) =>
        guard(async () => {
          const to = friendTarget(who);
          if (L.sentToday(logRef.current, "invite", new Date(), who).length >= 5) throw new SocialUserError("tooMany");
          const cid = await sendTo(to, { t: "focus", minutes });
          await addLog([{ id: rid(), at: new Date().toISOString(), kind: "invite", with: to.login, dir: "out", minutes, cid }]);
        }),
      visit: (who) =>
        guard(async () => {
          const to = friendTarget(who);
          const r = await actNow((s) => goVisit(s, to.login));
          if (!r.ok) throw new SocialUserError(`pet:${r.error}`);
          try {
            const until = r.state.away!.until;
            const cid = await sendTo(to, { t: "visit", until });
            await addLog([{ id: rid(), at: new Date().toISOString(), kind: "visit", with: to.login, dir: "out", until, cid }]);
          } catch (e) {
            await actNow((s) => recall(s));
            throw e;
          }
        }),
      treat: (guestId, item) =>
        guard(async () => {
          const g = guestsRef.current.find((x) => x.id === guestId);
          if (!g || g.treated) return;
          const gift: Gift = { item, n: 1 };
          if (g.source === "visit" && friendsRef.current.friends[L.key(g.login)]) {
            const to = friendTarget(g.login);
            const r = await actNow((s) => giveAway(s, gift));
            if (!r.ok) throw new SocialUserError(`pet:${r.error}`);
            const cid = await sendTo(to, { t: "gift", gift, treat: true });
            await addLog([{ id: rid(), at: new Date().toISOString(), kind: "gift", with: to.login, dir: "out", gift, treat: true, cid }]);
          } else {
            // A guest from a card file: it eats the snack here.
            const r = await actNow((s) => giveAway(s, gift));
            if (!r.ok) throw new SocialUserError(`pet:${r.error}`);
          }
          await mutGuests((list) => list.map((x) => (x.id === guestId ? { ...x, treated: true } : x)));
        }),
      setBio: async (bio) => {
        const m = meRef.current;
        if (!m) return;
        await putMe({ ...m, bio: bio.slice(0, 140) });
        await guard(() => publish(true));
      },
      setPresence: async (on) => {
        const m = meRef.current;
        if (!m) return;
        await putMe({ ...m, presence: on });
        await guard(() => publish(true));
      },
      setPlaza: async (on) => {
        const m = meRef.current;
        if (!m) return;
        await putMe({ ...m, plaza: on });
        await guard(() => publish(true));
      },
      exportCard: async () => {
        const m = meRef.current;
        const card = await buildCard(m?.login ?? "", "", m?.bio ?? "", false);
        if (!card) throw new SocialUserError("noPet");
        return JSON.stringify({ kerocard: 1, card }, null, 1);
      },
      importCard: async (text) => {
        let raw: { kerocard?: number; card?: { login?: unknown } };
        try {
          raw = JSON.parse(text);
        } catch {
          throw new SocialUserError("badCard");
        }
        const login = typeof raw?.card?.login === "string" && validLogin(raw.card.login) ? raw.card.login : "";
        const card = raw?.kerocard === 1 ? cleanCard(raw.card, login) : null;
        if (!card) throw new SocialUserError("badCard");
        const guest: L.Guest = { id: rid(), login, card, at: new Date().toISOString(), source: "card" };
        await mutGuests((g) => [...g, guest]);
        void api.socialGuest(guest);
        return card;
      },
    };
    return v;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, status, me, friends, log, guests, buddies, conn, signin, startLogin, cancelLogin, refreshStatus, poll, publish, buildCard, sendTo, mutFriends, addLog, mutGuests, T]);

  // The desktop pet treated a guest.
  const valueRef = useRef(value);
  valueRef.current = value;
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let un: (() => void) | undefined;
    void api
      .onSocialTreat((req) => void valueRef.current.treat(String(req.guest), String(req.item)).catch((e) => void api.petSay(errorOf(tRef.current, e))))
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [enabled]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** An error from pet friends, for people. */
export function errorOf(t: ReturnType<typeof useI18n>["t"], e: unknown): string {
  if (e instanceof SocialUserError) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return e.code.startsWith("pet:") ? t(`pet.err.${e.code.slice(4)}` as any) : t(`social.err.${e.code}` as any);
  }
  if (e instanceof SocialError) return e.message === "rate" ? t("social.err.rate") : t("social.err.github", { msg: e.message });
  return errorText(e);
}
