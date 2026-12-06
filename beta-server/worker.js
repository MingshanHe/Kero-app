// Kero beta license server (Cloudflare Worker + one KV namespace).
//
//   /                 download page: enter a beta key, download the installer
//   /admin            license list for the developer (ADMIN_TOKEN)
//   /latest.json      update feed for beta builds
//   POST /api/activate   {key, deviceId, deviceName, version, os}
//   POST /api/validate   same body
//   POST /api/activate-google   {idToken, deviceId, deviceName, version, os}: the license issued
//                               to the Google account the ID token is for (GOOGLE_CLIENT_ID)
//   POST /download       form {key, os}            → installer
//   GET  /api/file/:os   headers X-Kero-Key/Device → installer (in-app update)
//   GET  /altstore/:token.json   AltStore / SideStore source for one license
//   GET  /ipa/:token/Kero.ipa    the iPhone app (unsigned; AltStore / SideStore sign it)
//   GET  /install/:token/manifest.plist   install manifest for Safari on a registered iPhone
//   GET  /install/:token/Kero.ipa         the iPhone app signed ad hoc for registered iPhones
//   /api/admin/...       license management (Authorization: Bearer ADMIN_TOKEN)
//
// KV layout (binding DB):
//   lic:<KEY>   license record (JSON value, same JSON as metadata for listing)
//   file:mac / file:win   installers (binary), metadata {name, size, sha256}
//   file:ios              iPhone app (.ipa), metadata {name, size, sha256}
//   meta:release          {version, date, notes, mac, win}
//   meta:ios              {version, date, notes, size, sha256}
//   file:ios-adhoc        iPhone app signed for the iPhones registered in the developer account
//   meta:ios-adhoc        {version, build, date, size, sha256, bundleId}
//   src:<token>           license key behind an AltStore source token

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
const FILES = { mac: "file:mac", win: "file:win", ios: "file:ios", "ios-adhoc": "file:ios-adhoc" };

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
    phone: rec.phone ? { name: (rec.phone.name || "").slice(0, 40), os: rec.phone.os || "", boundAt: rec.phone.boundAt } : null,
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

// ------------------------------------------------------------------ app API

/** One computer plus one phone (the iPhone app) per key. */
const slotOf = (os) => (os === "ios" || os === "android" ? "phone" : "device");

