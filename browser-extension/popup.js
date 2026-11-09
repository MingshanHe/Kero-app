// Kero Connector popup: read the page, show what was found, save it to Kero.
const main = document.getElementById("main");
const conn = document.getElementById("conn");
document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = t(el.dataset.t)));

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
};

let tab = null;
let meta = null;
let kero = null;

async function status(force = false) {
  kero = await chrome.runtime.sendMessage({ type: "status", force });
  conn.className = `conn ${kero && !kero.disabled && kero.ready ? "on" : "off"}`;
  conn.textContent = kero && !kero.disabled && kero.ready ? t("connected") : t("noKero");
  return kero;
}

function showNoKero() {
  main.replaceChildren(
    h("div", { class: "status err" }, h("p", {}, h("strong", {}, kero && kero.disabled ? t("disabled") : kero && !kero.ready ? t("notReady") : t("noKero"))), !kero ? h("p", {}, t("noKeroHelp")) : null),
    h("div", { class: "actions" }, h("button", { onclick: () => void start(true) }, t("retry"))),
  );
}

async function readPage() {
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["extract.js"] });
  return res && res.result;
}

async function start(force = false) {
  main.replaceChildren(h("p", { class: "muted" }, t("reading")));
  // popup.html?tab=<id> reads another tab (used when testing the extension).
  const forced = Number(new URLSearchParams(location.search).get("tab"));
  tab = forced ? await chrome.tabs.get(forced) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  const k = await status(force);
  if (!k || k.disabled || !k.ready) return showNoKero();
  try {
    meta = await readPage();
  } catch {
    meta = null;
  }
  if (!meta) {
    main.replaceChildren(h("div", { class: "status warn" }, t("cantRead")));
    return;
  }
  if (meta.kind === "scholarProfile") return renderProfile();
  if (meta.kind === "scholarResults") return renderResults();
  render();
}

/** A Google Scholar author page: "this is me" or "follow". */
function renderProfile() {
  const s = meta.stats || {};
  const out = h("div");
  const send = async (action, btn) => {
    btn.disabled = true;
    out.replaceChildren(h("div", { class: "status" }, t("saving")));
    const r = await chrome.runtime.sendMessage({ type: "scholar", action, profile: meta }).catch((e) => ({ error: String(e) }));
    btn.disabled = false;
    if (r && r.ok) out.replaceChildren(h("div", { class: "status ok" }, t(action === "me" ? "scholarMeDone" : "scholarFollowDone")));
    else out.replaceChildren(h("div", { class: "status err" }, /not found/i.test(r && r.error) ? t("scholarOld") : t("error", { msg: (r && r.error) || "" })));
  };
  const me = h("button", { class: "primary" }, t("scholarMe"));
  const follow = h("button", {}, t("scholarFollow"));
  me.addEventListener("click", () => void send("me", me));
  follow.addEventListener("click", () => void send("follow", follow));
  main.replaceChildren(
    h("div", { class: "profile" }, meta.photo ? h("img", { src: meta.photo, alt: "" }) : null, h("div", {}, h("strong", {}, meta.name), h("div", { class: "muted small" }, meta.affiliation))),
    h("p", { class: "small" }, t("scholarStats", { c: (s.citations && s.citations.all) || 0, h: (s.h && s.h.all) || 0, i: (s.i10 && s.i10.all) || 0 })),
    h("p", { class: "muted small" }, t("scholarPapers", { n: meta.papers.length })),
    meta.more ? h("div", { class: "status warn small" }, t("scholarMore")) : null,
    h("div", { class: "actions stack" }, me, follow),
    out,
  );
}

