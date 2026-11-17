// Daily: look at every plugin's latest release, check it, and write index.json (what Kero reads).
// A new release that fails the checks is skipped; the last good version stays in the index.
import { readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { indexEntry, inspectRelease } from "./lib.mjs";

const plugins = JSON.parse(readFileSync("plugins.json", "utf8"));
const blocklist = JSON.parse(readFileSync("blocklist.json", "utf8"));
const old = existsSync("index.json") ? JSON.parse(readFileSync("index.json", "utf8")) : { plugins: [] };
const blocked = new Set(blocklist.plugins ?? []);
const log = [];
const next = [];

for (const e of plugins) {
  if (blocked.has(e.id)) continue;
  const prev = (old.plugins ?? []).find((x) => x.id === e.id);
  try {
    const info = await inspectRelease(e);
    if (info.problems.length) throw new Error(info.problems.join("; "));
    if ((blocklist.versions ?? []).includes(`${e.id}@${info.version}`)) throw new Error(`${info.version} is blocked`);
    const entry = indexEntry(e, info);
    next.push(entry);
    if (!prev || prev.version !== entry.version) log.push(`- ${e.id} ${prev?.version ?? "(new)"} → ${entry.version}`);
  } catch (err) {
    log.push(`- ⚠️ ${e.id}: ${err.message}${prev ? ` (keeping ${prev.version})` : ""}`);
    if (prev) next.push(prev);
  }
}

next.sort((a, b) => a.id.localeCompare(b.id));
const index = { version: 1, updatedAt: new Date().toISOString(), plugins: next, blocked: [...blocked], blockedVersions: blocklist.versions ?? [] };
const same = JSON.stringify({ ...index, updatedAt: "" }) === JSON.stringify({ ...old, updatedAt: "" });
if (!same) writeFileSync("index.json", JSON.stringify(index, null, 2) + "\n");
const report = `### Index\n\n${log.join("\n") || "No changes."}\n`;
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
