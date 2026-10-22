// Fill in a paper's details from the DOI / arXiv id printed in its PDF (a PDF saved from a browser
// tab with nothing else known about it).
import { api } from "./api";
import { findIdentifier, openPdf, pagesText } from "./pdf";
import { mergeLookup } from "../views/library/PaperDetails";

export async function identifyPaper(id: string): Promise<boolean> {
  const papers = await api.libraryList();
  const p = papers.find((x) => x.id === id);
  if (!p) return false;
  const doc = await openPdf(await api.paperPdf(id));
  let text = "";
  try {
    text = await pagesText(doc, 2);
  } finally {
    void doc.destroy();
  }
  const ident = findIdentifier(text);
  if (!ident) return false;
  const found = await api.lookupMetadata(ident);
  await api.libraryUpdate(mergeLookup(p, found, false));
  return true;
}
