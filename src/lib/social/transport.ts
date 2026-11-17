// Where homes and messages live. Today: GitHub issues in Kero-Agent/pet-plaza (one issue per pet
// home, one comment per message). Everything else talks to this interface, so a real server can
// replace GitHub later without touching the features.
import { api } from "../api";

export interface HomeRef {
  issue: number;
  author: string;
  body: string;
  open: boolean;
}

export interface Comment {
  id: number;
  author: string;
  body: string;
  created: string;
  updated: string;
}

export interface SocialTransport {
  /** The home of a GitHub user, if they have one. */
  findHome(login: string): Promise<HomeRef | null>;
  createHome(login: string, body: string): Promise<number>;
  updateHome(issue: number, body: string, close?: boolean): Promise<void>;
  /** A home again; null when unchanged since `etag`. */
  readHome(issue: number, etag?: string): Promise<{ home: HomeRef | null; etag: string } | null>;
  /** Comments since a time; null when nothing changed since `etag`. */
  inbox(issue: number, since: string, etag?: string): Promise<{ comments: Comment[]; etag: string } | null>;
  post(issue: number, body: string): Promise<number>;
  remove(commentId: number): Promise<void>;
  /** Ids of the comments one person left anywhere in the plaza (newest 2 000; older ones are cleaned up anyway). */
  myComments(login: string): Promise<number[]>;
}

export class SocialError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const R = "/repos/Kero-Agent/pet-plaza";
export const homeTitle = (login: string) => `home: ${login}`;
export const homeUrl = (issue: number) => `https://github.com/Kero-Agent/pet-plaza/issues/${issue}`;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const validLogin = (s: string) => LOGIN.test(s);

type Raw = Record<string, unknown>;
const login = (u: unknown) => String((u as Raw | null)?.login ?? "");

async function call(method: string, path: string, body?: unknown, etag?: string) {
  const r = await api.socialApi(method, path, body, etag);
  if (r.status === 304) return { ...r, unchanged: true as const };
  if (r.status >= 400) {
    const msg = String((r.body as Raw | null)?.message ?? `GitHub ${r.status}`);
    throw new SocialError(r.status === 403 && r.remaining === 0 ? "rate" : msg, r.status);
  }
  return { ...r, unchanged: false as const };
}

const homeOf = (x: Raw): HomeRef => ({ issue: Number(x.number), author: login(x.user), body: String(x.body ?? ""), open: x.state === "open" });

export const githubTransport: SocialTransport = {
  async findHome(who) {
    if (!validLogin(who)) return null;
    const r = await call("GET", `${R}/issues?creator=${encodeURIComponent(who)}&state=all&per_page=30`);
    const list = (Array.isArray(r.body) ? r.body : []) as Raw[];
    const homes = list.filter((x) => !x.pull_request && String(x.title ?? "").trim().toLowerCase() === homeTitle(who).toLowerCase() && login(x.user).toLowerCase() === who.toLowerCase());
    const h = homes.find((x) => x.state === "open") ?? homes[0];
    return h ? homeOf(h) : null;
  },
  async createHome(who, body) {
    const r = await call("POST", `${R}/issues`, { title: homeTitle(who), body });
    return Number((r.body as Raw).number);
  },
  async updateHome(issue, body, close) {
    await call("PATCH", `${R}/issues/${issue}`, { body, ...(close ? { state: "closed" } : {}) });
  },
  async readHome(issue, etag) {
    try {
      const r = await call("GET", `${R}/issues/${issue}`, undefined, etag);
      if (r.unchanged) return null;
      return { home: homeOf(r.body as Raw), etag: r.etag };
    } catch (e) {
      if (e instanceof SocialError && (e.status === 404 || e.status === 410)) return { home: null, etag: "" };
      throw e;
    }
  },
  async inbox(issue, since, etag) {
    const out: Comment[] = [];
    let tag = "";
    for (let page = 1; page <= 5; page++) {
      const r = await call("GET", `${R}/issues/${issue}/comments?per_page=100&page=${page}&since=${encodeURIComponent(since)}`, undefined, page === 1 ? etag : undefined);
      if (r.unchanged) return null;
      if (page === 1) tag = r.etag;
      const list = (Array.isArray(r.body) ? r.body : []) as Raw[];
      for (const c of list) out.push({ id: Number(c.id), author: login(c.user), body: String(c.body ?? ""), created: String(c.created_at ?? ""), updated: String(c.updated_at ?? c.created_at ?? "") });
      if (list.length < 100) break;
    }
    return { comments: out, etag: tag };
  },
  async post(issue, body) {
    const r = await call("POST", `${R}/issues/${issue}/comments`, { body });
    return Number((r.body as Raw).id);
  },
  async myComments(who) {
    const out: number[] = [];
    for (let page = 1; page <= 20; page++) {
      const r = await call("GET", `${R}/issues/comments?per_page=100&page=${page}&sort=created&direction=desc`);
      const list = (Array.isArray(r.body) ? r.body : []) as Raw[];
      for (const c of list) if (login(c.user).toLowerCase() === who.toLowerCase()) out.push(Number(c.id));
      if (list.length < 100) break;
    }
    return out;
  },
  async remove(id) {
    try {
      await call("DELETE", `${R}/issues/comments/${id}`);
    } catch (e) {
      if (!(e instanceof SocialError && e.status === 404)) throw e;
    }
  },
};
