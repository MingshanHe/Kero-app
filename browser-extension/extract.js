// Runs in the page (chrome.scripting.executeScript): the paper's details from the page's metadata.
// Sources in order: Highwire citation_* tags (Google Scholar's standard, used by most publishers),
// Dublin Core / PRISM, JSON-LD, arXiv and OpenReview pages, a DOI in the address. The value of the
// last expression is what executeScript returns.
(() => {
  // Google Scholar (1.1): an author's profile ("this is me" / "follow"), or search results (pick
  // several). Only what is on the page you opened is read; nothing is fetched from Scholar.
  if (/(^|\.)scholar\.google\./.test(location.hostname)) {
    const txt = (el) => (el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "");
    const num = (s) => {
      const n = Number(String(s || "").replace(/[^\d]/g, ""));
      return Number.isFinite(n) ? n : 0;
    };
    const user = new URL(location.href).searchParams.get("user");
    if (location.pathname.startsWith("/citations") && user && document.querySelector("#gsc_prf_in")) {
      const stats = {};
      const keys = ["citations", "h", "i10"];
      Array.from(document.querySelectorAll("#gsc_rsb_st tbody tr")).forEach((tr, i) => {
        const v = Array.from(tr.querySelectorAll("td.gsc_rsb_std")).map((td) => num(td.textContent));
        if (keys[i]) stats[keys[i]] = { all: v[0] || 0, recent: v[1] || 0 };
      });
      const recentLabel = txt(document.querySelector("#gsc_rsb_st thead th:last-child"));
      // Citations per year: labels and bars share their "right" offset (years with none have no bar).
      const labels = Array.from(document.querySelectorAll(".gsc_g_t"));
      const byRight = new Map(labels.map((l) => [l.style.right, num(l.textContent)]));
      const perYear = Array.from(document.querySelectorAll(".gsc_g_a")).map((b, i) => ({ year: byRight.get(b.style.right) || num(labels[i] && labels[i].textContent), count: num(txt(b.querySelector(".gsc_g_al"))) }));
      const papers = Array.from(document.querySelectorAll("tr.gsc_a_tr"))
        .map((tr) => {
          const a = tr.querySelector("a.gsc_a_at");
          const gray = tr.querySelectorAll(".gs_gray");
          return {
            title: txt(a),
            authors: txt(gray[0]),
            venue: txt(gray[1]).replace(/(,?\s*(19|20)\d{2})+\s*$/, ""),
            year: num(txt(tr.querySelector(".gsc_a_y span"))) || null,
            cites: num(txt(tr.querySelector(".gsc_a_c a"))),
            link: a ? new URL(a.getAttribute("href") || a.getAttribute("data-href") || "", location.href).href : "",
          };
        })
        .filter((p) => p.title);
      return {
        kind: "scholarProfile",
        user,
        name: txt(document.querySelector("#gsc_prf_in")),
        affiliation: txt(document.querySelector(".gsc_prf_il")),
        interests: Array.from(document.querySelectorAll("#gsc_prf_int a")).map(txt).filter(Boolean),
        photo: (document.querySelector("#gsc_prf_pup-img") || {}).src || "",
        stats,
        recentLabel,
        perYear: perYear.filter((x) => x.year),
        papers,
        more: !!document.querySelector("#gsc_bpf_more:not([disabled])"),
        url: `https://scholar.google.com/citations?user=${encodeURIComponent(user)}`,
      };
    }
    if (location.pathname.startsWith("/scholar")) {
      const items = Array.from(document.querySelectorAll(".gs_r.gs_or"))
        .map((r) => {
          const a = r.querySelector(".gs_rt a");
          const title = (a ? txt(a) : txt(r.querySelector(".gs_rt"))).replace(/^(\[[A-Z]+\]\s*)+/, "");
          const parts = txt(r.querySelector(".gs_a")).split(" - ");
          const mid = parts[1] || "";
          const y = mid.match(/(19|20)\d{2}/);
          const pdf = r.querySelector(".gs_or_ggsm a, .gs_ggs a");
          const citedBy = Array.from(r.querySelectorAll(".gs_fl a")).find((x) => /cites=/.test(x.getAttribute("href") || ""));
          return {
            title,
            authors: (parts[0] || "")
              .split(",")
              .map((x) => x.trim())
              .filter((x) => x && x !== "…" && x !== "..."),
            venue: mid.replace(/,?\s*(19|20)\d{2}.*$/, "").replace(/…$/, "").trim(),
            year: y ? Number(y[0]) : null,
            url: a ? a.href : "",
            pdfUrl: pdf ? pdf.href : "",
            cites: citedBy ? num(citedBy.textContent) : 0,
          };
        })
        .filter((x) => x.title);
      if (items.length) return { kind: "scholarResults", items };
    }
  }

  const metas = Array.from(document.querySelectorAll("meta[name], meta[property]"));
  const key = (m) => (m.getAttribute("name") || m.getAttribute("property") || "").trim().toLowerCase();
  const val = (m) => (m.getAttribute("content") || "").replace(/\s+/g, " ").trim();
  const get = (...names) => {
    for (const n of names) {
      const m = metas.find((x) => key(x) === n && val(x));
      if (m) return val(m);
    }
    return "";
  };
  const all = (...names) => metas.filter((x) => names.includes(key(x))).map(val).filter(Boolean);
  const abs = (u) => {
    try {
      return u ? new URL(u, location.href).href : "";
    } catch {
      return "";
    }
  };
  const DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>?#]+)/i;
  const cleanDoi = (s) => {
    const m = (s || "").match(DOI_RE);
    return m ? decodeURIComponent(m[1]).replace(/[.,;)\]]+$/, "") : "";
  };
  /** "Doe, Jane" → "Jane Doe" */
  const person = (s) => {
    const t = s.replace(/\s+/g, " ").trim();
    const m = t.match(/^([^,]+),\s*([^,]+)$/);
    return m ? `${m[2]} ${m[1]}` : t;
  };
  const isPdf = document.contentType === "application/pdf" || /\.pdf(\?|#|$)/i.test(location.pathname);

  // JSON-LD (ScholarlyArticle / Article / Report…).
  let ld = null;
  for (const s of Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const data = JSON.parse(s.textContent || "null");
      const list = Array.isArray(data) ? data : data && data["@graph"] ? data["@graph"] : [data];
      ld = list.find((x) => x && /ScholarlyArticle|Article|Report|Thesis|Chapter|CreativeWork/.test(String(x["@type"]))) || ld;
    } catch {
      /* broken JSON-LD */
    }
    if (ld) break;
  }
  const ldAuthors = ld && ld.author ? (Array.isArray(ld.author) ? ld.author : [ld.author]).map((a) => (typeof a === "string" ? a : a && a.name) || "").filter(Boolean) : [];

  // arXiv / OpenReview by address.
  const ax = location.href.match(/arxiv\.org\/(?:abs|pdf|html)\/([a-z\-.]*\/?\d{4}\.\d{4,5}|[a-z\-]+\/\d{7})(v\d+)?/i);
  const arxiv = get("citation_arxiv_id") || (ax ? ax[1] : "");

  let title = get("citation_title", "dc.title", "eprints.title", "prism.title") || (ld && (ld.headline || ld.name)) || "";
  let authors = all("citation_author");
  if (!authors.length) authors = all("dc.creator", "dc.contributor", "eprints.creators_name");
  if (!authors.length) authors = ldAuthors;
  authors = authors.map(person).filter((a, i, list) => a && list.indexOf(a) === i);

  const dateStr = get("citation_publication_date", "citation_date", "citation_online_date", "citation_cover_date", "citation_year", "dc.date", "prism.publicationdate", "article:published_time") || (ld && ld.datePublished) || "";
  const yearM = String(dateStr).match(/(19|20)\d{2}/);
  const conf = get("citation_conference_title", "citation_conference");
  const journal = get("citation_journal_title", "prism.publicationname", "citation_inbook_title", "dc.source");
  let venue = conf || journal || (ld && ld.isPartOf && (ld.isPartOf.name || (ld.isPartOf.isPartOf && ld.isPartOf.isPartOf.name))) || "";
  let doi =
    cleanDoi(get("citation_doi", "prism.doi", "bepress_citation_doi", "dc.identifier", "dc.identifier.doi", "dc.relation")) ||
    cleanDoi(ld && (ld.doi || (typeof ld.identifier === "string" ? ld.identifier : ld.identifier && ld.identifier.value))) ||
    (/doi\.org\/|\/doi\/(abs\/|full\/|pdf\/|epdf\/)?10\./i.test(location.href) ? cleanDoi(location.href) : "");
  let entryType = conf ? "inproceedings" : journal ? "article" : arxiv ? "preprint" : "";
  if (arxiv && !venue) venue = "arXiv";
  const first = get("citation_firstpage");
  const last = get("citation_lastpage");

  // The PDF: the publisher's own link, else arXiv / OpenReview rules, else a "PDF" link on the page.
  let pdfUrl = abs(get("citation_pdf_url", "eprints.document_url", "bepress_citation_pdf_url"));
  if (!pdfUrl && arxiv) pdfUrl = `https://arxiv.org/pdf/${arxiv}`;
  if (!pdfUrl && /openreview\.net\/forum/.test(location.href)) {
    const id = new URL(location.href).searchParams.get("id");
    if (id) pdfUrl = `https://openreview.net/pdf?id=${id}`;
  }
  if (!pdfUrl) {
    const alt = document.querySelector('link[rel="alternate"][type="application/pdf"]');
    if (alt) pdfUrl = abs(alt.getAttribute("href"));
  }
  if (!pdfUrl && !isPdf) {
    const links = Array.from(document.querySelectorAll("a[href]"));
    const pick =
      links.find((a) => /\.pdf(\?|#|$)/i.test(a.getAttribute("href") || "") && /pdf|download|full\s*text|全文|下载/i.test(a.textContent || "")) ||
      links.find((a) => /\/(doi\/)?(e?pdf|pdfdirect|pdfft)\//i.test(a.getAttribute("href") || "") && /pdf/i.test(a.textContent || ""));
    if (pick) pdfUrl = abs(pick.getAttribute("href"));
  }
  if (isPdf) pdfUrl = location.href;

  let abstract = get("citation_abstract", "dc.description", "description", "og:description") || (ld && ld.description) || "";
  if (!get("citation_abstract") && abstract.length < 80) abstract = "";
  const arxivAbs = document.querySelector("blockquote.abstract");
  if (arxiv && arxivAbs) abstract = (arxivAbs.textContent || "").replace(/^\s*Abstract:\s*/i, "").replace(/\s+/g, " ").trim();
  if (!title) title = isPdf ? decodeURIComponent((location.pathname.split("/").pop() || "").replace(/\.pdf$/i, "")) : get("og:title") || document.title || "";

  const scholarly = !!(get("citation_title") || doi || arxiv || isPdf || get("dc.title") || ld);
  return {
    scholarly,
    isPdf,
    title: title.replace(/\s+/g, " ").trim(),
    authors,
    year: yearM ? Number(yearM[0]) : null,
    venue,
    entryType,
    volume: get("citation_volume", "prism.volume"),
    issue: get("citation_issue", "prism.number"),
    pages: first ? (last && last !== first ? `${first}–${last}` : first) : "",
    publisher: get("citation_publisher", "dc.publisher"),
    issn: get("citation_issn", "prism.issn", "prism.eissn"),
    doi,
    arxiv,
    url: location.href,
    abstract: abstract.slice(0, 6000),
    keywords: all("citation_keywords", "keywords")
      .flatMap((k) => k.split(/[;,]/))
      .map((k) => k.trim())
      .filter(Boolean)
      .slice(0, 12),
    pdfUrl,
    pageTitle: document.title,
  };
})();
