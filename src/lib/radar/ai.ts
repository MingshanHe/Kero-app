// The radar's AI work, through the radar's model (Settings → AI → Paper radar): scoring papers
// for each direction with a short summary, a cheaper summary-only pass for every other paper,
// splitting a paragraph into directions, and writing each direction's daily / weekly report. Only public papers' titles and abstracts and your
// direction texts are sent — never library contents, notes or PDFs.
import { api } from "../api";
import { newId } from "../records";
import { CATEGORIES, newDirection, type Direction, type RadarPaper, type SumLen } from "./model";

export const TAGS = ["code", "real", "sim", "dataset", "benchmark", "survey", "theory"] as const;
export type Tag = (typeof TAGS)[number];

export interface Usage {
  requests: number;
  papers: number;
  input: number;
  output: number;
}
export const noUsage = (): Usage => ({ requests: 0, papers: 0, input: 0, output: 0 });

const LANG: Record<string, string> = { zh: "Simplified Chinese", en: "English", ja: "Japanese", ko: "Korean" };
const langName = (l: string) => LANG[l] ?? LANG.zh;
/** Length limits for the summary and the reason, per language and summary length. */
const limits = (l: string, len: SumLen = "line") =>
  l === "en"
    ? { sum: len === "para" ? "60 words, 2–3 sentences" : "25 words", why: "18 words" }
    : { sum: len === "para" ? "150 characters, 2–3 sentences" : "60 characters", why: "40 characters" };
const sumMax = (len: SumLen) => (len === "para" ? 480 : 200);

/** The JSON object in a model's answer (it may add words or a code fence around it). */
export function jsonIn(text: string): unknown {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("no_json");
  return JSON.parse(text.slice(a, b + 1));
}

const oneLine = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

export interface Scored {
  rel: Record<string, number>;
  sum: string;
  why: string;
  tags: Tag[];
}

function scorePrompt(dirs: Direction[], batch: RadarPaper[]) {
  const ds = dirs.map((d, i) => ({
    id: `d${i + 1}`,
    name: d.name,
    about: d.desc.slice(0, 1200),
    ...(d.must.length || d.plus.length ? { keywords: [...d.must, ...d.plus].slice(0, 30) } : {}),
    ...(d.exclude.length ? { not: d.exclude.slice(0, 20) } : {}),
  }));
  const ps = batch.map((p, i) => ({
    id: `p${i + 1}`,
    title: p.title,
    authors: p.authors.slice(0, 5).join(", ") + (p.authors.length > 5 ? " et al." : ""),
    venue: p.venue,
    abstract: p.abstract ? p.abstract.slice(0, 1500) : "(no abstract: judge by the title)",
    ...(p.comment ? { comments: p.comment.slice(0, 300) } : {}),
  }));
  return JSON.stringify({ directions: ds, papers: ps });
}

function scoreSystem(lang: string, len: SumLen) {
  const lim = limits(lang, len);
  return [
    "You screen today's new research papers for one researcher who works in the directions given.",
    "For every paper, rate its relevance to EACH direction from 0 to 10, judging only from the title and abstract:",
    "9–10: on the direction's core problem, a must-read; 7–8: clearly relevant method or task; 5–6: related, worth a look;",
    "3–4: same broad area or shared words only; 0–2: unrelated. Respect what a direction says it does NOT care about.",
    "Don't reward hype or big claims; novelty can't be judged from an abstract, so don't try.",
    `Also give "sum": what the paper does and finds, in ${langName(lang)}, at most ${lim.sum};`,
    `"why": why it matters for the best-matching direction, in ${langName(lang)}, at most ${lim.why} (empty if nothing is relevant);`,
    `"tags": any of ${TAGS.join(", ")} that clearly apply (code = code or project page released; real = real-world / physical-robot experiments; sim = simulation only; dataset; benchmark; survey; theory).`,
    'Answer with JSON only: {"papers":[{"id":"p1","rel":{"d1":7,"d2":2},"sum":"…","why":"…","tags":["code"]}]}',
  ].join("\n");
}