/** A Google Scholar results page: tick several and import them (details only). */
function renderResults() {
  const boxes = meta.items.map(() => h("input", { type: "checkbox" }));
  const btn = h("button", { class: "primary", disabled: true }, t("importSelected", { n: 0 }));
  const all = h("input", { type: "checkbox" });
  const out = h("div");
  const count = () => {
    const n = boxes.filter((b) => b.checked).length;
    btn.textContent = t("importSelected", { n });
    btn.disabled = !n;
    all.checked = n === boxes.length;
  };
  boxes.forEach((b) => b.addEventListener("change", count));
  all.addEventListener("change", () => {
    boxes.forEach((b) => (b.checked = all.checked));
    count();
  });
  btn.addEventListener("click", async () => {
    const items = meta.items.filter((_, i) => boxes[i].checked);
    btn.disabled = true;
    out.replaceChildren(h("div", { class: "status" }, t("saving")));
    const r = await chrome.runtime.sendMessage({ type: "importMany", items }).catch((e) => ({ error: String(e) }));
    btn.disabled = false;
    if (r && !r.error) out.replaceChildren(h("div", { class: r.failed ? "status warn" : "status ok" }, t("importedMany", { added: r.added, dup: r.dup }), r.failed ? h("p", {}, t("error", { msg: `${r.failed} ✗` })) : null));
    else out.replaceChildren(h("div", { class: "status err" }, t("error", { msg: (r && r.error) || "" })));
  });
  main.replaceChildren(
    h("p", { class: "small" }, t("resultsTitle", { n: meta.items.length })),
    h("label", { class: "pick all" }, all, t("selectAll")),
    h(
      "div",
      { class: "picks" },
      meta.items.map((it, i) => h("label", { class: "pick" }, boxes[i], h("span", {}, h("strong", {}, it.title), h("span", { class: "muted small" }, [it.authors.join(", "), it.venue, it.year].filter(Boolean).join(" · "))))),
    ),
    h("p", { class: "muted small" }, t("noPdfMany")),
    h("div", { class: "actions" }, btn),
    out,
  );
}

async function render() {
  const cols = await chrome.runtime.sendMessage({ type: "collections" }).catch(() => []);
  const { lastCollection = "", lastTags = "" } = await chrome.storage.local.get(["lastCollection", "lastTags"]);
  const title = h("textarea", { rows: 2 });
  title.value = meta.title;
  const authors = h("input", { value: meta.authors.join(", ") });
  const venue = h("input", { value: meta.venue });
  const year = h("input", { value: meta.year ?? "", inputmode: "numeric" });
  const byId = new Map(cols.map((c) => [c.id, c]));
  const path = (c) => {
    const parts = [c.name];
    let p = c.parent && byId.get(c.parent);
    for (let i = 0; p && i < 8; i++, p = p.parent && byId.get(p.parent)) parts.unshift(p.name);
    return parts.join(" / ");
  };
  const collection = h(
    "select",
    {},
    h("option", { value: "" }, t("noCollection")),
    cols.map((c) => h("option", { value: c.id, selected: c.id === lastCollection }, path(c))),
  );
  const tags = h("input", { value: lastTags });
  const pdfChip = meta.isPdf ? h("span", { class: "chip ok" }, t("pdfThisTab")) : meta.pdfUrl ? h("span", { class: "chip ok" }, t("pdfFound")) : h("span", { class: "chip warn" }, t("pdfNone"));
  const saveBtn = h("button", { class: "primary" }, t("save"));
  const out = h("div");
  main.replaceChildren(
    ...(!meta.scholarly ? [h("div", { class: "status warn" }, t("notPaper"))] : []),
    h("label", {}, t("fTitle")),
    title,
    h("label", {}, t("fAuthors")),
    authors,
    h("div", { class: "row" }, h("div", {}, h("label", {}, t("fVenue")), venue), h("div", { style: "flex: 0 0 80px" }, h("label", {}, t("fYear")), year)),
    h("div", { class: "ids" }, meta.doi ? h("span", { class: "chip" }, `DOI ${meta.doi}`) : null, meta.arxiv ? h("span", { class: "chip" }, `arXiv ${meta.arxiv}`) : null, pdfChip),
    ...(cols.length ? [h("label", {}, t("fCollection")), collection] : []),
    h("label", {}, t("fTags")),
    tags,
    h("div", { class: "actions" }, saveBtn),
    out,
  );
  title.focus();

  const send = async (force = false) => {
    const pdfUrl = meta.isPdf ? tab.url : meta.pdfUrl;
    // The PDF on another site than the tab: ask for that site once (while this click counts as the user's).
    if (pdfUrl) {
      const origin = new URL(pdfUrl).origin;
      // request() must be the first thing awaited in the click (it needs the user's gesture);
      // it returns at once without asking when the site is already allowed.
      if (origin !== new URL(tab.url).origin) await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
    }
    await chrome.storage.local.set({ lastCollection: collection.value, lastTags: tags.value });
    const payload = {
      ...meta,
      title: title.value.trim(),
      authors: authors.value.split(/[,;，；]/).map((a) => a.trim()).filter(Boolean),
      venue: venue.value.trim(),
      year: /^\d{4}$/.test(year.value.trim()) ? Number(year.value.trim()) : null,
      abstract: meta.abstract,
    };
    delete payload.pdfUrl;
    saveBtn.disabled = true;
    out.replaceChildren(h("div", { class: "status" }, t("saving")));
    const port = chrome.runtime.connect({ name: "save" });
    port.onMessage.addListener((m) => onProgress(m, out, saveBtn, send));
    port.postMessage({
      type: "save",
      tabId: tab.id,
      meta: payload,
      pdfUrl,
      force,
      collections: collection.value ? [collection.value] : [],
      tags: tags.value.split(/[,，]/).map((x) => x.trim()).filter(Boolean),
    });
  };
  saveBtn.addEventListener("click", () => void send(false));
}

