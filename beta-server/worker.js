// Kero beta license server (Cloudflare Worker + one KV namespace).
//
//   /                 download page: enter a beta key, download the installer
//   /admin            license list for the developer (ADMIN_TOKEN)
//   /latest.json      update feed for beta builds
//   POST /api/activate   {key, deviceId, deviceName, version, os}
//   POST /api/validate   same body
//   POST /download       form {key, os}            → installer
//   GET  /api/file/:os   headers X-Kero-Key/Device → installer (in-app update)
//   /api/admin/...       license management (Authorization: Bearer ADMIN_TOKEN)
//   POST /api/auth/google        {idToken, deviceId, deviceName, os, kind, version} → session
//   POST /api/auth/session       Authorization: Bearer <session>  → account status
//   POST /api/auth/logout        end this session
//   POST /api/account/redeem     {key} → beta access through a license key
//   POST /api/account/devices/remove {deviceId}
//   POST /api/account/delete     delete the account
//
// Accounts (Google sign-in, v0.9): beta access is given per account — the
// developer invites an email (or the user redeems a license key) — and each
// account can be used on a few devices (MAX_DESKTOPS / MAX_MOBILES).
//
// KV layout (binding DB):
//   lic:<KEY>   license record (JSON value, same JSON as metadata for listing)
//   file:mac / file:win   installers (binary), metadata {name, size, sha256}
//   meta:release          {version, date, notes, mac, win}
//   acct:<email>          account {email, name, access, accessVia, licenseKey, devices[], revoked}
//   invite:<email>        invited before the first sign-in {email, note, created}
//   sess:<token>          session {email, deviceId, created} (expires)

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
const FILES = { mac: "file:mac", win: "file:win" };

// ------------------------------------------------------------------ helpers

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const html = (body) =>
  new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
    },
  });

