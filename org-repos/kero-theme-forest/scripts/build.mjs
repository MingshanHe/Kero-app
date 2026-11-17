// Builds the plugin into dist/: main.js, views/*.js and a copy of kero-plugin.json (and any
// theme / pack / template files listed in it). `--watch` rebuilds on every change, and Kero
// (Settings → Plugins → Development) reloads the plugin by itself.
import * as esbuild from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const watch = process.argv.includes("--watch");
const manifest = JSON.parse(readFileSync("kero-plugin.json", "utf8"));

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });

// Every script the manifest names: main, views, today cards.
const entries = {};
const add = (out) => {
  if (!out || !out.endsWith(".js")) return;
  const src = join("src", out.replace(/\.js$/, ".ts"));
  if (!existsSync(src)) throw new Error(`${out} is in kero-plugin.json but ${src} doesn't exist`);
  entries[out.replace(/\.js$/, "")] = src;
};
add(manifest.main);
for (const v of manifest.contributes?.views ?? []) add(v.entry);
for (const c of manifest.contributes?.todayCards ?? []) add(c.entry);

// Files that are copied as they are (themes, pet packs, templates, html pages, assets).
const copyStatic = () => {
  writeFileSync("dist/kero-plugin.json", JSON.stringify({ ...manifest, $schema: undefined }, null, 2));
  for (const dir of ["static"]) if (existsSync(dir)) cpSync(dir, "dist", { recursive: true });
};

const options = {
  entryPoints: entries,
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "es2020",
  charset: "utf8",
  legalComments: "none",
  logLevel: "info",
  plugins: [{ name: "static", setup: (b) => b.onEnd(copyStatic) }],
};

if (!Object.keys(entries).length) {
  // A content pack (theme, pets, templates): nothing to bundle.
  copyStatic();
  console.log("Copied kero-plugin.json and static/ into dist/");
  if (watch) console.log("(content packs: run npm run build again after a change)");
} else if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log("Watching… (Kero reloads the plugin when dist/ changes)");
} else {
  await esbuild.build({ ...options, minify: false });
  copyStatic();
  const list = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(join(d, e.name)) : [join(d, e.name)]));
  console.log("Built:", list("dist").join(", "));
}
