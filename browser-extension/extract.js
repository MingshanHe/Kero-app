// Runs in the page (chrome.scripting.executeScript): the paper's details from the page's metadata.
// Sources in order: Highwire citation_* tags (Google Scholar's standard, used by most publishers),
// Dublin Core / PRISM, JSON-LD, arXiv and OpenReview pages, a DOI in the address. The value of the
// last expression is what executeScript returns.
(() => {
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