export function newKey() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return `KERO-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

export const normKey = (k) => String(k || "").trim().toUpperCase().replace(/\s+/g, "");

const nowIso = () => new Date().toISOString();

function timingSafeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function isAdmin(req, env) {
  const h = req.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  return !!env.ADMIN_TOKEN && token.length > 0 && timingSafeEqual(token, env.ADMIN_TOKEN);
}

/** Small summary kept as KV metadata so the list needs one call (≤1024 bytes). */
function summary(rec) {
  const m = {
    key: rec.key,
    name: (rec.name || "").slice(0, 80),
    email: (rec.email || "").slice(0, 80),
    note: (rec.note || "").slice(0, 160),
    created: rec.created,
    revoked: !!rec.revoked,
    revokedAt: rec.revokedAt || null,
    device: rec.device ? { name: (rec.device.name || "").slice(0, 60), os: rec.device.os || "", boundAt: rec.device.boundAt } : null,
    lastSeen: rec.lastSeen || null,
    lastVersion: rec.lastVersion || null,
    downloads: rec.downloads || 0,
  };
  return m;
}

async function getLicense(env, key) {
  if (!key) return null;
  return env.DB.get(`lic:${key}`, "json");
}

async function putLicense(env, rec) {
  await env.DB.put(`lic:${rec.key}`, JSON.stringify(rec), { metadata: summary(rec) });
}

async function body(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

// ------------------------------------------------------------------ accounts

const SESSION_TTL = 180 * 86400; // seconds
let JWKS_CACHE = null;

function b64urlBytes(s) {
  const b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

function randomToken(n = 32) {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function googleKeys(env, refresh) {
  if (env.__JWKS) return env.__JWKS; // tests
  if (!refresh && JWKS_CACHE && Date.now() - JWKS_CACHE.at < 3600_000) return JWKS_CACHE.keys;
  const r = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!r.ok) throw new Error("google_keys");
  const j = await r.json();
  JWKS_CACHE = { at: Date.now(), keys: j.keys || [] };
  return JWKS_CACHE.keys;
}

export function clientIds(env) {
  return String(env.GOOGLE_CLIENT_IDS || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Verify a Google ID token (RS256, issuer, audience, expiry, verified email). */
export async function verifyGoogle(env, token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("bad_token");
  const dec = new TextDecoder();
  const header = JSON.parse(dec.decode(b64urlBytes(parts[0])));
  const p = JSON.parse(dec.decode(b64urlBytes(parts[1])));
  if (header.alg !== "RS256") throw new Error("bad_token");
  let jwk = (await googleKeys(env, false)).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await googleKeys(env, true)).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("bad_token");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new Error("bad_token");
  if (!["accounts.google.com", "https://accounts.google.com"].includes(p.iss)) throw new Error("bad_token");
  const ids = clientIds(env);
  if (!ids.length || !ids.includes(p.aud)) throw new Error("bad_audience");
  if (!p.exp || p.exp * 1000 < Date.now() - 60_000) throw new Error("expired");
  if (!p.email || p.email_verified === false || p.email_verified === "false") throw new Error("no_email");
  return { email: String(p.email).toLowerCase(), name: String(p.name || "").slice(0, 80), picture: String(p.picture || "").slice(0, 300), sub: String(p.sub || "") };
}

const normEmail = (e) => String(e || "").trim().toLowerCase();

function acctSummary(a) {
  return {
    email: a.email,
    name: (a.name || "").slice(0, 80),
    access: !!a.access && !a.revoked,
    accessVia: a.accessVia || "",
    revoked: !!a.revoked,
    created: a.created,
    lastSeen: a.lastSeen || null,
    devices: (a.devices || []).length,
    note: (a.note || "").slice(0, 120),
  };
}

async function getAccount(env, email) {
  if (!email) return null;
  return env.DB.get(`acct:${normEmail(email)}`, "json");
}

async function putAccount(env, a) {
  await env.DB.put(`acct:${a.email}`, JSON.stringify(a), { metadata: acctSummary(a) });
}

function limits(env) {
  return { desktop: parseInt(env.MAX_DESKTOPS || "2", 10) || 2, mobile: parseInt(env.MAX_MOBILES || "1", 10) || 1 };
}

/** Does this account currently have beta access? (A license it redeemed may have been revoked since.) */
async function hasAccess(env, a) {
  if (!a || a.revoked || !a.access) return false;
  if (a.accessVia === "license" && a.licenseKey) {
    const lic = await getLicense(env, a.licenseKey);
    if (!lic || lic.revoked) return false;
  }
  return true;
}

function deviceInfo(b) {
  return {
    id: String(b.deviceId || "").slice(0, 64),
    name: String(b.deviceName || "").slice(0, 60),
    os: String(b.os || "").slice(0, 16),
    kind: b.kind === "mobile" ? "mobile" : "desktop",
    version: String(b.version || "").slice(0, 32),
  };
}

/** Register the device if there's room; returns true when it's on the account. */
function attachDevice(env, a, d) {
  a.devices = a.devices || [];
  const known = a.devices.find((x) => x.id === d.id);
  const now = nowIso();
  if (known) {
    known.lastSeen = now;
    known.name = d.name || known.name;
    known.version = d.version || known.version;
    return true;
  }
  if (!d.id) return false;
  const lim = limits(env)[d.kind];
  if (a.devices.filter((x) => x.kind === d.kind).length >= lim) return false;
  a.devices.push({ ...d, added: now, lastSeen: now });
  return true;
}

async function accountView(env, a, deviceId) {
  return {
    email: a.email,
    name: a.name || "",
    picture: a.picture || "",
    access: await hasAccess(env, a),
    accessVia: a.accessVia || "",
    deviceOk: (a.devices || []).some((x) => x.id === deviceId),
    limits: limits(env),
    devices: (a.devices || []).map((x) => ({ id: x.id, name: x.name, os: x.os, kind: x.kind, added: x.added, lastSeen: x.lastSeen, current: x.id === deviceId })),
  };
}

async function sessionOf(req, env) {
  const h = req.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (!token || token.length < 20) return null;
  const sess = await env.DB.get(`sess:${token}`, "json");
  if (!sess) return null;
  return { token, ...sess };
}

async function signInGoogle(env, b) {
  if (!clientIds(env).length) return { ok: false, error: "not_configured" };
  let who;
  try {
    who = await verifyGoogle(env, b.idToken);
  } catch (e) {
    return { ok: false, error: String(e.message || "bad_token") };
  }
  let a = await getAccount(env, who.email);
  const isNew = !a;
  if (!a) a = { email: who.email, created: nowIso(), access: false, accessVia: "", devices: [], revoked: false };
  a.name = who.name || a.name || "";
  a.picture = who.picture || a.picture || "";
  a.sub = who.sub || a.sub || "";
  a.lastSeen = nowIso();
  if (!a.access) {
    const inv = await env.DB.get(`invite:${who.email}`, "json");
    if (inv) {
      a.access = true;
      a.accessVia = "invite";
      a.note = inv.note || a.note || "";
      await env.DB.delete(`invite:${who.email}`);
    }
  }
  if (a.revoked) return { ok: false, error: "revoked" };
  const d = deviceInfo(b);
  attachDevice(env, a, d);
  await putAccount(env, a);
  const token = randomToken();
  await env.DB.put(`sess:${token}`, JSON.stringify({ email: a.email, deviceId: d.id, created: nowIso() }), { expirationTtl: SESSION_TTL });
  return { ok: true, token, isNew, account: await accountView(env, a, d.id) };
}

async function sessionStatus(req, env, b) {
  const sess = await sessionOf(req, env);
  if (!sess) return { ok: false, error: "signed_out" };
  const a = await getAccount(env, sess.email);
  if (!a) return { ok: false, error: "signed_out" };
  if (a.revoked) return { ok: false, error: "revoked" };
  const d = deviceInfo({ ...b, deviceId: sess.deviceId });
  const before = JSON.stringify(a.devices || []);
  const last = a.lastSeen ? Date.parse(a.lastSeen) : 0;
  attachDevice(env, a, d);
  if (JSON.stringify(a.devices) !== before || Date.now() - last > 3600_000) {
    a.lastSeen = nowIso();
    await putAccount(env, a);
  }
  // Keep active sessions alive.
  if (sess.created && Date.now() - Date.parse(sess.created) > 30 * 86400_000) {
    await env.DB.put(`sess:${sess.token}`, JSON.stringify({ email: a.email, deviceId: sess.deviceId, created: nowIso() }), { expirationTtl: SESSION_TTL });
  }
  return { ok: true, account: await accountView(env, a, sess.deviceId) };
}

async function accountAction(req, env, action) {
  const sess = await sessionOf(req, env);
  if (!sess) return { ok: false, error: "signed_out" };
  const a = await getAccount(env, sess.email);
  if (!a) return { ok: false, error: "signed_out" };
  const b = await body(req);
  if (action === "logout") {
    await env.DB.delete(`sess:${sess.token}`);
    return { ok: true };
  }
  if (action === "delete") {
    await env.DB.delete(`acct:${a.email}`);
    await env.DB.delete(`sess:${sess.token}`);
    return { ok: true };
  }
  if (a.revoked) return { ok: false, error: "revoked" };
  if (action === "redeem") {
    const key = normKey(b.key);
    const lic = await getLicense(env, key);
    if (!lic) return { ok: false, error: "invalid" };
    if (lic.revoked) return { ok: false, error: "revoked_key" };
    if (lic.redeemedBy && lic.redeemedBy !== a.email) return { ok: false, error: "redeemed" };
    lic.redeemedBy = a.email;
    if (!lic.email) lic.email = a.email;
    if (!lic.name) lic.name = a.name || "";
    await putLicense(env, lic);
    a.access = true;
    a.accessVia = "license";
    a.licenseKey = key;
  } else if (action === "remove-device") {
    const id = String(b.deviceId || "");
    a.devices = (a.devices || []).filter((x) => x.id !== id);
  } else {
    return { ok: false, error: "unknown" };
  }
  await putAccount(env, a);
  return { ok: true, account: await accountView(env, a, sess.deviceId) };
}

/** Website / in-app download by account: an ID token (website) or a session (app). */
async function accountForDownload(req, env, idToken) {
  if (idToken) {
    try {
      const who = await verifyGoogle(env, idToken);
      let a = await getAccount(env, who.email);
      if (!a) {
        const inv = await env.DB.get(`invite:${who.email}`, "json");
        if (inv) return { email: who.email, name: who.name, access: true };
      }
      return a && (await hasAccess(env, a)) ? a : { email: who.email, name: who.name, access: false };
    } catch {
      return null;
    }
  }
  const sess = await sessionOf(req, env);
  if (!sess) return null;
  const a = await getAccount(env, sess.email);
  if (!a || !(await hasAccess(env, a)) || !(a.devices || []).some((x) => x.id === sess.deviceId)) return null;
  return a;
}

// ------------------------------------------------------------------ app API

/** Shared check for activate / validate. */
async function check(env, b, bind) {
  const key = normKey(b.key);
  const deviceId = String(b.deviceId || "").slice(0, 64);
  const rec = await getLicense(env, key);
  if (!rec || !deviceId) return { ok: false, error: "invalid" };
  if (rec.revoked) return { ok: false, error: "revoked" };
  let changed = false;
  if (!rec.device) {
    if (!bind) return { ok: false, error: "invalid" };
    rec.device = {
      id: deviceId,
      name: String(b.deviceName || "").slice(0, 60),
      os: String(b.os || "").slice(0, 16),
      boundAt: nowIso(),
    };
    changed = true;
  } else if (rec.device.id !== deviceId) {
    return { ok: false, error: "other_device" };
  }
  // Keep KV writes low: refresh "last seen" at most once an hour.
  const last = rec.lastSeen ? Date.parse(rec.lastSeen) : 0;
  if (changed || Date.now() - last > 3600_000 || rec.lastVersion !== b.version) {
    rec.lastSeen = nowIso();
    rec.lastVersion = String(b.version || "").slice(0, 32);
    changed = true;
  }
  if (changed) await putLicense(env, rec);
  return { ok: true, license: { name: rec.name || "", email: rec.email || "", key: key } };
}

async function serveFile(env, os, rec) {
  const name = FILES[os];
  if (!name) return new Response("Unknown platform", { status: 404 });
  const { value, metadata } = await env.DB.getWithMetadata(name, "stream");
  if (!value) return new Response("No beta build has been uploaded yet.", { status: 404 });
  if (rec) {
    rec.downloads = (rec.downloads || 0) + 1;
    await putLicense(env, rec);
  }
  const fileName = (metadata && metadata.name) || (os === "mac" ? "Kero-beta.dmg" : "Kero-beta-setup.exe");
  const headers = {
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename="${fileName}"`,
    "cache-control": "no-store",
  };
  if (metadata && metadata.size) headers["content-length"] = String(metadata.size);
  return new Response(value, { headers });
}

