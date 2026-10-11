import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import "pdfjs-dist/web/pdf_viewer.css";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjs };
export type { PDFDocumentProxy };

/** pdf.js units are PDF points; CSS pixels are 96/72 larger. */
export const PDF_TO_CSS = 96 / 72;

export function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  // pdf.js transfers the buffer to its worker, so hand it a copy.
  return pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), isEvalSupported: false }).promise;
}

export async function pagesText(doc: PDFDocumentProxy, maxPages = 2): Promise<string> {
  const parts: string[] = [];
  for (let i = 1; i <= Math.min(maxPages, doc.numPages); i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    parts.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" "));
  }
  return parts.join("\n");
}

/** Find an arXiv id or DOI in the first pages of a paper. */
export function findIdentifier(text: string): string | null {
  const arxiv = text.match(/arXiv:\s?(\d{4}\.\d{4,5})(v\d+)?/i);
  if (arxiv) return `arXiv:${arxiv[1]}`;
  const doi = text.match(/\b(10\.\d{4,9}\/[^\s"<>]+)/i);
  if (doi) return doi[1].replace(/[.,;)\]]+$/, "");
  return null;
}
