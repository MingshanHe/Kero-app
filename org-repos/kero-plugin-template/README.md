# Kero plugin template · Kero 插件模板

Start a plugin for [Kero](https://kero-agent.github.io/Kero-app/) here: click **Use this template**,
name the new repository `kero-<your-plugin>`, and follow the steps below.
在这里开始做一个 Kero 插件：点 **Use this template**，仓库名用 `kero-<插件名>`，然后按下面的步骤来。

## Steps · 步骤

1. **Prepare 准备** — a GitHub account, Node.js 20+, Kero 1.1+, and Claude Code or Codex.
2. **Clone 下载** — `git clone` your new repository, then `npm install`.
3. **Ask AI 让 AI 写** — open the folder in Claude Code (`claude`) or Codex (`codex`) and paste a
   prompt from [PROMPTS.md](PROMPTS.md). Kero's "Make a plugin" helper (Settings → Plugins →
   Development) fills one in for you.
4. **Load in Kero 在 Kero 里加载** — `npm run dev`, then in Kero: Settings → Plugins → Development
   → Load folder → this folder. It reloads by itself when you change the code.
5. **Test 测试** — every command and page, dark mode, Chinese and English, offline, no AI set up.
   Paste what goes wrong (and the plugin's Log in Settings) to the AI.
6. **Check 自查** — `npm run build && npm run check`, then prompt D in PROMPTS.md.
7. **README** — what it does, a screenshot, and why it needs each permission.
8. **Release 发布** — raise `version` in `kero-plugin.json`, then
   `git tag v0.1.0 && git push --tags`. GitHub Actions attaches `plugin.zip` to a release.
9. **Submit 提交到目录** — open a pull request on
   [Kero-Agent/kero-plugins](https://github.com/Kero-Agent/kero-plugins) adding one entry to
   `plugins.json`. After the checks pass and it's merged, it appears in Kero the next day.
10. **Update 更新** — change, raise `version`, tag again. The directory picks it up.

Until then, anyone can install it in Kero from its GitHub address (Settings → Plugins → Install
from GitHub); Kero marks it as "not in the directory".

## What's here

- `kero-plugin.json` — the manifest. `kero.d.ts` — the API. `AGENTS.md` / `CLAUDE.md` — the rules
  for AI agents (and humans): sandbox, permissions, formats, the release checklist.
- `src/` — the sample plugin (a command, a page and a Today card). `examples/` — a theme, a pet
  pack and a project template.

## Permissions · 权限

This sample asks for `read:projects` to count tasks per project.
这个示例需要 `read:projects`，用来统计每个项目的任务数。
