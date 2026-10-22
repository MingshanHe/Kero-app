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
  render();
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