/** Shared check for activate / validate. */
async function check(env, b, bind) {
  const key = normKey(b.key);
  const deviceId = String(b.deviceId || "").slice(0, 64);
  const rec = await getLicense(env, key);
  if (!rec || !deviceId) return { ok: false, error: "invalid" };
  if (rec.revoked) return { ok: false, error: "revoked" };
  let changed = false;
  const os = String(b.os || "").slice(0, 16);
  const slot = slotOf(os);
  if (!rec[slot]) {
    if (!bind) return { ok: false, error: "invalid" };
    rec[slot] = {
      id: deviceId,
      name: String(b.deviceName || "").slice(0, 60),
      os,
      boundAt: nowIso(),
    };
    changed = true;
  } else if (rec[slot].id !== deviceId) {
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

// ------------------------------------------------------------------ activation with a Google account

let GOOGLE_KEYS = { at: 0, keys: [] };

/** Google's public signing keys, kept for an hour (they rotate every few days). */
async function googleKeys(force) {
  if (!force && GOOGLE_KEYS.keys.length && Date.now() - GOOGLE_KEYS.at < 3600_000) return GOOGLE_KEYS.keys;
  const res = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  const data = await res.json();
  GOOGLE_KEYS = { at: Date.now(), keys: Array.isArray(data.keys) ? data.keys : [] };
  return GOOGLE_KEYS.keys;
}

function b64url(s) {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(t + "=".repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

/**
 * The address a Google ID token is for, or null: signed by Google, issued to Kero's own OAuth
 * client (env.GOOGLE_CLIENT_ID), not expired, and the address verified by Google.
 */
export async function googleEmail(env, idToken) {
  const aud = String(env.GOOGLE_CLIENT_ID || "").trim();
  const parts = String(idToken || "").split(".");
  if (!aud || parts.length !== 3) return null;
  let head, claims;
  try {
    head = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  } catch {
    return null;
  }
  if (head.alg !== "RS256" || !head.kid) return null;
  let jwk = (await googleKeys(false)).find((k) => k.kid === head.kid);
  if (!jwk && Date.now() - GOOGLE_KEYS.at > 60_000) jwk = (await googleKeys(true)).find((k) => k.kid === head.kid);
  if (!jwk) return null;
  let ok = false;
  try {
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  } catch {
    return null;
  }
  if (!ok) return null;
  if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") return null;
  if (claims.aud !== aud || !(Number(claims.exp) * 1000 > Date.now())) return null;
  if (claims.email_verified !== true && claims.email_verified !== "true") return null;
  return String(claims.email || "").trim().toLowerCase() || null;
}

/**
 * Activate without typing the key: the app proves a Google account, and the license issued to
 * that address (its "email" in /admin) is bound to the device as /api/activate would. The answer
 * carries the key, which the app keeps as if it had been typed.
 */
async function activateGoogle(env, b) {
  if (!String(env.GOOGLE_CLIENT_ID || "").trim()) return { ok: false, error: "unavailable" };
  const email = await googleEmail(env, b.idToken);
  if (!email) return { ok: false, error: "google" };
  const deviceId = String(b.deviceId || "").slice(0, 64);
  if (!deviceId) return { ok: false, error: "invalid" };
  const slot = slotOf(String(b.os || "").slice(0, 16));
  const mine = (await listLicenses(env)).filter((m) => String(m.email || "").trim().toLowerCase() === email);
  if (!mine.length) return { ok: false, error: "no_license" };
  // This device's own license first, then one whose place for this kind of device is free.
  let free = null;
  let live = 0;
  for (const m of mine) {
    const rec = await getLicense(env, m.key);
    if (!rec || rec.revoked) continue;
    live++;
    if (rec[slot] && rec[slot].id === deviceId) return check(env, { ...b, key: rec.key }, true);
    if (!rec[slot] && !free) free = rec;
  }
  if (!live) return { ok: false, error: "revoked" };
  if (!free) return { ok: false, error: "other_device" };
  return check(env, { ...b, key: free.key }, true);
}

// ------------------------------------------------------------------ iPhone (AltStore / SideStore)

/** A stable token that stands in for the key in AltStore URLs (keys stay out of URLs). */
async function sourceToken(env, key) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("kero-altstore:" + key));
  const token = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
  if ((await env.DB.get("src:" + token)) !== key) await env.DB.put("src:" + token, key);
  return token;
}

async function licenseForToken(env, token) {
  const key = await env.DB.get("src:" + token);
  const rec = key ? await getLicense(env, key) : null;
  return rec && !rec.revoked ? rec : null;
}

/** AltStore / SideStore source (both read the AltStore format). */
function altSource(origin, token, ios) {
  const site = "https://mingshanhe.github.io/Kero-app/";
  const url = origin + "/ipa/" + token + "/Kero.ipa";
  // Must equal the app's CFBundleVersion: Tauri builds it as "<version>.<build number>".
  const build = String(ios.build || "");
  const version = {
    version: ios.version,
    buildVersion: /^\d+$/.test(build) ? ios.version + "." + build : build || ios.version,
    date: ios.date,
    localizedDescription: ios.notes || "",
    downloadURL: url,
    size: ios.size,
    minOSVersion: "17.0",
  };
  return {
    name: "Kero Beta",
    identifier: "app.kero.beta",
    subtitle: "Kero for iPhone (beta)",
    website: site,
    iconURL: site + "kero.png",
    tintColor: "#36c47e",
    apps: [
      {
        name: "Kero",
        bundleIdentifier: "app.kero.mobile",
        developerName: "Mingshan He",
        subtitle: "Reminders, today and quick notes for research",
        localizedDescription:
          "Kero for iPhone: today's schedule, Google Calendar alerts, classes and deadlines, quick capture, and a home-screen widget. Syncs with Kero on your computer.",
        iconURL: site + "kero.png",
        tintColor: "#36c47e",
        category: "productivity",
        versions: [version],
        // Older AltStore / SideStore versions read these.
        version: version.version,
        versionDate: version.date,
        versionDescription: version.localizedDescription,
        downloadURL: url,
        size: version.size,
        appPermissions: {
          entitlements: ["com.apple.security.application-groups"],
          privacy: {
            NSUserNotificationsUsageDescription: "Reminders for events, classes and deadlines.",
          },
        },
      },
    ],
    news: [],
  };
}

/** What Safari on an iPhone needs to install the ad hoc build (itms-services://…&url=<this>). */
function installManifest(origin, token, meta) {
  const site = "https://mingshanhe.github.io/Kero-app/";
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const asset = (kind, url) => `<dict><key>kind</key><string>${kind}</string><key>url</key><string>${esc(url)}</string></dict>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
<key>items</key>
<array>
<dict>
<key>assets</key>
<array>
${asset("software-package", origin + "/install/" + token + "/Kero.ipa")}
${asset("display-image", site + "kero.png")}
${asset("full-size-image", site + "kero.png")}
</array>
<key>metadata</key>
<dict>
<key>bundle-identifier</key><string>${esc(meta.bundleId || "com.mingshanhe.kero")}</string>
<key>bundle-version</key><string>${esc(meta.version || "1.0")}</string>
<key>kind</key><string>software</string>
<key>title</key><string>Kero</string>
</dict>
</dict>
</array>
</dict>
</plist>
`;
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
  const fileName = (metadata && metadata.name) || (os === "mac" ? "Kero-beta.dmg" : os === "ios" || os === "ios-adhoc" ? "Kero.ipa" : "Kero-beta-setup.exe");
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
      rec.phone = null;
    } else if (action === "update") {
      const b = await body(req);
      for (const f of ["name", "email", "note"]) if (typeof b[f] === "string") rec[f] = b[f].slice(0, f === "note" ? 160 : 80);
    }
    await putLicense(env, rec);
    return json({ license: summary(rec) });
  }
  return json({ error: "not_found" }, 404);
}