/** Score papers in batches; `onBatch` after each. A failed batch is reported, the rest go on. */
export async function aiScore(
  papers: RadarPaper[],
  dirs: Direction[],
  lang: string,
  onBatch?: (done: number, total: number) => void,
  batchSize = 12,
  len: SumLen = "line",
): Promise<{ results: Map<string, Scored>; usage: Usage; errors: string[] }> {
  const results = new Map<string, Scored>();
  const usage = noUsage();
  const errors: string[] = [];
  const system = scoreSystem(lang, len);
  for (let i = 0; i < papers.length; i += batchSize) {
    const batch = papers.slice(i, i + batchSize);
    onBatch?.(i, papers.length);
    try {
      const out = await api.radarAi({ requestId: newId("rai"), task: "score", system, prompt: scorePrompt(dirs, batch), maxTokens: 2000 + batch.length * (len === "para" ? 420 : 300) });
      usage.requests++;
      usage.input += out.input;
      usage.output += out.output;
      if (out.cut && !out.text.includes("]}")) throw new Error("AI 的回答太长被截断了（可以换一个模型，或者在设置里减少每批论文数）");
      const v = jsonIn(out.text) as { papers?: { id?: string; rel?: Record<string, unknown>; sum?: unknown; why?: unknown; tags?: unknown }[] };
      for (const r of v.papers ?? []) {
        const k = Number(String(r.id ?? "").replace(/^p/, "")) - 1;
        const p = batch[k];
        if (!p) continue;
        const rel: Record<string, number> = {};
        dirs.forEach((d, j) => {
          const x = Number(r.rel?.[`d${j + 1}`]);
          if (Number.isFinite(x)) rel[d.id] = Math.max(0, Math.min(10, Math.round(x * 2) / 2));
        });
        results.set(p.key, {
          rel,
          sum: oneLine(r.sum, sumMax(len)),
          why: oneLine(r.why, 160),
          tags: (Array.isArray(r.tags) ? r.tags : []).filter((t): t is Tag => (TAGS as readonly string[]).includes(String(t))),
        });
      }
      usage.papers += batch.length;
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
      // Something wrong with the service itself: don't try every batch.
      if (errors.length >= 2 && results.size === 0) break;
    }
  }
  onBatch?.(papers.length, papers.length);
  return { results, usage, errors };
}

// ---------------------------------------------------------------- summaries only

function sumSystem(lang: string, len: SumLen) {
  const lim = limits(lang, len);
  return [
    "You summarize new research papers for a researcher who skims many papers a day.",
    `For every paper give "sum": what it does and what it finds, in ${langName(lang)}, at most ${lim.sum}.`,
    "Be concrete: the task, the method's key idea and the main result; keep technical terms, model names and numbers as in the abstract.",
    "No hype, no 'this paper' openings. If there is no abstract, say only what the title makes clear.",
    `If a paper comes with "why", also give "why": the same text rewritten in ${langName(lang)} (at most ${lim.why}).`,
    'Answer with JSON only: {"papers":[{"id":"p1","sum":"…"}]}',
  ].join("\n");
}

/**
 * A short summary for each paper (no scores), in batches; for the papers the scoring pass didn't
 * reach, and when the summary language changes. A failed batch is reported, the rest go on.
 */
export async function aiSummarize(
  papers: RadarPaper[],
  lang: string,
  len: SumLen = "line",
  onBatch?: (done: number, total: number) => void,
  batchSize = 20,
): Promise<{ results: Map<string, { sum: string; why?: string }>; usage: Usage; errors: string[] }> {
  const results = new Map<string, { sum: string; why?: string }>();
  const usage = noUsage();
  const errors: string[] = [];
  const system = sumSystem(lang, len);
  for (let i = 0; i < papers.length; i += batchSize) {
    const batch = papers.slice(i, i + batchSize);
    onBatch?.(i, papers.length);
    const prompt = JSON.stringify({
      papers: batch.map((p, k) => ({
        id: `p${k + 1}`,
        title: p.title,
        abstract: p.abstract ? p.abstract.slice(0, 1500) : "(no abstract)",
        ...(p.why && p.sl !== lang ? { why: p.why } : {}),
      })),
    });
    try {
      const out = await api.radarAi({ requestId: newId("rai"), task: "summary", system, prompt, maxTokens: 800 + batch.length * (len === "para" ? 360 : 160) });
      usage.requests++;
      usage.input += out.input;
      usage.output += out.output;
      if (out.cut && !out.text.includes("]}")) throw new Error("AI 的回答太长被截断了（可以换一个模型）");
      const v = jsonIn(out.text) as { papers?: { id?: string; sum?: unknown; why?: unknown }[] };
      for (const r of v.papers ?? []) {
        const p = batch[Number(String(r.id ?? "").replace(/^p/, "")) - 1];
        const sum = oneLine(r.sum, sumMax(len));
        if (!p || !sum) continue;
        const why = oneLine(r.why, 160);
        results.set(p.key, { sum, ...(why ? { why } : {}) });
      }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
      if (errors.length >= 2 && results.size === 0) break;
    }
  }
  onBatch?.(papers.length, papers.length);
  return { results, usage, errors };
}

// ---------------------------------------------------------------- a paragraph → directions

