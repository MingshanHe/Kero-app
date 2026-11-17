# Building a Kero plugin — rules for AI coding agents

You are working on a plugin for **Kero**, a desktop research workbench (Tauri; journal, projects,
experiments, library, calendar, a desktop pet). Read this whole file, `kero.d.ts` and the
`examples/` folder before writing code. **Only use what `kero.d.ts` defines.** If something the
user wants isn't possible with this API, say so instead of inventing an API.

## How a plugin runs

- Every script runs inside a **sandboxed iframe** (`sandbox="allow-scripts"`, no same-origin) with
  this Content-Security-Policy: `default-src 'none'; script-src 'unsafe-inline'; style-src
  'unsafe-inline'; img-src data: blob:; connect-src 'none'`.
- So, inside a plugin, these **do not work** (and `npm run check` rejects them):
  `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`, `sessionStorage`, `indexedDB`, cookies,
  `window.open`, `alert`, `confirm`, `prompt`, `eval`, `new Function`, `<script src>`,
  `importScripts`, images or fonts from URLs, `window.parent` / `top` access.
- Never navigate the frame (`location.href = …`, `location.reload()`, `<meta http-equiv="refresh">`,
  clicking a link): Kero blocks it, removes the frame and stops the plugin. Links can't open pages
  either (no pop-ups): show the address as text for the user to copy.
- Use instead: `kero.net.fetch` (network), `kero.storage` (data), `kero.ui.toast` /
  `kero.ui.confirm` (messages), data: URLs or inline SVG (images).
- Each script is bundled into **one file** by `npm run build` (esbuild, IIFE). Don't rely on
  loading other files at run time.
- The global `kero` object is ready before your code runs. Every method returns a Promise and
  rejects with an `Error` when it isn't allowed or fails — always handle failures and show the
  user something readable (never leave a blank page).

## Files

```
kero-plugin.json        the manifest (copied into dist/ by the build)
src/main.ts             background script → dist/main.js (commands, events). No UI.
src/views/<name>.ts     pages and Today cards → dist/views/<name>.js. They render into <div id="app">.
static/                 copied into dist/ as is (theme.json, pack.json, *.keropet, templates)
kero.d.ts               the API (do not edit)
scripts/build.mjs       build (npm run build / npm run dev)
scripts/check.mjs       checks (npm run check)
```

Every path in the manifest is relative to `dist/`: `"main": "main.js"`, `"entry": "views/page.js"`.
The build turns `src/views/page.ts` into `dist/views/page.js`.

## The manifest (kero-plugin.json)

- `id`: lowercase letters, digits and `-`, starting with a letter (e.g. `github-activity`).
- `version`: `1.2.3`. Raise it for every release.
- `minKero`: the oldest Kero it works with (`1.1.0` for API version 1).
- `kind`: `code` | `theme` | `pet-pack` | `template`.
- `name`, `description`: a string, or `{ "zh": "…", "en": "…", "ja": "…", "ko": "…" }`.
  Provide at least `zh` and `en`.
- `permissions`: only what you use. `storage` is always given.
  - `read:projects` — projects, tasks, experiments. `write:projects` — create / change tasks.
  - `read:library` / `write:library` — papers.
  - `read:calendar` — events. `read:journal` — the user's journal (private; avoid if you can).
  - `ai` — `kero.ai.chat` with the user's own model and key (50 calls a day).
  - `network` — `kero.net.fetch`, and only to the hosts in `network`.
  - `pet` — `kero.pet.say` (a bubble from the desktop pet, at most every 5 minutes).
- `network`: exact host names, https on the default port only, no wildcards: `["api.github.com"]`.
  The user approves each host; a release that adds a host asks again before it runs.
- `contributes`:
  - `commands`: `{ id, title }` — shown in Ctrl / ⌘ + K. Register each one in the main script
    with `kero.commands.register(id, fn)`.
  - `views`: `{ id, title, entry }` — a page; the user can put it in the sidebar.
  - `todayCards`: `{ id, title, entry, height }` — a small card on the Today page.
  - `settings`: `{ key, type: string|number|boolean|select|secret, label, default, options }` —
    edited by the user in Settings → Plugins; read with `kero.settings.get(key)`.
    Tokens and passwords must be `secret` (kept in the system keychain), read with
    `kero.secrets.get(key)`. **Never hard-code tokens or keys.**
  - `projectTemplates`: `{ id, name, file }` (template plugins).

## Look and language

