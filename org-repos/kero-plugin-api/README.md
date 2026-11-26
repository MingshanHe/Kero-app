# Kero plugin API · Kero 插件接口

Everything about making plugins for [Kero](https://kero-agent.github.io/Kero-app/), the desktop
research workbench. 为 Kero 做插件需要的一切。

| | |
|---|---|
| [GUIDE.md](GUIDE.md) | How plugins run (the sandbox), the manifest, permissions, content packs, the `.keropet` format, the release checklist. 沙盒、清单、权限、内容包、宠物格式、发布前检查清单。 |
| [kero.d.ts](kero.d.ts) | The API, version 1 (Kero 1.1+). 接口第 1 版。 |
| [kero-plugin.schema.json](kero-plugin.schema.json) | JSON Schema of `kero-plugin.json` (add `"$schema": "https://kero-agent.github.io/kero-plugin-api/kero-plugin.schema.json"` to get completion in editors). |
| [PROMPTS.md](PROMPTS.md) | Prompts to give Claude Code or Codex. 给 AI 的提示词。 |
| [kero-plugin-template](https://github.com/Kero-Agent/kero-plugin-template) | Start here: **Use this template**. 从这里开始。 |
| [kero-plugins](https://github.com/Kero-Agent/kero-plugins) | The directory Kero shows; submit your plugin there. 插件目录，在这里提交。 |

## In ten steps · 十步做一个插件

0. GitHub account, Node.js 20+, Kero 1.1+, Claude Code or Codex.
1. Create a repository from the template, named `kero-<name>`.
2. `git clone` it, `npm install`.
3. Open it in Claude Code (`claude`) or Codex (`codex`), paste a prompt from PROMPTS.md — or let
   Kero fill one in: Settings → Plugins → Development → **Make a plugin**.
4. `npm run dev`; in Kero: Settings → Plugins → Development → **Load folder**.
5. Test everything (dark mode, Chinese/English, offline, no AI); paste problems and the plugin's
   Log to the AI.
6. `npm run build && npm run check`, and prompt D (the checklist).
7. Write the README: what it does, a screenshot, why each permission.
8. Raise the version, `git tag v0.1.0 && git push --tags` — a release with `plugin.zip` appears.
9. Open a pull request on `Kero-Agent/kero-plugins` adding one entry to `plugins.json`.
10. Later: change, raise the version, tag again.

## Versions

- **API 1** — Kero 1.1.0: commands, pages, Today cards, settings and secrets, storage, events,
  projects / tasks / experiments, library, calendar, journal, AI, network, pet, bus; themes, pet
  packs, project templates.
