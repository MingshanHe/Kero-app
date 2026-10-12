// Mail groups: sort the inbox into groups (primary, academic, Gmail categories, your own) that can be
// shown, collapsed or hidden. Saved in the data folder (mail/groups.json) so every computer uses the
// same groups. The backend reads the same file to decide which new mail deserves a desktop notification
// (src-tauri/src/google/mailwatch.rs implements the same matching rules).
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import defaults from "./mail-groups.default.json";
import type { ThreadSummary } from "./types";

export type GroupMode = "show" | "collapse" | "hide";
export type RuleField = "from" | "domain" | "subject" | "to" | "list" | "category" | "bulk";

export interface MailRule {
  field: RuleField;
  value: string;
}

export interface MailGroup {
  id: string;
  /** "" = the built-in name in the current language. */
  name: string;
  emoji: string;
  mode: GroupMode;
  /** Desktop notification for new mail in this group. */
  notify: boolean;
  /** Mail matching any rule belongs here (groups are checked from top to bottom). */
  rules: MailRule[];
}

export interface MailGroupsConfig {
  version: number;
  /** Show the inbox in group sections (otherwise one list by time). */
  grouped: boolean;
  groups: MailGroup[];
  /** "a@b.com" or "@b.com" → group id. Wins over rules. */
  senders: Record<string, string>;
}

export const GROUPS_FILE = "mail/groups.json";
export const BUILTIN_GROUPS = ["primary", "academic", "updates", "forums", "social", "promotions"] as const;
export const RULE_FIELDS: RuleField[] = ["from", "domain", "subject", "to", "list", "category", "bulk"];
export const CATEGORIES = ["personal", "updates", "promotions", "social", "forums"] as const;
const MODES: GroupMode[] = ["show", "collapse", "hide"];

export const isBuiltin = (id: string) => (BUILTIN_GROUPS as readonly string[]).includes(id);

export function defaultGroups(): MailGroupsConfig {
  return normalize(JSON.parse(JSON.stringify(defaults)));
}

/** Accept anything that was in the file; fill gaps, drop junk, make sure "primary" exists. */
export function normalize(raw: unknown): MailGroupsConfig {
  const v = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const groups: MailGroup[] = [];
  for (const g of Array.isArray(v.groups) ? v.groups : []) {
    if (!g || typeof g !== "object") continue;
    const o = g as Record<string, unknown>;
    const id = typeof o.id === "string" && o.id.trim() ? o.id.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    groups.push({
      id,
      name: typeof o.name === "string" ? o.name : "",
      emoji: typeof o.emoji === "string" && o.emoji ? o.emoji : "📁",
      mode: MODES.includes(o.mode as GroupMode) ? (o.mode as GroupMode) : "show",
      notify: o.notify !== false,
      rules: (Array.isArray(o.rules) ? o.rules : [])
        .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
        .filter((r) => RULE_FIELDS.includes(r.field as RuleField))
        .map((r) => ({ field: r.field as RuleField, value: typeof r.value === "string" ? r.value : "" })),
    });
  }
  if (!seen.has("primary")) groups.unshift({ id: "primary", name: "", emoji: "📥", mode: "show", notify: true, rules: [] });
  const senders: Record<string, string> = {};
  if (v.senders && typeof v.senders === "object")
    for (const [k, id] of Object.entries(v.senders as Record<string, unknown>))
      if (typeof id === "string" && k.trim()) senders[k.trim().toLowerCase()] = id;
  return { version: 1, grouped: v.grouped !== false, groups, senders };
}

export async function loadGroups(): Promise<MailGroupsConfig> {
  try {
    const text = await api.dataRead(GROUPS_FILE);
    return text.trim() ? normalize(JSON.parse(text)) : defaultGroups();
  } catch {
    return defaultGroups();
  }
}

export async function saveGroups(cfg: MailGroupsConfig): Promise<void> {
  await api.dataWrite(GROUPS_FILE, JSON.stringify(normalize(cfg), null, 2));
}

/** What the rules look at. */
type Facts = Pick<ThreadSummary, "from" | "fromEmail" | "subject" | "labels"> & { to?: string; list?: string; bulk?: boolean };

