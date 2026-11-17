// Pull request check: plugins.json is valid, ids are unique, new entries belong to the PR's
// author, and each new or changed plugin's latest release passes the checks.
// usage: node scripts/check-pr.mjs <base plugins.json> <head plugins.json> <PR author>
import { readFileSync, appendFileSync } from "node:fs";
import { entryProblems, inspectRelease } from "./lib.mjs";

const [baseFile, headFile, author] = process.argv.slice(2);
const base = JSON.parse(readFileSync(baseFile, "utf8"));
const head = JSON.parse(readFileSync(headFile, "utf8"));
const out = [];
let failed = false;
const fail = (s) => {
  failed = true;
  out.push(`- ❌ ${s}`);
};

if (!Array.isArray(head)) fail("plugins.json must be a list");
const ids = new Set();
for (const e of head) {
  for (const p of entryProblems(e)) fail(`${e.id ?? "?"}: ${p}`);
  if (ids.has(e.id)) fail(`${e.id}: id used twice`);
  ids.add(e.id);
}
for (const e of base) if (!head.some((x) => x.id === e.id)) out.push(`- ℹ️ ${e.id} removed`);

const changed = head.filter((e) => JSON.stringify(e) !== JSON.stringify(base.find((x) => x.id === e.id)));
for (const e of changed) {
  const isNew = !base.some((x) => x.id === e.id);
  const owner = e.repo.split("/")[0];
  if (isNew && owner.toLowerCase() !== author.toLowerCase() && owner !== "Kero-Agent") fail(`${e.id}: a new plugin must be submitted by the owner of ${e.repo}`);
  try {
    const info = await inspectRelease(e);
    for (const p of info.problems) fail(`${e.id}: ${p}`);
    const m = info.manifest;
    out.push(`- ${isNew ? "🆕" : "✏️"} **${e.id}** ${info.version} (${e.kind}) — permissions: ${(m.permissions ?? []).join(", ") || "none"}${(m.network ?? []).length ? `; network: ${m.network.join(", ")}` : ""}; ${(info.size / 1024).toFixed(0)} KB; sha256 ${info.sha256.slice(0, 12)}…`);
    if (e.kind === "code" && isNew) out.push(`  - 👀 A maintainer reviews new code plugins before merging (permissions and hosts above).`);
  } catch (err) {
    fail(`${e.id}: ${err.message}`);
  }
}

const report = `### Plugin check\n\n${out.join("\n") || "Nothing changed."}\n`;
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
process.exit(failed ? 1 : 0);
