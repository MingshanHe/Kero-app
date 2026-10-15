// A small read-only Markdown view for journals and notes on the phone
// (headings, lists, task lists, quotes, bold / italic / code / links).
import { Fragment, type ReactNode } from "react";
import { api } from "../lib/api";

function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = [];
  // **bold**, *italic*, `code`, [text](url), ![alt](src)
  const re = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|`[^`]+`|!\[[^\]]*\]\([^)]+\)|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${key}-${i++}`;
    if (tok.startsWith("**") || tok.startsWith("__")) out.push(<b key={k}>{tok.slice(2, -2)}</b>);
    else if (tok.startsWith("`")) out.push(<code key={k}>{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("![")) out.push(<span key={k} className="m-md-img">🖼 {tok.slice(2, tok.indexOf("]")) || "image"}</span>);
    else if (tok.startsWith("[")) {
      const label = tok.slice(1, tok.indexOf("]"));
      const href = tok.slice(tok.indexOf("(") + 1, -1);
      out.push(
        /^https?:/.test(href) ? (
          <a key={k} onClick={() => void api.openUrl(href)}>
            {label}
          </a>
        ) : (
          <span key={k} className="m-md-link">
            {label}
          </span>
        ),
      );
    } else out.push(<i key={k}>{tok.slice(1, -1)}</i>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  // Front matter is metadata, not content.
  const body = text.replace(/^---\n[\s\S]*?\n---\n?/, "");
  const lines = body.split("\n");
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: ReactNode[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(<Tag key={`l${blocks.length}`}>{list.items}</Tag>);
    list = null;
  };
  lines.forEach((raw, n) => {
    const line = raw.replace(/\s+$/, "");
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    const task = /^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (task) {
      if (!list || list.ordered) {
        flush();
        list = { ordered: false, items: [] };
      }
      const done = task[1] !== " ";
      list.items.push(
        <li key={n} className={`m-md-task${done ? " done" : ""}`}>
          <span className="m-md-box">{done ? "✓" : ""}</span>
          <span>{inline(task[2], n)}</span>
        </li>,
      );
      return;
    }
    if (bullet || num) {
      const ordered = !!num && !bullet;
      if (!list || list.ordered !== ordered) {
        flush();
        list = { ordered, items: [] };
      }
      list.items.push(<li key={n}>{inline((bullet ?? num)![1], n)}</li>);
      return;
    }
    flush();
    if (!line.trim()) return;
    if (h) {
      const level = Math.min(h[1].length + 1, 4);
      const Tag = `h${level}` as "h2" | "h3" | "h4";
      blocks.push(<Tag key={n}>{inline(h[2], n)}</Tag>);
    } else if (/^(-{3,}|\*{3,})$/.test(line)) blocks.push(<hr key={n} />);
    else if (line.startsWith(">")) blocks.push(<blockquote key={n}>{inline(line.replace(/^>\s?/, ""), n)}</blockquote>);
    else if (line.startsWith("|")) blocks.push(<pre key={n} className="m-md-table">{line}</pre>);
    else blocks.push(<p key={n}>{inline(line, n)}</p>);
  });
  flush();
  return <div className="m-md">{blocks.map((b, i) => <Fragment key={i}>{b}</Fragment>)}</div>;
}
