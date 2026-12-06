// A note as it reads: Markdown with its pictures (journal days, ideas).
// Markdown.tsx shows a picture by its name only, so the pictures are taken out
// of the text here and drawn after the line they were on. They are files next
// to the note ("assets/x.jpg" in the note's folder), as on the computer.
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n";
import { api } from "../../lib/api";
import { dataPath, resolveLocal } from "../../lib/attachments";
import { useM } from "../context";
import { Markdown } from "../Markdown";

const FRONT = /^---\n[\s\S]*?\n---\n?/;
const PICTURE = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const REMOTE = /^(https?:|data:|blob:|asset:|tauri:|file:)/i;

type Part = { kind: "text"; text: string } | { kind: "pic"; src: string };

function split(text: string): Part[] {
  const parts: Part[] = [];
  let lines: string[] = [];
  const flush = () => {
    // The empty first line keeps Markdown from reading a leading "---" as front matter.
    if (lines.some((l) => l.trim())) parts.push({ kind: "text", text: `\n${lines.join("\n")}` });
    lines = [];
  };
  for (const line of text.replace(FRONT, "").split("\n")) {
    const srcs = [...line.matchAll(PICTURE)].map((m) => m[1]);
    if (!srcs.length) {
      lines.push(line);
      continue;
    }
    // Keep the words of the line; a line that was only a picture (or a bullet holding one) goes.
    const rest = line.replace(PICTURE, "").trimEnd();
    if (rest.replace(/^\s*[-*+]\s*/, "").trim()) lines.push(rest);
    flush();
    for (const src of srcs) parts.push({ kind: "pic", src });
  }
  flush();
  return parts;
}

const decoded = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

function mime(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "svg") return "image/svg+xml";
  return ext ? `image/${ext}` : "image/jpeg";
}

/** `dir`: the folder the note is in, inside the data folder ("journal/2026/12", "ideas"). */
function Picture({ src, dir }: { src: string; dir: string }) {
  const { t } = useI18n();
  const dataDir = useM().info.dataDir;
  const [url, setUrl] = useState(() => (REMOTE.test(src) || !dataDir ? src : api.fileUrl(resolveLocal(dataPath(dataDir, dir), src))));
  const [failed, setFailed] = useState(false);
  const tried = useRef(false);
  const made = useRef<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (made.current) URL.revokeObjectURL(made.current);
      made.current = null;
    };
  }, []);

  // The web view could not load the file itself: ask for its bytes instead.
  const retry = () => {
    if (tried.current || REMOTE.test(src)) {
      setFailed(true);
      return;
    }
    tried.current = true;
    const rel = decoded(src);
    const cut = rel.lastIndexOf("/");
    const folder = [dir, cut >= 0 ? rel.slice(0, cut) : ""].filter(Boolean).join("/");
    api
      .assetBytes(folder, rel.slice(cut + 1))
      .then((bytes) => {
        if (!alive.current) return;
        made.current = URL.createObjectURL(new Blob([bytes], { type: mime(rel) }));
        setUrl(made.current);
      })
      .catch(() => alive.current && setFailed(true));
  };

  if (failed) return <div className="k-journal-nopic">{t("k.journal.noPicture")}</div>;
  return <img className="k-journal-pic" src={url} alt="" loading="lazy" onError={retry} />;
}

export function Prose({ text, dir }: { text: string; dir: string }) {
  const parts = useMemo(() => split(text), [text]);
  return (
    <div className="k-journal-prose">
      {parts.map((p, i) => (p.kind === "text" ? <Markdown key={i} text={p.text} /> : <Picture key={`${i}|${p.src}`} src={p.src} dir={dir} />))}
    </div>
  );
}

/** The first line with words in it, without Markdown marks: a list's second line. */
export function preview(text: string): string {
  for (const raw of text.replace(FRONT, "").split("\n")) {
    if (/^\s*#{1,6}\s/.test(raw) || /^\s*([-*_])\1{2,}\s*$/.test(raw) || /^\s*<!--/.test(raw)) continue;
    const line = raw
      .replace(PICTURE, "")
      .replace(/^\s*>\s?/, "")
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*_`~]/g, "")
      .trim();
    // An empty bullet of the template is not a line either.
    if (line && !/^[-+]$/.test(line)) return line.slice(0, 120);
  }
  return "";
}
