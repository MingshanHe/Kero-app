// Shared by the PR check and the daily index build: read a plugin's latest GitHub release,
// download plugin.zip, hash it, read its kero-plugin.json and check it.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const PERMS = ["storage", "read:projects", "write:projects", "read:library", "write:library", "read:calendar", "read:journal", "ai", "network", "pet"];
export const KINDS = ["code", "theme", "pet-pack", "template"];
const MAX = 20 * 1024 * 1024;

async function gh(path) {
  const r = await fetch(`https://api.github.com${path}`, { headers: { Accept: "application/vnd.github+json", ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}), "User-Agent": "kero-plugins-index" } });
  if (!r.ok) throw new Error(`GitHub ${r.status} for ${path}`);
  return r.json();
}

/** Problems with an entry of plugins.json (its own fields). */
export function entryProblems(e) {
  const p = [];
  if (!/^[a-z][a-z0-9-]{1,49}$/.test(e.id ?? "")) p.push("id: lowercase letters, digits and -, starting with a letter");
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(e.repo ?? "")) p.push("repo must be owner/name");
  if (!KINDS.includes(e.kind)) p.push(`kind must be one of ${KINDS.join(", ")}`);
  if (!e.name) p.push("name is missing");
  if (!e.description) p.push("description is missing");
  for (const k of Object.keys(e)) if (!["id", "repo", "kind", "name", "description", "author", "tags"].includes(k)) p.push(`unknown field: ${k}`);
  if (e.tags && (!Array.isArray(e.tags) || e.tags.length > 6 || e.tags.some((t) => typeof t !== "string" || t.length > 24))) p.push("tags: up to 6 short words");
  return p;
}

/** Problems with a manifest (the same rules as Kero and the template's npm run check). */
export function manifestProblems(m, entry) {
  const p = [];
  if (m.id !== entry.id) p.push(`kero-plugin.json id "${m.id}" differs from plugins.json "${entry.id}"`);
  if (m.kind !== entry.kind) p.push(`kind "${m.kind}" differs from plugins.json "${entry.kind}"`);
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(m.version ?? "")) p.push("version must look like 1.0.0");
  if (!m.name) p.push("name is missing");
  for (const x of m.permissions ?? []) if (!PERMS.includes(x)) p.push(`unknown permission: ${x}`);
  for (const h of m.network ?? []) if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(h)) p.push(`network: "${h}" must be a plain host name`);
  if ((m.network ?? []).length && !(m.permissions ?? []).includes("network")) p.push(`network hosts need the "network" permission`);
  if (m.kind !== "code" && (m.main || m.contributes?.commands?.length || m.contributes?.views?.length || m.contributes?.todayCards?.length)) p.push("only code plugins can have scripts");
  return p;
}

/** The latest release with a plugin.zip: version, url, sha256, size, manifest, and the zip's own problems. */
export async function inspectRelease(entry) {
  const rel = await gh(`/repos/${entry.repo}/releases/latest`);
  const asset = (rel.assets ?? []).find((a) => a.name === "plugin.zip");
  if (!asset) throw new Error(`the latest release (${rel.tag_name}) has no plugin.zip`);
  if (asset.size > MAX) throw new Error("plugin.zip is larger than 20 MB");
  const r = await fetch(asset.browser_download_url, { headers: { "User-Agent": "kero-plugins-index" } });
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  const buf = Buffer.from(await r.arrayBuffer());
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const dir = mkdtempSync(join(tmpdir(), "kero-plugin-"));
  try {
    const zip = join(dir, "plugin.zip");
    writeFileSync(zip, buf);
    const names = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).split("\n").filter(Boolean);
    const problems = [];
    if (names.length > 600) problems.push("more than 600 files");
    for (const n of names) if (n.startsWith("/") || n.split("/").includes("..") || n.startsWith("data/")) problems.push(`not allowed in the zip: ${n}`);
    const top = names.includes("kero-plugin.json") ? "" : (names.find((n) => /^[^/]+\/kero-plugin\.json$/.test(n)) ?? "").replace("kero-plugin.json", "");
    if (!names.includes(`${top}kero-plugin.json`)) throw new Error("plugin.zip has no kero-plugin.json");
    const manifest = JSON.parse(execFileSync("unzip", ["-p", zip, `${top}kero-plugin.json`], { encoding: "utf8" }));
    // Scripts must not try what the sandbox blocks (it would fail anyway; this keeps the directory honest).
    for (const n of names.filter((x) => /\.(js|html)$/.test(x))) {
      const code = execFileSync("unzip", ["-p", zip, n], { encoding: "utf8", maxBuffer: MAX }).replace(/kero\.net\.fetch|kero\.ui\.confirm/g, "");
      if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(code)) problems.push(`${n}: eval / new Function`);
      if (/<script[^>]+src=|\bimportScripts\b/i.test(code)) problems.push(`${n}: loads scripts`);
    }
    problems.push(...manifestProblems(manifest, entry));
    return { tag: rel.tag_name, version: manifest.version, publishedAt: rel.published_at, url: asset.browser_download_url, size: asset.size, downloads: asset.download_count, sha256, manifest, problems };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What goes into index.json for one plugin. */
export function indexEntry(entry, info) {
  const m = info.manifest;
  return {
    id: entry.id,
    repo: entry.repo,
    kind: entry.kind,
    name: m.name ?? entry.name,
    description: m.description ?? entry.description,
    author: entry.author ?? entry.repo.split("/")[0],
    tags: entry.tags ?? [],
    version: info.version,
    tag: info.tag,
    minKero: m.minKero ?? "1.1.0",
    permissions: m.permissions ?? [],
    network: m.network ?? [],
    url: info.url,
    sha256: info.sha256,
    size: info.size,
    downloads: info.downloads,
    publishedAt: info.publishedAt,
  };
}