/** Directions proposed from "what I work on" (to be edited before saving). */
export async function aiPlan(about: string, lang: string, mine: string[] = []): Promise<{ directions: Direction[]; usage: Usage }> {
  const system = [
    "You help a researcher set up a daily paper feed. From their description (and titles of their own papers, if given),",
    "propose 1–5 research directions. For each: a short name; a description of what they work on and care about and",
    "what they don't (3–5 sentences, used later to judge papers); arXiv category codes (only real codes such as cs.RO, cs.CV, cs.LG, eess.SY);",
    '"must": 0–3 terms of which at least one must appear (leave empty unless the direction is narrow);',
    '"plus": 5–15 specific keywords or phrases that make a paper more relevant; "exclude": terms that mark unwanted papers.',
    `Write names and descriptions in ${langName(lang)}; keywords in English (papers are in English).`,
    'Answer with JSON only: {"directions":[{"name":"…","desc":"…","cats":["cs.RO"],"must":[],"plus":["…"],"exclude":[]}]}',
  ].join("\n");
  const prompt = JSON.stringify({ about: about.slice(0, 4000), ...(mine.length ? { my_papers: mine.slice(0, 40) } : {}) });
  const out = await api.radarAi({ requestId: newId("rai"), task: "plan", system, prompt, maxTokens: 6000 });
  const v = jsonIn(out.text) as { directions?: Record<string, unknown>[] };
  const list = (x: unknown, max: number) => (Array.isArray(x) ? x.map((s) => oneLine(s, 80)).filter(Boolean).slice(0, max) : []);
  const known = new Set(CATEGORIES);
  const directions = (v.directions ?? []).slice(0, 5).map((d) =>
    newDirection(oneLine(d.name, 40) || "?", {
      desc: typeof d.desc === "string" ? d.desc.trim().slice(0, 1500) : "",
      cats: list(d.cats, 8).filter((c) => known.has(c) || /^[a-z-]+(\.[A-Za-z-]+)?$/.test(c)),
      must: list(d.must, 3),
      plus: list(d.plus, 20),
      exclude: list(d.exclude, 10),
    }),
  );
  return { directions, usage: { requests: 1, papers: 0, input: out.input, output: out.output } };
}

// ---------------------------------------------------------------- reports

const HEADS: Record<string, { gist: string; themes: string; must: string; more: string }> = {
  zh: { gist: "今日要点", themes: "主题", must: "必读", more: "值得一看" },
  en: { gist: "Today at a glance", themes: "Themes", must: "Must-read", more: "Also worth a look" },
  ja: { gist: "今日の要点", themes: "テーマ", must: "必読", more: "こちらもおすすめ" },
  ko: { gist: "오늘의 요점", themes: "주제", must: "필독", more: "볼 만한 논문" },
};
const WEEK_GIST: Record<string, string> = { zh: "本周要点", en: "This week at a glance", ja: "今週の要点", ko: "이번 주 요점" };

/**
 * A direction's report from its best papers of the day (or the week), in Markdown. Papers are
 * cited as [P1], [P2]… in the order given; the page turns them into links to the cards.
 */
export async function aiReport(dir: Direction, papers: RadarPaper[], lang: string, weekly = false): Promise<{ md: string; model: string; usage: Usage }> {
  const h = HEADS[lang] ?? HEADS.zh;
  const gist = weekly ? (WEEK_GIST[lang] ?? WEEK_GIST.zh) : h.gist;
  const system = [
    `You write a short ${weekly ? "weekly" : "daily"} briefing of new papers for a researcher, in ${langName(lang)}, in Markdown.`,
    "The papers are already ranked for this research direction; cite them as [P1], [P2]… exactly as numbered (no links, no other ids).",
    "Use these sections, in this order:",
    "1. A first line '### ' with a short headline for the day.",
    `2. '#### ${gist}': 3–5 sentences: what today's papers bring for this direction, and what is missing compared to what the direction cares about (for example no real-world experiments).`,
    `3. '#### ${h.themes}': 2–3 bullets, each a bold theme name, one sentence, and the papers in it.`,
    `4. '#### ${h.must}': the 3–5 papers most worth reading, one bullet each: [Pn] and one sentence on the key result or comparison. Only state numbers that appear in the abstract.`,
    `5. '#### ${h.more}': a few more bullets, [Pn] and a few words each.`,
    "Be concrete and short; no introduction or closing remarks. If there are few relevant papers, say so plainly and keep it short.",
  ].join("\n");
  const prompt = JSON.stringify({
    direction: { name: dir.name, about: dir.desc.slice(0, 1200) },
    papers: papers.map((p, i) => ({
      n: `P${i + 1}`,
      title: p.title,
      score: p.d[dir.id]?.ai ?? Math.round((p.d[dir.id]?.l ?? 0) * 10),
      summary: p.sum ?? "",
      tags: p.tags ?? [],
      abstract: p.abstract.slice(0, 700),
    })),
  });
  const out = await api.radarAi({ requestId: newId("rai"), task: "report", system, prompt, maxTokens: 6000 });
  return { md: out.text.trim(), model: out.model, usage: { requests: 1, papers: 0, input: out.input, output: out.output } };
}