export const domainOf = (email: string) => email.trim().toLowerCase().split("@")[1] ?? "";

/** Free mail providers: putting the whole domain in a group makes no sense. */
const PUBLIC_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "yahoo.co.jp",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.de", "mail.com",
  "qq.com", "foxmail.com", "163.com", "126.com", "yeah.net", "sina.com", "sohu.com", "aliyun.com",
  "naver.com", "docomo.ne.jp", "ezweb.ne.jp", "softbank.ne.jp", "i.softbank.jp", "nifty.com", "ybb.ne.jp",
]);
export const isPublicDomain = (domain: string) => PUBLIC_DOMAINS.has(domain.trim().toLowerCase());

function matches(r: MailRule, m: Facts, domain: string): boolean {
  if (r.field === "bulk") return !!m.bulk;
  const v = r.value.trim().toLowerCase();
  if (!v) return false;
  switch (r.field) {
    case "from":
      return `${m.from} <${m.fromEmail}>`.toLowerCase().includes(v);
    case "domain": {
      const d = v.replace(/^[@.]+/, "");
      return !!d && (domain === d || domain.endsWith(`.${d}`));
    }
    case "subject":
      return m.subject.toLowerCase().includes(v);
    case "to":
      return (m.to ?? "").toLowerCase().includes(v);
    case "list":
      return (m.list ?? "").toLowerCase().includes(v);
    case "category":
      return m.labels.some((l) => l.toLowerCase() === `category_${v}`);
  }
  return false;
}

/** Group id for a sender assignment: exact address first, then the domain and its parents. */
export function senderGroup(cfg: MailGroupsConfig, email: string): string | null {
  const e = email.trim().toLowerCase();
  const ok = (id: string | undefined) => (id && cfg.groups.some((g) => g.id === id) ? id : null);
  const exact = ok(cfg.senders[e]);
  if (exact) return exact;
  const parts = domainOf(e).split(".").filter(Boolean);
  for (let i = 0; i < parts.length - 1; i++) {
    const hit = ok(cfg.senders[`@${parts.slice(i).join(".")}`]);
    if (hit) return hit;
  }
  return null;
}

/** Which group a thread belongs to. */
export function classify(cfg: MailGroupsConfig, m: Facts): string {
  const assigned = senderGroup(cfg, m.fromEmail);
  if (assigned) return assigned;
  const domain = domainOf(m.fromEmail);
  for (const g of cfg.groups) if (g.rules.some((r) => matches(r, m, domain))) return g.id;
  return cfg.groups.some((g) => g.id === "primary") ? "primary" : cfg.groups[0]?.id ?? "primary";
}

/** The key under which a sender is stored: the address, or "@domain" for the whole domain. */
export const senderKey = (email: string, wholeDomain: boolean) => (wholeDomain ? `@${domainOf(email)}` : email.trim().toLowerCase());

/** The sender key that currently decides this address (exact or a domain), if any. */
export function assignedKey(cfg: MailGroupsConfig, email: string): string | null {
  const e = email.trim().toLowerCase();
  if (cfg.senders[e]) return e;
  const parts = domainOf(e).split(".").filter(Boolean);
  for (let i = 0; i < parts.length - 1; i++) {
    const k = `@${parts.slice(i).join(".")}`;
    if (cfg.senders[k]) return k;
  }
  return null;
}

export const newGroupId = () => `g-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Groups with live updates (edits here and synced changes from another computer). */
export function useMailGroups() {
  const [cfg, setCfg] = useState<MailGroupsConfig>(defaultGroups);
  const reload = useCallback(() => {
    void loadGroups().then(setCfg);
  }, []);
  useEffect(() => {
    reload();
    let un: (() => void) | undefined;
    let alive = true;
    api
      .onVaultChanged((paths) => {
        if (paths.includes(GROUPS_FILE)) reload();
      })
      .then((u) => (alive ? (un = u) : u()));
    return () => {
      alive = false;
      un?.();
    };
  }, [reload]);
  const save = useCallback(async (next: MailGroupsConfig) => {
    const clean = normalize(next);
    setCfg(clean);
    await saveGroups(clean);
  }, []);
  return { cfg, save, reload };
}