// ------------------------------------------------------------------ router

// The website (GitHub Pages) checks a license before starting a download.
const SITE_ORIGINS = ["https://mingshanhe.github.io", "http://localhost:4180"];

function cors(req, res) {
  const origin = req.headers.get("origin") || "";
  if (!SITE_ORIGINS.includes(origin)) return res;
  const h = new Headers(res.headers);
  h.set("access-control-allow-origin", origin);
  h.set("access-control-allow-methods", "POST, OPTIONS");
  h.set("access-control-allow-headers", "content-type");
  h.set("access-control-max-age", "86400");
  h.set("vary", "origin");
  return new Response(res.body, { status: res.status, headers: h });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (req.method === "OPTIONS" && path === "/api/check") return cors(req, new Response(null, { status: 204 }));
    try {
      if (path === "/" && req.method === "GET") return html(DOWNLOAD_PAGE);
      if (path === "/admin" && req.method === "GET") return html(ADMIN_PAGE);

      if (path === "/api/activate" && req.method === "POST") return json(await check(env, await body(req), true));
      if (path === "/api/validate" && req.method === "POST") return json(await check(env, await body(req), false));
      if (path === "/api/activate-google" && req.method === "POST") return json(await activateGoogle(env, await body(req)));

      // Download page: check a key before showing the buttons.
      if (path === "/api/check" && req.method === "POST") {
        const rec = await getLicense(env, normKey((await body(req)).key));
        if (!rec) return cors(req, json({ ok: false, error: "invalid" }));
        if (rec.revoked) return cors(req, json({ ok: false, error: "revoked" }));
        const release = await env.DB.get("meta:release", "json");
        const iosMeta = await env.DB.get("meta:ios", "json");
        const adhoc = await env.DB.get("meta:ios-adhoc", "json");
        let ios = null;
        if (iosMeta || adhoc) {
          const token = await sourceToken(env, rec.key);
          ios = { version: (iosMeta || adhoc).version };
          if (iosMeta) {
            ios.source = url.origin + "/altstore/" + token + ".json";
            ios.ipa = url.origin + "/ipa/" + token + "/Kero.ipa";
          }
          if (adhoc) {
            // Opened in Safari on an iPhone registered in the developer account, this installs Kero.
            const manifest = url.origin + "/install/" + token + "/manifest.plist";
            ios.install = "itms-services://?action=download-manifest&url=" + encodeURIComponent(manifest);
            ios.installVersion = adhoc.version;
          }
        }
        return cors(req, json({ ok: true, name: rec.name || "", release, ios }));
      }

      // Browser download (form POST keeps the key out of URLs and logs).
      if (path === "/download" && req.method === "POST") {
        const form = await req.formData();
        const rec = await getLicense(env, normKey(form.get("key")));
        if (!rec || rec.revoked) return new Response("This beta license is not valid.", { status: 403 });
        return serveFile(env, String(form.get("os") || ""), rec);
      }

      // In-app update download.
      const f = path.match(/^\/api\/file\/(mac|win)$/);
      if (f && req.method === "GET") {
        const r = await check(env, { key: req.headers.get("x-kero-key"), deviceId: req.headers.get("x-kero-device") }, false);
        if (!r.ok) return json(r, 403);
        return serveFile(env, f[1], null);
      }

      const src = path.match(/^\/altstore\/([a-f0-9]{32})\.json$/);
      if (src && req.method === "GET") {
        const rec = await licenseForToken(env, src[1]);
        if (!rec) return json({ error: "invalid" }, 403);
        const ios = await env.DB.get("meta:ios", "json");
        if (!ios) return json({ error: "no_build" }, 404);
        return json(altSource(url.origin, src[1], ios));
      }
      const ipa = path.match(/^\/ipa\/([a-f0-9]{32})\/Kero\.ipa$/);
      if (ipa && req.method === "GET") {
        const rec = await licenseForToken(env, ipa[1]);
        if (!rec) return new Response("This beta license is not valid.", { status: 403 });
        return serveFile(env, "ios", rec);
      }

      const inst = path.match(/^\/install\/([a-f0-9]{32})\/(manifest\.plist|Kero\.ipa)$/);
      if (inst && req.method === "GET") {
        const rec = await licenseForToken(env, inst[1]);
        if (!rec) return new Response("This beta license is not valid.", { status: 403 });
        if (inst[2] === "Kero.ipa") return serveFile(env, "ios-adhoc", rec);
        const meta = await env.DB.get("meta:ios-adhoc", "json");
        if (!meta) return new Response("No build has been uploaded yet.", { status: 404 });
        return new Response(installManifest(url.origin, inst[1], meta), {
          headers: { "content-type": "text/xml; charset=utf-8", "cache-control": "no-store" },
        });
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
<div id="ios" hidden style="margin-top:18px;border-top:1px solid var(--line);padding-top:16px">
<p><b data-t="iosTitle"></b></p>
<div id="inst" hidden style="margin-bottom:14px"><p class="muted small" data-t="instLede"></p>
<div class="row" style="margin-top:10px"><button type="button" id="install" data-t="install"></button></div></div>
<div id="altbox"><p class="muted small" data-t="iosLede"></p>
<div class="row" style="margin-top:10px"><button type="button" id="alt" data-t="alt"></button><button type="button" class="ghost" id="side" data-t="side"></button><button type="button" class="ghost" id="ipa" data-t="ipa"></button></div></div>
<p class="muted small" style="margin-top:10px"><a href="https://github.com/MingshanHe/Kero-app/blob/main/docs/IOS.md" target="_blank" rel="noopener" data-t="iosHelp"></a></p>
</div>
</div></div>
<p class="muted small" style="margin-top:16px" data-t="foot"></p>
</div><script>
var T={zh:{title:"下载 Kero 内测版",lede:"请输入你收到的内测许可证。每个许可证可以用在一台电脑和一台手机上。",check:"验证许可证",mac:"下载 macOS 版",win:"下载 Windows 版",hello:"你好，{n}！许可证有效。",ver:"当前内测版本：{v}",nover:"内测安装包还没有上传。",after:"安装后打开 Kero，输入同一个许可证即可激活。macOS 首次打开前请在「终端」执行：",foot:"内测版本仅供受邀用户使用，请不要转发许可证。",iosTitle:"iPhone 版",install:"安装到 iPhone",instLede:"在 iPhone 的 Safari 里打开这个页面，点下面的按钮，再在弹窗里点「安装」。只有在开发者账号里登记过的 iPhone 能装。",iosLede:"先在 iPhone 上装好 AltStore Classic 或 SideStore（需要用电脑配置一次），再点下面的按钮把 Kero 加进去。安装包会用你自己的 Apple ID 签名，每 7 天要续签一次（AltStore / SideStore 会自动续签）。同一个许可证可以同时用在一台电脑和一台手机上。",alt:"添加到 AltStore",side:"添加到 SideStore",ipa:"下载 .ipa",iosHelp:"iPhone 版安装说明",invalid:"许可证无效，请检查是否完整。",revoked:"这个许可证已被收回。",net:"网络错误，请稍后再试。"},
en:{title:"Download the Kero beta",lede:"Enter the beta license you received. Each license works on one computer and one phone.",check:"Check license",mac:"Download for macOS",win:"Download for Windows",hello:"Hi {n}, your license is valid.",ver:"Current beta: {v}",nover:"No beta build has been uploaded yet.",after:"Open Kero after installing and enter the same license to activate it. On macOS, run this in Terminal before the first launch:",foot:"The beta is for invited testers only — please don't share your license.",iosTitle:"iPhone",install:"Install on iPhone",instLede:"Open this page in Safari on your iPhone, tap the button below, then tap Install. Only iPhones registered in the developer account can install it.",iosLede:"Install AltStore Classic or SideStore on your iPhone first (set up once with a computer), then tap a button below to add Kero. It's signed with your own Apple ID and needs re-signing every 7 days (AltStore / SideStore do it for you). One license works on one computer and one phone.",alt:"Add to AltStore",side:"Add to SideStore",ipa:"Download .ipa",iosHelp:"How to install on iPhone",invalid:"This license isn't valid. Check that it's complete.",revoked:"This license has been revoked.",net:"Network error, please try again."},
ja:{title:"Kero ベータ版のダウンロード",lede:"受け取ったベータライセンスを入力してください。1 つのライセンスはパソコン 1 台と iPhone 1 台で使えます。",check:"ライセンスを確認",mac:"macOS 版をダウンロード",win:"Windows 版をダウンロード",hello:"{n} さん、ライセンスは有効です。",ver:"現在のベータ版：{v}",nover:"ベータ版はまだアップロードされていません。",after:"インストール後に Kero を開き、同じライセンスを入力して有効化してください。macOS では初回起動前にターミナルで次を実行してください：",foot:"ベータ版は招待されたテスターのみが利用できます。ライセンスを共有しないでください。",iosTitle:"iPhone 版",install:"iPhone にインストール",instLede:"iPhone の Safari でこのページを開き、下のボタンを押してから「インストール」を押してください。開発者アカウントに登録された iPhone だけがインストールできます。",iosLede:"先に iPhone に AltStore Classic か SideStore を入れてください（パソコンで一度だけ設定）。そのあと下のボタンで Kero を追加します。あなた自身の Apple ID で署名され、7 日ごとに再署名が必要です（AltStore / SideStore が自動で行います）。1 つのライセンスでパソコン 1 台と iPhone 1 台に使えます。",alt:"AltStore に追加",side:"SideStore に追加",ipa:".ipa をダウンロード",iosHelp:"iPhone 版のインストール方法",invalid:"ライセンスが無効です。全体が入力されているか確認してください。",revoked:"このライセンスは取り消されています。",net:"ネットワークエラーです。しばらくしてからお試しください。"}};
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
var ios=document.getElementById("ios");ios.hidden=!r.ios;
if(r.ios){document.getElementById("inst").hidden=!r.ios.install;document.getElementById("altbox").hidden=!r.ios.source;
document.getElementById("install").onclick=function(){location.href=r.ios.install};
document.getElementById("alt").onclick=function(){location.href="altstore://source?url="+encodeURIComponent(r.ios.source)};
document.getElementById("side").onclick=function(){location.href="sidestore://source?url="+encodeURIComponent(r.ios.source)};
document.getElementById("ipa").onclick=function(){location.href=r.ios.ipa}}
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
if(l.device){var b3=el("button",{class:"ghost",text:"解绑电脑"});b3.onclick=function(){act(l.key,"reset","解绑后（电脑和手机都会解绑），这个许可证可以在另一台电脑 / 手机上重新激活。确定？")};acts.appendChild(b3)}
var b4=el("button",{class:"ghost",text:"删除"});b4.onclick=function(){act(l.key,"delete","删除后无法恢复，已激活的电脑也会停止使用。确定？")};acts.appendChild(b4);
rows.appendChild(el("tr",{},[
el("td",{},[el("div",{class:"mono small",text:l.key}),cb]),
el("td",{},[el("div",{text:l.name||"—"}),el("div",{class:"muted small",text:l.email||""}),el("div",{class:"muted small",text:l.note||""})]),
el("td",{},[pill]),
el("td",{},(l.device?[el("div",{text:l.device.name||"—"}),el("div",{class:"muted small",text:(l.device.os||"")+" · "+when(l.device.boundAt)})]:[el("span",{class:"muted",text:"—"})]).concat(l.phone?[el("div",{class:"small",text:"📱 "+(l.phone.name||"iPhone")+" · "+when(l.phone.boundAt)})]:[])),
el("td",{},[el("div",{text:when(l.lastSeen)}),el("div",{class:"muted small",text:(l.lastVersion?"v"+l.lastVersion:"")+(l.downloads?" · 下载 "+l.downloads+" 次":"")})]),
el("td",{},[acts])]))})
if(!rows.children.length)rows.appendChild(el("tr",{},[el("td",{colspan:"6",class:"muted",text:"还没有许可证。"})]))}
document.getElementById("lf").onsubmit=function(e){e.preventDefault();TOKEN=document.getElementById("tok").value.trim();load().then(function(){try{localStorage.setItem("kero-admin",TOKEN)}catch(e){}}).catch(function(err){var m=document.getElementById("lmsg");m.innerHTML="";m.appendChild(el("div",{class:"err",text:err.message||"登录失败"}))})};
document.getElementById("cf").onsubmit=function(e){e.preventDefault();var f=new FormData(e.target);var b={};f.forEach(function(v,k){b[k]=v});
api("/api/admin/licenses",{method:"POST",body:JSON.stringify(b)}).then(function(r){var m=document.getElementById("cmsg");m.innerHTML="";var keys=(r.created||[]).map(function(x){return x.key}).join("\\n");
var box=el("div",{class:"ok"},[el("div",{text:"已生成 "+(r.created||[]).length+" 个许可证："}),el("pre",{class:"mono small",style:"white-space:pre-wrap;margin:6px 0",text:keys})]);var c=el("button",{class:"ghost",text:"复制"});c.onclick=function(){copy(keys,c)};box.appendChild(c);m.appendChild(box);e.target.reset();load()})};
document.getElementById("q").oninput=render;document.getElementById("reload").onclick=load;document.getElementById("logout").onclick=logout;
if(TOKEN)load().catch(function(){});
</script></body></html>`;
