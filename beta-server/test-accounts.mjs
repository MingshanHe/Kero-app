// Local test of the account flows: node beta-server/test-accounts.mjs
// Uses an in-memory KV and a throwaway RSA key standing in for Google's.
import worker from "./worker.js";

const assert = (c, msg) => {
  if (!c) throw new Error(`FAIL: ${msg}`);
  console.log(`ok - ${msg}`);
};

class KV {
  constructor() {
    this.m = new Map();
  }
  async get(k, type) {
    const v = this.m.get(k);
    if (!v) return null;
    return type === "json" ? JSON.parse(v.value) : v.value;
  }
  async getWithMetadata(k) {
    const v = this.m.get(k);
    return v ? { value: v.value, metadata: v.metadata } : { value: null, metadata: null };
  }
  async put(k, value, opts = {}) {
    this.m.set(k, { value, metadata: opts.metadata ?? null });
  }
  async delete(k) {
    this.m.delete(k);
  }
  async list({ prefix }) {
    return { keys: [...this.m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name, metadata: this.m.get(name).metadata })), list_complete: true };
  }
}

const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const { privateKey, publicKey } = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1", use: "sig", alg: "RS256" };
async function idToken(claims, kid = "k1") {
  const head = enc({ alg: "RS256", kid, typ: "JWT" });
  const body = enc({ iss: "https://accounts.google.com", aud: "desktop-client", exp: Math.floor(Date.now() / 1000) + 3600, email_verified: true, sub: "1", ...claims });
  const sig = Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(`${head}.${body}`))).toString("base64url");
  return `${head}.${body}.${sig}`;
}

const env = { DB: new KV(), ADMIN_TOKEN: "admin-secret", GOOGLE_CLIENT_IDS: "desktop-client, web-client", __JWKS: [jwk] };
const call = async (path, { method = "POST", body, token, admin } = {}) => {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (admin) headers.authorization = `Bearer ${env.ADMIN_TOKEN}`;
  const r = await worker.fetch(new Request(`https://x.test${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), env);
  return r.json();
};
const dev = (id, kind = "desktop") => ({ deviceId: id, deviceName: `Dev ${id}`, os: "macos", kind, version: "0.9.0" });

// Not invited: signs in, but no access.
let r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "Friend@Example.com", name: "Friend" }), ...dev("d1") } });
assert(r.ok && r.token && r.account.email === "friend@example.com", "sign-in creates an account (email lower-cased)");
assert(r.account.access === false && r.account.deviceOk === true, "no access before an invite; device registered");
const t1 = r.token;

// Bad tokens.
r = await call("/api/auth/google", { body: { idToken: (await idToken({ email: "x@y.z" })).slice(0, -4) + "AAAA", ...dev("d9") } });
assert(!r.ok && r.error === "bad_token", "tampered token rejected");
r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "x@y.z", aud: "someone-else" }), ...dev("d9") } });
assert(!r.ok && r.error === "bad_audience", "wrong audience rejected");
r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "x@y.z", exp: 1000 }), ...dev("d9") } });
assert(!r.ok && r.error === "expired", "expired token rejected");

// Admin invites the friend → access on next status check.
r = await call("/api/admin/invites", { body: { emails: "friend@example.com, new@lab.org", note: "lab" }, admin: true });
assert(r.added.length === 2, "admin invites two emails");
r = await call("/api/auth/session", { body: dev("d1"), token: t1 });
assert(r.ok && r.account.access === true, "existing account gets access after the invite");

// Invited before first sign-in.
r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "new@lab.org", aud: "web-client" }), ...dev("n1") } });
assert(r.ok && r.account.access === true, "invite applied at first sign-in (web client id)");
r = await call("/api/admin/accounts", { method: "GET", admin: true });
assert(r.accounts.length === 2 && r.invites.length === 0, "admin lists accounts; invites consumed");

// Device limit: 2 desktops + 1 mobile.
r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "friend@example.com" }), ...dev("d2") } });
assert(r.ok && r.account.deviceOk, "second desktop fits");
r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "friend@example.com" }), ...dev("d3") } });
assert(r.ok && !r.account.deviceOk && r.account.devices.length === 2, "third desktop is over the limit");
const t3 = r.token;
r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "friend@example.com" }), ...dev("p1", "mobile") } });
assert(r.ok && r.account.deviceOk, "a phone has its own slot");
r = await call("/api/account/devices/remove", { body: { deviceId: "d2" }, token: t3 });
assert(r.ok && !r.account.devices.some((d) => d.id === "d2"), "user removes an old computer");
r = await call("/api/auth/session", { body: dev("d3"), token: t3 });
assert(r.ok && r.account.deviceOk, "the waiting computer takes the free slot");

// Download with a session.
await env.DB.put("file:mac", "BINARY", { metadata: { name: "Kero.dmg", size: 6 } });
let resp = await worker.fetch(new Request("https://x.test/api/file/mac", { headers: { authorization: `Bearer ${t3}` } }), env);
assert(resp.status === 200 && (await resp.text()) === "BINARY", "app downloads an update with its session");

// License redeem.
r = await call("/api/admin/licenses", { body: { name: "K" }, admin: true });
const key = r.created[0].key;
r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "solo@x.org" }), ...dev("s1") } });
const ts = r.token;
assert(r.account.access === false, "uninvited user has no access");
r = await call("/api/account/redeem", { body: { key }, token: ts });
assert(r.ok && r.account.access && r.account.accessVia === "license", "redeeming a license key gives access");
r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "other@x.org" }), ...dev("o1") } });
r = await call("/api/account/redeem", { body: { key }, token: r.token });
assert(!r.ok && r.error === "redeemed", "a key can't be redeemed by a second account");
await call(`/api/admin/licenses/${key}/revoke`, { body: {}, admin: true });
r = await call("/api/auth/session", { body: dev("s1"), token: ts });
assert(r.ok && r.account.access === false, "revoking the key removes the account's access");

// Admin revokes an account.
await call("/api/admin/accounts/friend%40example.com/revoke", { body: {}, admin: true });
r = await call("/api/auth/session", { body: dev("d1"), token: t1 });
assert(!r.ok && r.error === "revoked", "revoked account is locked");
resp = await worker.fetch(new Request("https://x.test/api/file/mac", { headers: { authorization: `Bearer ${t3}` } }), env);
assert(resp.status === 403, "revoked account can't download");

// Website check with an ID token.
r = await call("/api/check", { body: { idToken: await idToken({ email: "new@lab.org", aud: "web-client" }) } });
assert(r.ok, "website check by Google sign-in");
r = await call("/api/check", { body: { idToken: await idToken({ email: "nobody@x.org", aud: "web-client" }) } });
assert(!r.ok && r.error === "not_invited", "website tells uninvited users");

// Logout and delete.
r = await call("/api/auth/logout", { body: {}, token: ts });
r = await call("/api/auth/session", { body: dev("s1"), token: ts });
assert(!r.ok && r.error === "signed_out", "logout ends the session");
r = await call("/api/auth/google", { body: { idToken: await idToken({ email: "solo@x.org" }), ...dev("s1") } });
r = await call("/api/account/delete", { body: {}, token: r.token });
assert(r.ok && !(await env.DB.get("acct:solo@x.org")), "account deletion");

// Old license flow still works.
r = await call("/api/admin/licenses", { body: { name: "Old" }, admin: true });
r = await call("/api/activate", { body: { key: r.created[0].key, deviceId: "old1", deviceName: "Old", version: "0.8" } });
assert(r.ok, "license keys still activate");
console.log("all account tests passed");
