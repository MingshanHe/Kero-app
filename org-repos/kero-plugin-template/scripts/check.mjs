// Checks before a release (also run by the release workflow and the plugin directory):
// the manifest, what the built code uses, and the size. Exit code 1 when something is wrong.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const problems = [];
const warn = [];
const m = JSON.parse(readFileSync("kero-plugin.json", "utf8"));
const PERMS = ["storage", "read:projects", "write:projects", "read:library", "write:library", "read:calendar", "read:journal", "ai", "network", "pet"];

if (!/^[a-z][a-z0-9-]{1,49}$/.test(m.id ?? "")) problems.push("id: lowercase letters, digits and -, starting with a letter");
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(m.version ?? "")) problems.push("version must look like 1.0.0");
if (!["code", "theme", "pet-pack", "template"].includes(m.kind)) problems.push("kind must be code, theme, pet-pack or template");
if (!m.name) problems.push("name is missing");
for (const p of m.permissions ?? []) if (!PERMS.includes(p)) problems.push(`unknown permission: ${p}`);
for (const h of m.network ?? []) if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(h)) problems.push(`network: "${h}" must be a plain host name`);
if ((m.network ?? []).length && !(m.permissions ?? []).includes("network")) problems.push(`network hosts need the "network" permission`);
if (m.repo && !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(m.repo)) problems.push("repo must be owner/name");

const files = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)])) : []);
const dist = files("dist");
if (!dist.length) problems.push("dist/ is empty: run npm run build first");
let size = 0;
for (const f of dist) size += statSync(f).size;
if (size > 20 * 1024 * 1024) problems.push(`dist/ is ${(size / 1048576).toFixed(1)} MB (the limit is 20 MB)`);

// What the sandbox doesn't allow (it would fail at run time anyway).
const FORBIDDEN = [
  [/\bfetch\s*\(/, "fetch() — use kero.net.fetch"],
  [/\bXMLHttpRequest\b/, "XMLHttpRequest — use kero.net.fetch"],
  [/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/, "browser storage — use kero.storage"],
  [/\beval\s*\(|\bnew\s+Function\s*\(/, "eval / new Function"],
  [/\bwindow\.open\s*\(|\balert\s*\(|\bconfirm\s*\(/, "window.open / alert / confirm — use kero.ui"],
  [/\bimportScripts\b|<script[^>]+src=/i, "loading scripts from files or the web"],
  [/\blocation\s*\.\s*(href\s*=|assign|replace|reload)|\blocation\s*=|http-equiv\s*=\s*["']?refresh/i, "navigating the frame (Kero stops a plugin that leaves its page)"],
];
for (const f of dist.filter((x) => /\.(js|html)$/.test(x))) {
  const code = readFileSync(f, "utf8").replace(/kero\.net\.fetch|kero\.ui\.confirm/g, "");
  for (const [re, what] of FORBIDDEN) if (re.test(code)) problems.push(`${f}: ${what}`);
}
const scripts = [m.main, ...(m.contributes?.views ?? []).map((v) => v.entry), ...(m.contributes?.todayCards ?? []).map((c) => c.entry)].filter(Boolean);
for (const s of scripts) if (!existsSync(join("dist", s))) problems.push(`${s} is in kero-plugin.json but not in dist/`);
if ((m.contributes?.commands ?? []).length && !m.main) problems.push("commands need a main script");
if (!existsSync("README.md")) warn.push("README.md is missing");
else if ((m.permissions ?? []).length && !/permission|权限/i.test(readFileSync("README.md", "utf8"))) warn.push("README.md should say why each permission is needed");

for (const w of warn) console.warn(`⚠ ${w}`);
if (problems.length) {
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}
console.log(`✓ ${m.id} ${m.version}: manifest ok, ${dist.length} files, ${(size / 1024).toFixed(0)} KB`);