function onProgress(m, out, saveBtn, send) {
  if (m.stage === "saving") out.replaceChildren(h("div", { class: "status" }, t("saving")));
  else if (m.stage === "pdf") out.replaceChildren(h("div", { class: "status" }, t("pdfDownloading")));
  else if (m.stage === "duplicate") {
    saveBtn.disabled = false;
    out.replaceChildren(h("div", { class: "status warn" }, h("p", {}, t("duplicate", { title: m.title })), h("button", { class: "link", onclick: () => void send(true) }, t("addAnyway"))));
  } else if (m.stage === "done") {
    if (m.pdf === "ok" || m.pdf === "none") {
      out.replaceChildren(h("div", { class: "status ok" }, m.duplicate && m.pdf === "ok" ? t("pdfAdded") : m.pdf === "ok" ? t("done") : t("doneNoPdf")));
      if (m.pdf === "ok" || !meta.pdfUrl) setTimeout(() => window.close(), 1600);
    } else if (m.pdf === "permission") {
      out.replaceChildren(
        h(
          "div",
          { class: "status warn" },
          h("p", {}, t("pdfFailed")),
          h("p", {}, t("pdfPermission", { origin: m.origin || "" })),
          h("p", {}, h("button", { class: "link", onclick: () => void allow([`${m.origin}/*`], send) }, t("allowSite"))),
          h("p", {}, h("button", { class: "link", onclick: () => void allow(["https://*/*", "http://*/*"], send) }, t("allowAll"))),
        ),
      );
    } else {
      out.replaceChildren(h("div", { class: "status warn" }, h("p", {}, t("pdfFailed")), h("p", { class: "small" }, m.pdf === "notpdf" ? t("pdfNotPdf") : m.pdfError || "")));
    }
  } else if (m.stage === "error") {
    saveBtn.disabled = false;
    if (m.code === "nokero" || m.code === "disabled") {
      void status(true).then(showNoKero);
      return;
    }
    out.replaceChildren(h("div", { class: "status err" }, t("error", { msg: m.message })));
  }
}

async function allow(origins, send) {
  const ok = await chrome.permissions.request({ origins }).catch(() => false);
  if (ok) void send(false);
}

void start();