// ------------------------------------------------------------------ admin API

async function listLicenses(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.DB.list({ prefix: "lic:", cursor });
    for (const k of page.keys) {
      if (k.metadata) out.push(k.metadata);
      else {
        const rec = await env.DB.get(k.name, "json");
        if (rec) out.push(summary(rec));
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  out.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return out;
}

async function admin(req, env, path) {
  if (!isAdmin(req, env)) return json({ error: "unauthorized" }, 401);
  if (path === "/api/admin/licenses" && req.method === "GET") {
    const release = await env.DB.get("meta:release", "json");
    return json({ licenses: await listLicenses(env), release });
  }
  if (path === "/api/admin/licenses" && req.method === "POST") {
    const b = await body(req);
    const count = Math.min(Math.max(parseInt(b.count || 1, 10) || 1, 1), 50);
    const created = [];
    for (let i = 0; i < count; i++) {
      const rec = {
        key: newKey(),
        name: String(b.name || "").slice(0, 80),
        email: String(b.email || "").slice(0, 80),
        note: String(b.note || "").slice(0, 160),
        created: nowIso(),
        revoked: false,
        device: null,
      };
      await putLicense(env, rec);
      created.push(summary(rec));
    }
    return json({ created });
  }
  const m = path.match(/^\/api\/admin\/licenses\/([A-Z0-9-]+)(?:\/(revoke|restore|reset|update))?$/);
  if (m) {
    const key = normKey(m[1]);
    const action = m[2];
    if (req.method === "DELETE" && !action) {
      await env.DB.delete(`lic:${key}`);
      return json({ ok: true });
    }
    if (req.method !== "POST") return json({ error: "method" }, 405);
    const rec = await getLicense(env, key);
    if (!rec) return json({ error: "not_found" }, 404);
    if (action === "revoke") {
      rec.revoked = true;
      rec.revokedAt = nowIso();
    } else if (action === "restore") {
      rec.revoked = false;
      rec.revokedAt = null;
    } else if (action === "reset") {
      rec.device = null;
    } else if (action === "update") {
      const b = await body(req);
      for (const f of ["name", "email", "note"]) if (typeof b[f] === "string") rec[f] = b[f].slice(0, f === "note" ? 160 : 80);
    }
    await putLicense(env, rec);
    return json({ license: summary(rec) });
  }
  if (path === "/api/admin/accounts" && req.method === "GET") {
    return json({ accounts: await listAccounts(env), invites: await listInvites(env), configured: clientIds(env).length > 0 });
  }
  if (path === "/api/admin/invites" && req.method === "POST") {
    const b = await body(req);
    const emails = String(b.emails || "")
      .split(/[\s,;，；]+/)
      .map(normEmail)
      .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
      .slice(0, 100);
    const added = [];
    for (const email of emails) {
      const a = await getAccount(env, email);
      if (a) {
        a.access = true;
        a.revoked = false;
        if (!a.accessVia || a.accessVia === "license") a.accessVia = a.accessVia || "invite";
        if (b.note) a.note = String(b.note).slice(0, 120);
        await putAccount(env, a);
      } else {
        await env.DB.put(`invite:${email}`, JSON.stringify({ email, note: String(b.note || "").slice(0, 120), created: nowIso() }), {
          metadata: { email, note: String(b.note || "").slice(0, 120), created: nowIso() },
        });
      }
      added.push(email);
    }
    return json({ added });
  }
  const inv = path.match(/^\/api\/admin\/invites\/(.+)$/);
  if (inv && req.method === "DELETE") {
    await env.DB.delete(`invite:${normEmail(decodeURIComponent(inv[1]))}`);
    return json({ ok: true });
  }
  const am = path.match(/^\/api\/admin\/accounts\/([^/]+)(?:\/(allow|revoke|restore|remove-device))?$/);
  if (am) {
    const email = normEmail(decodeURIComponent(am[1]));
    const action = am[2];
    if (req.method === "DELETE" && !action) {
      await env.DB.delete(`acct:${email}`);
      return json({ ok: true });
    }
    if (req.method === "GET" && !action) {
      const a = await getAccount(env, email);
      return a ? json({ account: { ...acctSummary(a), devices: a.devices || [], licenseKey: a.licenseKey || "" } }) : json({ error: "not_found" }, 404);
    }
    if (req.method !== "POST") return json({ error: "method" }, 405);
    const a = await getAccount(env, email);
    if (!a) return json({ error: "not_found" }, 404);
    const b = await body(req);
    if (action === "allow") {
      a.access = true;
      a.accessVia = a.accessVia === "license" ? "license" : "invite";
      a.revoked = false;
    } else if (action === "revoke") {
      a.revoked = true;
      a.access = false;
    } else if (action === "restore") {
      a.revoked = false;
      a.access = true;
    } else if (action === "remove-device") {
      a.devices = (a.devices || []).filter((x) => x.id !== String(b.deviceId || ""));
    }
    await putAccount(env, a);
    return json({ account: { ...acctSummary(a), devices: a.devices || [] } });
  }
  return json({ error: "not_found" }, 404);
}

async function listByPrefix(env, prefix, fallback) {
  const out = [];
  let cursor;
  do {
    const page = await env.DB.list({ prefix, cursor });
    for (const k of page.keys) {
      if (k.metadata) out.push(k.metadata);
      else {
        const rec = await env.DB.get(k.name, "json");
        if (rec) out.push(fallback(rec));
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

async function listAccounts(env) {
  const out = await listByPrefix(env, "acct:", acctSummary);
  out.sort((a, b) => String(b.lastSeen || b.created).localeCompare(String(a.lastSeen || a.created)));
  return out;
}

async function listInvites(env) {
  const out = await listByPrefix(env, "invite:", (r) => ({ email: r.email, note: r.note || "", created: r.created }));
  out.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return out;
}

// ------------------------------------------------------------------ router

// The website (GitHub Pages) checks a license before starting a download.
const SITE_ORIGINS = ["https://mingshanhe.github.io", "http://localhost:4180"];

function cors(req, res) {
  const origin = req.headers.get("origin") || "";
  if (!SITE_ORIGINS.includes(origin)) return res;
  const h = new Headers(res.headers);
  h.set("access-control-allow-origin", origin);
  h.set("access-control-allow-methods", "GET, POST, OPTIONS");
  h.set("access-control-allow-headers", "content-type");
  h.set("access-control-max-age", "86400");
  h.set("vary", "origin");
  return new Response(res.body, { status: res.status, headers: h });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (req.method === "OPTIONS" && (path === "/api/check" || path === "/api/config")) return cors(req, new Response(null, { status: 204 }));
    try {
      if (path === "/" && req.method === "GET") return html(DOWNLOAD_PAGE);
      if (path === "/admin" && req.method === "GET") return html(ADMIN_PAGE);

      if (path === "/api/auth/google" && req.method === "POST") return json(await signInGoogle(env, await body(req)));
      if (path === "/api/auth/session" && req.method === "POST") return json(await sessionStatus(req, env, await body(req)));
      if (path === "/api/auth/logout" && req.method === "POST") return json(await accountAction(req, env, "logout"));
      if (path === "/api/account/redeem" && req.method === "POST") return json(await accountAction(req, env, "redeem"));
      if (path === "/api/account/devices/remove" && req.method === "POST") return json(await accountAction(req, env, "remove-device"));
      if (path === "/api/account/delete" && req.method === "POST") return json(await accountAction(req, env, "delete"));
      if (path === "/api/config" && req.method === "GET") return cors(req, json({ google: clientIds(env).length > 0 }));

      if (path === "/api/activate" && req.method === "POST") return json(await check(env, await body(req), true));
      if (path === "/api/validate" && req.method === "POST") return json(await check(env, await body(req), false));

      // Download page: check a key before showing the buttons.
      if (path === "/api/check" && req.method === "POST") {
        const cb = await body(req);
        if (cb.idToken) {
          const a = await accountForDownload(req, env, cb.idToken);
          if (!a) return cors(req, json({ ok: false, error: "bad_token" }));
          if (!a.access) return cors(req, json({ ok: false, error: "not_invited", email: a.email }));
          const release = await env.DB.get("meta:release", "json");
          return cors(req, json({ ok: true, name: a.name || a.email, release }));
        }
        const rec = await getLicense(env, normKey(cb.key));
        if (!rec) return cors(req, json({ ok: false, error: "invalid" }));
        if (rec.revoked) return cors(req, json({ ok: false, error: "revoked" }));
        const release = await env.DB.get("meta:release", "json");
        return cors(req, json({ ok: true, name: rec.name || "", release }));
      }

      // Browser download (form POST keeps the key out of URLs and logs).
      if (path === "/download" && req.method === "POST") {
        const form = await req.formData();
        if (form.get("idToken")) {
          const a = await accountForDownload(req, env, String(form.get("idToken")));
          if (!a || !a.access) return new Response("This account has no beta access.", { status: 403 });
          return serveFile(env, String(form.get("os") || ""), null);
        }
        const rec = await getLicense(env, normKey(form.get("key")));
        if (!rec || rec.revoked) return new Response("This beta license is not valid.", { status: 403 });
        return serveFile(env, String(form.get("os") || ""), rec);
      }

      // In-app update download.
      const f = path.match(/^\/api\/file\/(mac|win)$/);
      if (f && req.method === "GET") {
        if ((req.headers.get("authorization") || "").startsWith("Bearer ")) {
          const a = await accountForDownload(req, env, null);
          if (!a) return json({ ok: false, error: "signed_out" }, 403);
          return serveFile(env, f[1], null);
        }
        const r = await check(env, { key: req.headers.get("x-kero-key"), deviceId: req.headers.get("x-kero-device") }, false);
        if (!r.ok) return json(r, 403);
        return serveFile(env, f[1], null);
      }

      if (path === "/latest.json" && req.method === "GET") {
        const rel = await env.DB.get("meta:release", "json");
        if (!rel) return json({ version: "" });
        return json({
          version: rel.version,
          date: rel.date,
          notes: rel.notes || "",
          mac: rel.mac ? { url: "api/file/mac", sha256: rel.mac.sha256, size: rel.mac.size } : { url: "" },
          windows: rel.win ? { url: "api/file/win", sha256: rel.win.sha256, size: rel.win.size } : { url: "" },
        });
      }

      if (path.startsWith("/api/admin/")) return admin(req, env, path);
      return new Response("Not found", { status: 404 });
    } catch (e) {
      return json({ error: "server", message: String(e && e.message ? e.message : e) }, 500);
    }
  },
};

// ------------------------------------------------------------------ pages

const STYLE = `
:root{--bg:#f4f6f3;--card:#fff;--ink:#111614;--muted:#5d6a62;--line:#e1e6e0;--green:#1f9a62;--green-ink:#127047;--soft:#e2f3ea;--red:#c2413b;--red-soft:#fbe9e7}
@media (prefers-color-scheme:dark){:root{--bg:#0d110f;--card:#151b18;--ink:#e8eee9;--muted:#9aa8a0;--line:#26302b;--green:#36c47e;--green-ink:#6fdca5;--soft:#163024;--red:#ef7a73;--red-soft:#3a1c1a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 -apple-system,"Segoe UI","PingFang SC","Hiragino Sans","Microsoft YaHei",system-ui,sans-serif}
.wrap{max-width:var(--max,560px);margin:0 auto;padding:40px 16px}
.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:20px;margin-bottom:24px}
.brand svg{width:34px;height:34px}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:24px}
h1{font-size:24px;margin:0 0 6px}p{margin:6px 0}.muted{color:var(--muted)}.small{font-size:13px}
input,textarea{font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px 12px;width:100%}
input:focus,textarea:focus{outline:2px solid var(--green);outline-offset:1px}
button{font:inherit;font-weight:700;border:0;border-radius:999px;padding:10px 18px;cursor:pointer;background:var(--green);color:#fff}
button.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
button.danger{background:var(--red-soft);color:var(--red)}
button:disabled{opacity:.5;cursor:default}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.err{background:var(--red-soft);color:var(--red);border-radius:10px;padding:10px 12px;margin-top:12px}
.ok{background:var(--soft);color:var(--green-ink);border-radius:10px;padding:10px 12px;margin-top:12px}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.langs{margin-left:auto;display:flex;gap:4px}.langs button{background:none;color:var(--muted);padding:4px 8px;font-weight:600}.langs button[aria-pressed=true]{color:var(--ink);background:var(--line)}
`;

const MARK = `<svg viewBox="100 100 824 824" aria-hidden="true"><rect x="100" y="100" width="824" height="824" rx="186" fill="#111614"/><g stroke-linecap="round" stroke-width="96" fill="none"><line x1="380" y1="330" x2="380" y2="694" stroke="#fff"/><polyline points="660,330 500,512 660,694" stroke="#36c47e" stroke-linejoin="round"/></g></svg>`;

const DOWNLOAD_PAGE = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Kero Beta</title><style>${STYLE}</style></head><body><div class="wrap">
<div class="brand">${MARK}<span>Kero Beta</span><div class="langs"><button data-l="zh">中文</button><button data-l="en">EN</button><button data-l="ja">日本語</button></div></div>
<div class="card">
<h1 data-t="title"></h1><p class="muted" data-t="lede"></p>
<form id="f" style="margin-top:16px"><input id="key" class="mono" autocomplete="off" spellcheck="false" placeholder="KERO-XXXX-XXXX-XXXX-XXXX" required>
<div class="row" style="margin-top:12px"><button id="go" data-t="check"></button></div></form>
<div id="msg"></div>
<div id="dl" hidden style="margin-top:18px">
<p id="hello"></p><p class="muted small" id="ver"></p>
<div class="row" style="margin-top:10px">
<form method="post" action="/download"><input type="hidden" name="key"><input type="hidden" name="os" value="mac"><button data-t="mac"></button></form>
<form method="post" action="/download"><input type="hidden" name="key"><input type="hidden" name="os" value="win"><button class="ghost" data-t="win"></button></form>
</div>
<p class="muted small" style="margin-top:14px" data-t="after"></p>
<p class="muted small mono" style="margin-top:6px">xattr -cr /Applications/Kero.app</p>
</div></div>
<p class="muted small" style="margin-top:16px" data-t="foot"></p>
</div><script>
var T={zh:{title:"下载 Kero 内测版",lede:"请输入你收到的内测许可证。每个许可证只能在一台电脑上使用。",check:"验证许可证",mac:"下载 macOS 版",win:"下载 Windows 版",hello:"你好，{n}！许可证有效。",ver:"当前内测版本：{v}",nover:"内测安装包还没有上传。",after:"安装后打开 Kero，输入同一个许可证即可激活。macOS 首次打开前请在「终端」执行：",foot:"内测版本仅供受邀用户使用，请不要转发许可证。",invalid:"许可证无效，请检查是否完整。",revoked:"这个许可证已被收回。",net:"网络错误，请稍后再试。"},
en:{title:"Download the Kero beta",lede:"Enter the beta license you received. Each license works on one computer.",check:"Check license",mac:"Download for macOS",win:"Download for Windows",hello:"Hi {n}, your license is valid.",ver:"Current beta: {v}",nover:"No beta build has been uploaded yet.",after:"Open Kero after installing and enter the same license to activate it. On macOS, run this in Terminal before the first launch:",foot:"The beta is for invited testers only — please don't share your license.",invalid:"This license isn't valid. Check that it's complete.",revoked:"This license has been revoked.",net:"Network error, please try again."},
ja:{title:"Kero ベータ版のダウンロード",lede:"受け取ったベータライセンスを入力してください。1 つのライセンスは 1 台のコンピューターで使えます。",check:"ライセンスを確認",mac:"macOS 版をダウンロード",win:"Windows 版をダウンロード",hello:"{n} さん、ライセンスは有効です。",ver:"現在のベータ版：{v}",nover:"ベータ版はまだアップロードされていません。",after:"インストール後に Kero を開き、同じライセンスを入力して有効化してください。macOS では初回起動前にターミナルで次を実行してください：",foot:"ベータ版は招待されたテスターのみが利用できます。ライセンスを共有しないでください。",invalid:"ライセンスが無効です。全体が入力されているか確認してください。",revoked:"このライセンスは取り消されています。",net:"ネットワークエラーです。しばらくしてからお試しください。"}};
var lang="zh";try{lang=localStorage.getItem("kero-lang")||(navigator.language||"").slice(0,2)}catch(e){}if(!T[lang])lang="zh";
var last=null;
function t(k,v){var s=T[lang][k]||"";for(var x in v||{})s=s.replace("{"+x+"}",v[x]);return s}
function apply(l){lang=l;try{localStorage.setItem("kero-lang",l)}catch(e){}document.documentElement.lang=l==="zh"?"zh-CN":l;
document.querySelectorAll("[data-t]").forEach(function(e){e.textContent=t(e.getAttribute("data-t"))});
document.querySelectorAll(".langs button").forEach(function(b){b.setAttribute("aria-pressed",String(b.getAttribute("data-l")===l))});if(last)show(last)}
function show(r){var m=document.getElementById("msg");m.innerHTML="";var dl=document.getElementById("dl");
if(!r.ok){dl.hidden=true;var d=document.createElement("div");d.className="err";d.textContent=t(r.error==="revoked"?"revoked":r.error==="net"?"net":"invalid");m.appendChild(d);return}
document.getElementById("hello").textContent=t("hello",{n:r.name||"👋"});
document.getElementById("ver").textContent=r.release&&r.release.version?t("ver",{v:r.release.version}):t("nover");
dl.hidden=false}
document.querySelectorAll(".langs button").forEach(function(b){b.onclick=function(){apply(b.getAttribute("data-l"))}});
document.getElementById("f").onsubmit=function(e){e.preventDefault();var k=document.getElementById("key").value.trim();var btn=document.getElementById("go");btn.disabled=true;
fetch("/api/check",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({key:k})}).then(function(r){return r.json()}).then(function(r){last=r;
document.querySelectorAll('#dl input[name=key]').forEach(function(i){i.value=k});show(r)}).catch(function(){last={ok:false,error:"net"};show(last)}).finally(function(){btn.disabled=false})};
apply(lang);
</script></body></html>`;

const ADMIN_PAGE = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Kero Beta · 许可证</title><style>${STYLE}
:root{--max:1080px}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.04em}
.pill{display:inline-block;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:700}
.p-ok{background:var(--soft);color:var(--green-ink)}.p-new{background:var(--line);color:var(--muted)}.p-rev{background:var(--red-soft);color:var(--red)}
.acts button{padding:5px 11px;font-size:12px;margin:0 4px 4px 0}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.grid .full{grid-column:1/-1}
.stats{display:flex;gap:18px;flex-wrap:wrap;margin:0 0 16px}.stats b{font-size:22px;display:block}
.tablewrap{overflow-x:auto}
.pill,.mono{white-space:nowrap}.copy{padding:3px 10px;font-size:12px;margin-top:4px}
#logout{padding:6px 14px;font-size:13px}
@media (max-width:700px){.grid{grid-template-columns:1fr}thead{display:none}table,tbody,tr,td{display:block}
tr{border-bottom:1px solid var(--line);padding:12px 0}td{border:0;padding:3px 0}td:first-child{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.copy{margin-top:0}}
</style></head><body><div class="wrap">
<div class="brand">${MARK}<span>Kero Beta · 许可证管理</span><span style="margin-left:auto"><button class="ghost" id="logout" hidden>退出</button></span></div>

<div class="card" id="login"><h1>登录</h1><p class="muted">输入部署时设置的管理密码（KERO_BETA_ADMIN_TOKEN）。只保存在这个浏览器里。</p>
<form id="lf" class="row" style="margin-top:12px"><input id="tok" type="password" autocomplete="current-password" style="flex:1;min-width:200px"><button>登录</button></form><div id="lmsg"></div></div>

<div id="app" hidden>
<div class="stats" id="stats"></div>
<div class="card" style="margin-bottom:16px"><h1 style="font-size:18px">新建许可证</h1>
<form id="cf" class="grid" style="margin-top:12px">
<input name="name" placeholder="名字（例：张三）"><input name="email" type="email" placeholder="邮箱（可选）">
<input name="note" class="full" placeholder="备注（可选，例：实验室同学）">
<div class="row full"><label class="muted small">数量 <input name="count" type="number" min="1" max="50" value="1" style="width:80px"></label><button>生成</button></div>
</form><div id="cmsg"></div></div>

<div class="card"><div class="row" style="margin-bottom:10px"><h1 style="font-size:18px;margin:0">许可证列表</h1><span style="flex:1"></span>
<input id="q" placeholder="搜索名字 / 邮箱 / 许可证" style="max-width:260px"><button class="ghost" id="reload">刷新</button></div>
<div class="tablewrap"><table><thead><tr><th>许可证</th><th>用户</th><th>状态</th><th>绑定电脑</th><th>最近使用</th><th>操作</th></tr></thead><tbody id="rows"></tbody></table></div>
<p class="muted small" id="rel" style="margin-top:12px"></p></div>

<div class="card" style="margin-top:16px"><div class="row" style="margin-bottom:6px"><h1 style="font-size:18px;margin:0">账号（Google 登录）</h1><span style="flex:1"></span><button class="ghost" id="reloadA">刷新</button></div>
<p class="muted small" id="aconf"></p>
<form id="inv" class="grid" style="margin-top:10px">
<textarea name="emails" class="full" rows="2" placeholder="邀请的 Google 邮箱，可以一次填多个（逗号或换行分隔）"></textarea>
<input name="note" class="full" placeholder="备注（可选）">
<div class="row full"><button>邀请</button><span class="muted small">被邀请的人用这个邮箱的 Google 账号登录 Kero 或网站即可使用和下载，不需要许可证码。</span></div>
</form><div id="imsg"></div>
<div id="invites" style="margin-top:10px"></div>
<div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>账号</th><th>状态</th><th>设备</th><th>最近使用</th><th>操作</th></tr></thead><tbody id="arows"></tbody></table></div>
</div>
</div></div>
<script>
var TOKEN="";try{TOKEN=localStorage.getItem("kero-admin")||""}catch(e){}
var DATA=[];
function el(t,a,c){var e=document.createElement(t);for(var k in a||{}){if(k==="class")e.className=a[k];else if(k==="text")e.textContent=a[k];else e.setAttribute(k,a[k])}(c||[]).forEach(function(x){e.appendChild(typeof x==="string"?document.createTextNode(x):x)});return e}
function api(p,o){o=o||{};o.headers=Object.assign({"authorization":"Bearer "+TOKEN,"content-type":"application/json"},o.headers||{});return fetch(p,o).then(function(r){if(r.status===401){logout();throw new Error("密码错误")}return r.json()})}
function when(s){if(!s)return"—";var d=new Date(s);var m=Math.round((Date.now()-d)/60000);if(m<1)return"刚刚";if(m<60)return m+" 分钟前";if(m<1440)return Math.round(m/60)+" 小时前";return d.toLocaleDateString()}
function logout(){TOKEN="";try{localStorage.removeItem("kero-admin")}catch(e){}document.getElementById("app").hidden=true;document.getElementById("login").hidden=false;document.getElementById("logout").hidden=true}
function load(){return api("/api/admin/licenses").then(function(r){DATA=r.licenses||[];document.getElementById("login").hidden=true;document.getElementById("app").hidden=false;document.getElementById("logout").hidden=false;
var rel=r.release;document.getElementById("rel").textContent=rel&&rel.version?("已上传的内测版本："+rel.version+"（"+(rel.date||"")+"）· 下载页："+location.origin+"/"):"还没有上传内测安装包。· 下载页："+location.origin+"/";render()})}
function copy(text,btn){var done=function(){var o=btn.textContent;btn.textContent="已复制";setTimeout(function(){btn.textContent=o},1200)};try{navigator.clipboard.writeText(text).then(done)}catch(e){}}
function act(key,a,confirmText){if(confirmText&&!confirm(confirmText))return;var o={method:a==="delete"?"DELETE":"POST"};api("/api/admin/licenses/"+key+(a==="delete"?"":"/"+a),o).then(load)}
function render(){var q=document.getElementById("q").value.trim().toLowerCase();var rows=document.getElementById("rows");rows.innerHTML="";
var n=DATA.length,bound=DATA.filter(function(l){return l.device&&!l.revoked}).length,rev=DATA.filter(function(l){return l.revoked}).length;
var st=document.getElementById("stats");st.innerHTML="";[["全部",n],["使用中",bound],["未激活",n-bound-rev],["已收回",rev]].forEach(function(x){st.appendChild(el("div",{},[el("b",{text:String(x[1])}),el("span",{class:"muted small",text:x[0]})]))});
DATA.filter(function(l){return !q||[l.key,l.name,l.email,l.note].join(" ").toLowerCase().indexOf(q)>=0}).forEach(function(l){
var pill=l.revoked?el("span",{class:"pill p-rev",text:"已收回"}):l.device?el("span",{class:"pill p-ok",text:"使用中"}):el("span",{class:"pill p-new",text:"未激活"});
var cb=el("button",{class:"ghost copy",text:"复制"});cb.onclick=function(){copy(l.key,cb)};
var acts=el("div",{class:"acts"});
if(l.revoked){var b=el("button",{class:"ghost",text:"恢复"});b.onclick=function(){act(l.key,"restore")};acts.appendChild(b)}
else{var b2=el("button",{class:"danger",text:"收回"});b2.onclick=function(){act(l.key,"revoke","收回后，这个许可证在下次联网检查时（最多约 6 小时）停止使用。确定？")};acts.appendChild(b2)}
if(l.device){var b3=el("button",{class:"ghost",text:"解绑电脑"});b3.onclick=function(){act(l.key,"reset","解绑后，这个许可证可以在另一台电脑上重新激活。确定？")};acts.appendChild(b3)}
var b4=el("button",{class:"ghost",text:"删除"});b4.onclick=function(){act(l.key,"delete","删除后无法恢复，已激活的电脑也会停止使用。确定？")};acts.appendChild(b4);
rows.appendChild(el("tr",{},[
el("td",{},[el("div",{class:"mono small",text:l.key}),cb]),
el("td",{},[el("div",{text:l.name||"—"}),el("div",{class:"muted small",text:l.email||""}),el("div",{class:"muted small",text:l.note||""})]),
el("td",{},[pill]),
el("td",{},l.device?[el("div",{text:l.device.name||"—"}),el("div",{class:"muted small",text:(l.device.os||"")+" · "+when(l.device.boundAt)})]:[el("span",{class:"muted",text:"—"})]),
el("td",{},[el("div",{text:when(l.lastSeen)}),el("div",{class:"muted small",text:(l.lastVersion?"v"+l.lastVersion:"")+(l.downloads?" · 下载 "+l.downloads+" 次":"")})]),
el("td",{},[acts])]))})
if(!rows.children.length)rows.appendChild(el("tr",{},[el("td",{colspan:"6",class:"muted",text:"还没有许可证。"})]))}
document.getElementById("lf").onsubmit=function(e){e.preventDefault();TOKEN=document.getElementById("tok").value.trim();load().then(function(){try{localStorage.setItem("kero-admin",TOKEN)}catch(e){}}).catch(function(err){var m=document.getElementById("lmsg");m.innerHTML="";m.appendChild(el("div",{class:"err",text:err.message||"登录失败"}))})};
document.getElementById("cf").onsubmit=function(e){e.preventDefault();var f=new FormData(e.target);var b={};f.forEach(function(v,k){b[k]=v});
api("/api/admin/licenses",{method:"POST",body:JSON.stringify(b)}).then(function(r){var m=document.getElementById("cmsg");m.innerHTML="";var keys=(r.created||[]).map(function(x){return x.key}).join("\\n");
var box=el("div",{class:"ok"},[el("div",{text:"已生成 "+(r.created||[]).length+" 个许可证："}),el("pre",{class:"mono small",style:"white-space:pre-wrap;margin:6px 0",text:keys})]);var c=el("button",{class:"ghost",text:"复制"});c.onclick=function(){copy(keys,c)};box.appendChild(c);m.appendChild(box);e.target.reset();load()})};
var ACC=[],INV=[];
function loadA(){return api("/api/admin/accounts").then(function(r){ACC=r.accounts||[];INV=r.invites||[];
document.getElementById("aconf").textContent=r.configured?"已启用 Google 登录。":"还没有启用 Google 登录：在 GitHub 仓库变量里设置 KERO_SIGNIN_CLIENT_IDS 后重新部署（见 docs/ACCOUNTS.md）。邀请仍然可以先添加。";renderA()})}
function actA(email,a,confirmText,b){if(confirmText&&!confirm(confirmText))return;var o={method:a==="delete"?"DELETE":"POST",body:JSON.stringify(b||{})};api("/api/admin/accounts/"+encodeURIComponent(email)+(a==="delete"?"":"/"+a),o).then(loadA)}
function renderA(){var box=document.getElementById("invites");box.innerHTML="";
if(INV.length){box.appendChild(el("div",{class:"muted small",text:"已邀请、还没登录过："}));INV.forEach(function(i){var x=el("button",{class:"ghost copy",text:"取消"});x.onclick=function(){api("/api/admin/invites/"+encodeURIComponent(i.email),{method:"DELETE"}).then(loadA)};box.appendChild(el("div",{class:"row small"},[el("span",{class:"mono",text:i.email}),el("span",{class:"muted",text:i.note||""}),x]))})}
var rows=document.getElementById("arows");rows.innerHTML="";
ACC.forEach(function(a){var pill=a.revoked?el("span",{class:"pill p-rev",text:"已收回"}):a.access?el("span",{class:"pill p-ok",text:a.accessVia==="license"?"可用 · 许可证":"可用"}):el("span",{class:"pill p-new",text:"未获邀请"});
var acts=el("div",{class:"acts"});
if(a.revoked){var b0=el("button",{class:"ghost",text:"恢复"});b0.onclick=function(){actA(a.email,"restore")};acts.appendChild(b0)}
else if(!a.access){var b1=el("button",{text:"允许使用"});b1.onclick=function(){actA(a.email,"allow")};acts.appendChild(b1)}
else{var b2=el("button",{class:"danger",text:"收回"});b2.onclick=function(){actA(a.email,"revoke","收回后，这个账号的所有设备在下次检查时（最多约 6 小时）停止使用。确定？")};acts.appendChild(b2)}
var b3=el("button",{class:"ghost",text:"设备"});b3.onclick=function(){api("/api/admin/accounts/"+encodeURIComponent(a.email),{method:"GET"}).then(function(r){var d=(r.account&&r.account.devices)||[];
var cell=b3.parentNode;var list=el("div",{class:"small",style:"margin-top:6px"});d.forEach(function(dv){var rm=el("button",{class:"ghost copy",text:"移除"});rm.onclick=function(){actA(a.email,"remove-device",null,{deviceId:dv.id})};
list.appendChild(el("div",{class:"row"},[el("span",{text:(dv.kind==="mobile"?"📱 ":"💻 ")+(dv.name||dv.id)+" · "+(dv.os||"")+" · "+when(dv.lastSeen)}),rm]))});if(!d.length)list.appendChild(el("span",{class:"muted",text:"没有设备"}));cell.appendChild(list)})};acts.appendChild(b3);
var b4=el("button",{class:"ghost",text:"删除"});b4.onclick=function(){actA(a.email,"delete","删除这个账号？用户下次登录会重新创建（没有邀请就不能使用）。")};acts.appendChild(b4);
rows.appendChild(el("tr",{},[el("td",{},[el("div",{text:a.name||"—"}),el("div",{class:"muted small mono",text:a.email}),el("div",{class:"muted small",text:a.note||""})]),el("td",{},[pill]),el("td",{text:String(a.devices||0)}),el("td",{text:when(a.lastSeen||a.created)}),el("td",{},[acts])]))});
if(!rows.children.length)rows.appendChild(el("tr",{},[el("td",{colspan:"5",class:"muted",text:"还没有人用 Google 登录。"})]))}
document.getElementById("inv").onsubmit=function(e){e.preventDefault();var f=new FormData(e.target);api("/api/admin/invites",{method:"POST",body:JSON.stringify({emails:f.get("emails"),note:f.get("note")})}).then(function(r){var m=document.getElementById("imsg");m.innerHTML="";m.appendChild(el("div",{class:"ok",text:"已邀请："+((r.added||[]).join("、")||"（没有有效邮箱）")}));e.target.reset();loadA()})};
document.getElementById("reloadA").onclick=loadA;
var load0=load;load=function(){return load0().then(loadA)};
document.getElementById("q").oninput=render;document.getElementById("reload").onclick=load;document.getElementById("logout").onclick=logout;
if(TOKEN)load().catch(function(){});
</script></body></html>`;
