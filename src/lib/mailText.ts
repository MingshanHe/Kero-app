import type { MailMessage } from "./types";

export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("br").forEach((b) => b.replaceWith("\n"));
  doc.querySelectorAll("p, div, li, tr").forEach((b) => b.append("\n"));
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

export function threadText(messages: MailMessage[]): string {
  return messages
    .map((m) => `From: ${m.from} <${m.fromEmail}>\nTo: ${m.to}\nDate: ${new Date(m.date).toISOString()}\nSubject: ${m.subject}\n\n${(m.text ?? htmlToText(m.html ?? "")).slice(0, 8000)}`)
    .join("\n\n-----\n\n");
}
