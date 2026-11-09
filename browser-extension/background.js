// Kero Connector — background worker. Talks to Kero on 127.0.0.1 and downloads the PDF with the
// browser's own session (so subscriptions and sign-ins work). The popup opens a port "save" and
// gets progress messages; the work goes on if the popup closes, and the toolbar badge shows the result.

const PORTS = [23120, 23121, 23122, 23123, 23124];
// Kero shows which version is installed and asks to update the folder when its copy is newer.
const CLIENT = `chrome/${chrome.runtime.getManifest().version}`;

async function withTimeout(promise, ms) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, rej) => (timer = setTimeout(() => rej(new Error("timeout")), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

/** The port Kero listens on (remembered between calls). */
async function findKero(force = false) {
  const { keroPort } = await chrome.storage.local.get("keroPort");
  const order = keroPort && !force ? [keroPort, ...PORTS.filter((p) => p !== keroPort)] : PORTS;
  for (const port of order) {
    try {
      const r = await withTimeout(fetch(`http://127.0.0.1:${port}/ping`, { headers: { "X-Kero-Client": CLIENT } }), 900);
      if (!r.ok && r.status !== 503) continue;
      const info = await r.json();
      if (info && info.app === "Kero") {
        await chrome.storage.local.set({ keroPort: port });
        return { port, ...info, disabled: r.status === 503 };
      }
      if (info && info.error === "disabled") return { port, disabled: true };
    } catch {
      /* not this port */
    }
  }
  return null;
}

async function kero(port, path, init = {}) {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { ...init, headers: { "X-Kero-Client": CLIENT, ...(init.headers || {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.message || data.error || `Kero HTTP ${r.status}`);
  return data;
}

/** Download the PDF; a publisher's HTML wrapper page (IEEE "stamp", viewer pages) is opened once to
 *  find the real PDF inside. Throws { code: "permission" | "notpdf" | "http" }. */
async function downloadPdf(url, depth = 0) {
  let r;
  try {
    r = await fetch(url, { credentials: "include", redirect: "follow", cache: "no-store" });
  } catch (e) {
    const err = new Error(String(e && e.message ? e.message : e));
    err.code = "permission";
    err.origin = new URL(url).origin;
    throw err;
  }
  if (!r.ok) {
    const err = new Error(`HTTP ${r.status}`);
    err.code = "http";
    throw err;
  }
  const buf = await r.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 1024));
  const text = new TextDecoder("latin1").decode(head);
  const at = text.indexOf("%PDF-");
  if (at >= 0) return { bytes: at === 0 ? buf : buf.slice(at), finalUrl: r.url };
  if (depth < 2) {
    const html = new TextDecoder().decode(new Uint8Array(buf.slice(0, 600000)));
    const m =
      html.match(/<(?:iframe|embed)[^>]+src=["']([^"']+)["']/i) ||
      html.match(/["'](https?:[^"']+?\.pdf(?:\?[^"']*)?)["']/i) ||
      html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+url=([^"'>]+)/i);
    if (m) {
      const next = new URL(m[1].replace(/&amp;/g, "&"), r.url).href;
      if (next !== url) return downloadPdf(next, depth + 1);
    }
  }
  const err = new Error("not a PDF");
  err.code = "notpdf";
  throw err;
}

function badge(tabId, ok) {
  if (tabId == null) return;
  chrome.action.setBadgeBackgroundColor({ tabId, color: ok ? "#2a9d6a" : "#d6453d" }).catch(() => {});
  chrome.action.setBadgeText({ tabId, text: ok ? "✓" : "!" }).catch(() => {});
}

async function save(msg, post) {
  const found = await findKero();
  if (!found) throw Object.assign(new Error("Kero is not running"), { code: "nokero" });
  if (found.disabled) throw Object.assign(new Error("disabled"), { code: "disabled" });
  post({ stage: "saving" });
  const meta = { ...msg.meta, tags: msg.tags || [], collections: msg.collections || [], force: !!msg.force };
  const res = await kero(found.port, "/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(meta) });
  if (res.duplicate && !msg.force && (res.hasPdf || !msg.pdfUrl)) {
    post({ stage: "duplicate", id: res.id, title: res.title, hasPdf: res.hasPdf });
    return;
  }
  let pdf = "none";
  if (msg.pdfUrl && !(res.duplicate && res.hasPdf)) {
    post({ stage: "pdf", id: res.id });
    try {
      const { bytes, finalUrl } = await downloadPdf(msg.pdfUrl);
      const name = decodeURIComponent((new URL(finalUrl).pathname.split("/").pop() || "paper.pdf").slice(0, 100));
      await kero(found.port, `/pdf?id=${encodeURIComponent(res.id)}&name=${encodeURIComponent(name)}`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: bytes });
      pdf = "ok";
    } catch (e) {
      pdf = e.code || "error";
      post({ stage: "done", id: res.id, title: res.title, duplicate: res.duplicate, pdf, pdfError: String(e.message || e), origin: e.origin });
      badge(msg.tabId, false);
      return;
    }
  }
  post({ stage: "done", id: res.id, title: res.title, duplicate: res.duplicate, pdf });
  badge(msg.tabId, true);
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "save") return;
  let open = true;
  port.onDisconnect.addListener(() => (open = false));
  const post = (m) => open && port.postMessage(m);
  port.onMessage.addListener((msg) => {
    if (msg.type === "save") {
      save(msg, post).catch((e) => {
        post({ stage: "error", code: e.code || "error", message: String(e.message || e) });
        badge(msg.tabId, false);
      });
    }
  });
});

/** Several papers from a Scholar results page (details only, no PDFs). */
async function importMany(items) {
  const found = await findKero();
  if (!found || found.disabled) throw new Error("nokero");
  let added = 0;
  let dup = 0;
  let failed = 0;
  for (const it of items) {
    const meta = { title: it.title, authors: it.authors || [], year: it.year || null, venue: it.venue || "", url: it.url || "", tags: it.tags || [], collections: it.collections || [] };
    try {
      const res = await kero(found.port, "/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(meta) });
      if (res.duplicate) dup++;
      else added++;
    } catch {
      failed++;
    }
  }
  return { added, dup, failed };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === "scholar") {
    findKero()
      .then((k) => {
        if (!k || k.disabled) throw new Error("nokero");
        return kero(k.port, "/scholar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: msg.action, profile: msg.profile }) });
      })
      .then(reply)
      .catch((e) => reply({ error: String(e.message || e) }));
    return true;
  }
  if (msg.type === "importMany") {
    importMany(msg.items || [])
      .then(reply)
      .catch((e) => reply({ error: String(e.message || e) }));
    return true;
  }
  if (msg.type === "status") {
    findKero(!!msg.force).then(reply);
    return true;
  }
  if (msg.type === "collections") {
    findKero()
      .then((k) => (k && !k.disabled ? kero(k.port, "/collections") : []))
      .then(reply)
      .catch(() => reply([]));
    return true;
  }
  return false;
});

// A new page in the tab: clear the ✓ from the last save.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "loading") chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
});