- Kero's colours are CSS variables already applied to `:root`: `--bg --panel --side --border
  --text --muted --hover --accent --accent-soft --accent-strong --error`. Use them — never fixed
  colours — so the plugin works in light and dark mode. `kero.onTheme(fn)` tells you when they
  change.
- A small stylesheet is loaded: `button` (`.primary`), `input`, `select`, `textarea`, `.card`,
  `.row`, `.list`, `.muted`, `.small`, `.tag`, `.error`, `table`.
- Use `kero.env.lang` (`zh` | `en` | `ja` | `ko`) and keep texts for at least Chinese and English.
- Escape anything you put into `innerHTML` (titles come from the user's data).

## Events

`kero.on(event, fn)`: `task.created`, `task.done` (`{ projectId, id, title }`), `paper.added`
(`{ id, title }`), `focus.end` (`{ minutes, label, projectId }`), `day.start` (`{ date }`),
`app.ready`. Usually in the main script. The details need the matching read permission: task
events need `read:projects`, `paper.added` needs `read:library` (without it the data is `{}`),
and `focus.end` without `read:projects` only has `minutes`.

## Content packs (no code)

- **Theme** (`kind: "theme"`): `static/theme.json` = `{ "light": { "--bg": "#…", … }, "dark": {
  … } }`. Allowed variables: `--bg --panel --side --border --border-strong --text --muted --hover
  --accent --warn-bg --warn-border --ok-bg --ok-border --error-bg --error-border --error --pdf-bg
  --radius`; values are colours or lengths. Optional `static/theme.css` may only change colours,
  radii and shadows: Kero keeps plain rules (`selector { property: value }`) whose properties are
  colours (`color`, `background`, `background-color`, `border-*-color`, `outline-color`, `fill`,
  `stroke`…), `border-radius`, `box-shadow` or the variables above, and drops everything else.
  A file with a backslash, `@` or `<` anywhere is ignored entirely; selectors can't use `[…]` or
  quotes. Text on backgrounds needs a contrast of at least 4.5:1 (secondary text 3:1).
- **Pet pack** (`kind: "pet-pack"`): `static/pack.json` = `{ "pets": [{ "file": "pets/otter.keropet",
  "name": { "zh": "…", "en": "…" }, "intro": { … }, "tags": ["…"] }] }` and one `.keropet` file
  per pet (format below). Pets must be **original**: no existing anime, game, film or brand
  characters or mascots, not even recoloured.
- **Template** (`kind: "template"`): `contributes.projectTemplates[].file` points to a JSON file
  `{ "description": "…", "columns": [{ "id": "todo", "name": "…", "kind": "plan" }, …], "cards":
  [{ "title": "…", "column": "todo", "labels": ["…"], "body": "…" }] }`. Column `kind` is `plan`,
  `doing` or `done`.

### The .keropet pixel format

```
<pixelpet>
name: a short species name
palette:
B #F2A65A body
H #F2A65A head
E #E08A3C ear-l
F #E08A3C ear-r
map:
................................   (exactly 32 lines of 32 characters; "." is empty)
…
eyes: 12 13, 18 13     (top-left pixel of each 2×3 eye: left, right)
mouth: 15 17           (the 4-pixel mouth starts at x-1)
</pixelpet>
```

Parts: `head`, `body`, `ear-l`, `ear-r`, `arm-l`, `arm-r`, `leg-l`, `leg-r`, `tail`, `wing-l`,
`wing-r` (each part its own letters, so it can move). Head and body are required. Cute and
chunky: a big round head (16–20 wide), small body, short legs, facing the viewer, symmetric. Feet
stand on row 30; row 31 stays empty. 2–6 flat colours; no outlines, shading, eyes or mouth in the
map (Kero adds them). Leave a 2×3 patch of head colour for each eye and room for the mouth.

## Before every release: checklist

Go through each point and say "pass" or "fail + why"; fix every fail.

1. `kero-plugin.json` is complete; `id` is lowercase and matches the repository (`kero-<id>`).
2. Only permissions that are used; `network` lists exact hosts.
3. No `eval`, `new Function`, remote scripts, or browser APIs the sandbox blocks (run `npm run check`).
4. No hard-coded keys or tokens; tokens are `secret` settings.
5. Works in light and dark mode (CSS variables only), and in Chinese and English.
6. Every failure (offline, permission missing, no AI configured, empty data) shows a readable message.
7. Anything from the user's data put into HTML is escaped.
8. `dist/` is under 20 MB.
9. README says what the plugin does, has a screenshot, and explains why each permission is needed.
10. It collects no data about the user and sends nothing anywhere except the hosts in `network`,
    and only what the feature needs.
11. Pets and images are original work.

## Commands

- `npm install` — once.
- `npm run dev` — build and rebuild on change. In Kero: Settings → Plugins → Development →
  Load folder → choose this folder. Kero reloads the plugin when `dist/` changes; its console
  output appears under "Log".
- `npm run build` then `npm run check` — must pass before a release.
- Release: raise `version`, commit, `git tag v<version> && git push --tags`. The workflow builds
  `plugin.zip` and attaches it to a GitHub release.
