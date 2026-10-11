<p align="center"><img src="src-tauri/icons/128x128@2x.png" width="96" alt="Kero"></p>

# Kero

个人科研管理桌面应用（macOS / Windows），基于 **Tauri 2 + React + TypeScript**。
日报 / 周报、Google 多账号日历，以及后续的文献库、Gmail、项目看板、投稿追踪和 AI 助理。

完整方案见 [docs/PLAN.md](docs/PLAN.md)。

## v0.4 新增

- **AI 助理**（`⌘J` / `Ctrl J` 随时打开侧栏）：兼容 OpenAI Chat Completions 接口，流式输出。助理可以调用 Kero 工具——全文搜索、读取日报/周报、查文献、查看板任务和投稿、新建任务、往今天的日报追加内容；在允许的情况下还能看 Google 日程和未读邮件。每次调用了哪些工具都会显示在回答上方。
- **「今天」晨报页**：汇总今天的日程、未读邮件、逾期/今日到期/进行中的任务、21 天内的投稿截止、在读文献、昨天日报里的计划；可一键让 AI 生成晨报（保存在 `.kero/briefs/`，两台电脑同步），也可在设置里开启「每天首次打开时自动生成」。
- **一键起草**：日报和周报页的「AI 起草」（周报会参考本周 7 天日报）；邮件的「AI 回复」和「提取待办」（勾选后直接建到看板）；阅读器里的「AI」标签页可以针对当前论文提问。
- **MCP Server**：`Kero --mcp` 以 stdio 方式提供同一套工具，可接入 Claude Desktop、Codex CLI 等支持 MCP 的客户端。

### 设置 AI

1. **设置 → AI 助理**：填入 API Key（保存在系统钥匙串，不会写进数据文件夹），默认接口 `https://api.openai.com/v1`、模型 `gpt-5-mini`，可点「获取模型列表」选择其他模型。
2. 也可以填任何兼容 OpenAI 的接口地址（如 Azure OpenAI、OpenRouter、本地 Ollama 的 `http://localhost:11434/v1`，此时 Key 随便填一个即可）。
3. 「允许读取日历和邮件」关闭后，AI 只能看到数据文件夹里的内容。

### 接入 MCP 客户端

**设置 → MCP** 页面会显示本机 Kero 可执行文件的完整路径，并给出可直接复制的配置：

- Claude Desktop：粘贴到 `claude_desktop_config.json` 的 `mcpServers`。
- Codex CLI：粘贴到 `~/.codex/config.toml`。

MCP 模式读取的是本机 Kero 的配置（数据文件夹、Google 账号），所以需要先在 Kero 里完成设置。ChatGPT（含 dots 等）目前只支持远程 HTTPS 形式的 MCP，本地 stdio 服务器无法直接接入，需要另行搭建隧道/网关。

## v0.3 新增

- **邮件**：多个 Gmail 账号统一收件箱（收件箱 / 未读 / 星标 / 已发送 / 所有邮件，支持 Gmail 搜索语法）；会话阅读（HTML 在沙盒中显示，默认屏蔽远程图片以防追踪，正确解码日文 ISO-2022-JP 等编码）；回复、回复全部、写邮件；归档、星标、已读/未读、移到垃圾箱；下载附件；一键把邮件转为看板任务。
  - 需要在 Google Cloud 项目中**启用 Gmail API**；之前只授权了日历的账号，在邮件页点「重新授权」即可。
- **项目看板**：每个项目一块看板，可自定义列，拖拽卡片排序；卡片是带 front matter 的 Markdown 文件，支持截止日期（可加到 Google 日历）、标签、关联文献、详细笔记。
- **投稿追踪**：写作 → 投稿 → 审稿中 → 大修/小修 → 接收/拒稿，状态变化自动记入时间线；投稿号、日期、截止倒计时（可加到日历）、合作者、关联文献和项目；逐条记录审稿意见与回复并显示进度；附加各版本稿件；投稿笔记。
- 看板卡片、项目和投稿都会被全局搜索索引。

## v0.2 新增

- **文献库**：拖入或导入 PDF，自动识别 DOI / arXiv 并从 Crossref / arXiv 补全标题、作者、期刊等信息；也可以只通过 DOI / arXiv 添加条目，之后再附加 PDF。
- **应用内阅读**：PDF 阅读器支持选中文字高亮（5 种颜色）、为高亮写批注、一键引用到阅读笔记；缩放与适合宽度。
- **分类管理**：收藏夹、标签、阅读状态（未读 / 在读 / 已读）、收藏、最近添加；按标题、作者、期刊、标签筛选。
- **BibTeX**：导出当前列表为 `.bib`，或复制单篇 BibTeX。
- **全局搜索**也能搜到文献标题、作者、摘要、高亮和批注。
- **设置分类**：通用（语言：简体中文 / English / 日本語，启动页）、外观（跟随系统 / 浅色 / 亮色 / 深色 / 暗色，强调色，编辑器字号）、模板（在应用内编辑日报 / 周报模板，带预览和恢复默认）、数据与同步、账号、关于。
- macOS 安装包改为 ad-hoc 签名。

## v0.1 功能

- **数据文件夹**：自选一个文件夹（建议放在 Dropbox / OneDrive / Google Drive 中），两台电脑选同一个文件夹即可同步。所有内容都是普通 Markdown 文件。
- **本地索引**：每台电脑各自在本地维护 SQLite 索引（全文搜索，支持中日英），不放进网盘，可随时重建。
- **同步感知**：监听数据文件夹，另一台电脑改动同步过来后几秒内自动刷新；检测网盘的“冲突副本”并提示合并。
- **日报**：日历导航（有记录的日期带圆点）、类 OneNote 的块编辑器（标题、列表、待办、表格、代码、引用），自动保存为 Markdown，支持自定义模板 `templates/daily.md`。
- **周报**：按 ISO 周管理，侧栏显示本周 7 天日报，一键汇总到周报。
- **搜索**：`⌘K` / `Ctrl K` 全文搜索日报和周报。
- **Google 日历**：多个 Google 账号，日历叠加显示（周视图 / 月视图），可开关单个日历、新建日程；日报侧栏显示当天日程。凭证保存在系统钥匙串。

## 安装（从 CI 构建）

每次推送到 `main`，GitHub Actions 会构建安装包：进入仓库 **Actions → Build → 最新一次运行 → Artifacts**，下载 `Kero-macOS`（.dmg）或 `Kero-Windows`（.msi / .exe）。

> 目前安装包只有 ad-hoc 签名，没有经过 Apple 公证，所以第一次打开需要手动放行：
>
> **macOS**
> 1. 下载的 `Kero-macOS.zip` 解压后双击 `.dmg`，把 **Kero** 拖进「应用程序」。
> 2. 打开「终端」，执行：`xattr -cr /Applications/Kero.app`（清除下载隔离标记，否则会提示“已损坏，无法打开”）。
> 3. 双击打开 Kero。如果仍提示“无法验证开发者”，到「系统设置 → 隐私与安全性」，在页面下方点击 **“仍要打开”**。
>
> **Windows**：SmartScreen 提示时点击“更多信息 → 仍要运行”。

## 本地开发

需要 Node.js 20+ 和 Rust（stable）。Windows 还需要 WebView2（Win10/11 通常自带）和 MSVC 构建工具。

```bash
npm install
npm run tauri dev      # 启动桌面应用（热更新）
npm run dev            # 仅在浏览器中预览界面（使用内置模拟数据）
npm run tauri build    # 打包安装程序
cd src-tauri && cargo test
```

## 连接 Google 日历

1. 打开 [Google Cloud Console](https://console.cloud.google.com/)，新建项目（如 “Kero”）。
2. 「API 和服务 → 库」中启用 **Google Calendar API**。
3. 「Google Auth Platform / OAuth 同意屏幕」：用户类型选 **外部**，填写应用名称和邮箱。
4. 「目标对象 / Audience」中点击 **发布应用**，切换到 *In production*（否则登录 7 天后失效）。
5. 「客户端 / 凭据」中创建 OAuth 客户端 ID，类型选 **桌面应用**。
6. 在 Kero「设置 → Google 账号」中填入客户端 ID 和密钥，点击“添加 Google 账号”。浏览器中出现“Google 尚未验证此应用”时选择「高级 → 继续」。

每个 Google 账号都可以单独添加；每台电脑需要各自登录一次（凭证不经过网盘同步）。

## 数据文件夹结构

```
Kero-Data/
├── journal/2026/10/2026-10-11.md   日报
├── weekly/2026/2026-W41.md         周报
├── templates/daily.md              日报模板（{{date}} {{weekday}}）
├── templates/weekly.md             周报模板（{{week}} {{start}} {{end}}）
├── library/<id>/                   文献：paper.pdf、meta.json、notes.md、annotations.json
├── library/collections.json        收藏夹
├── projects/<id>/project.json      项目（名称、列）
├── projects/<id>/cards/<id>.md     看板卡片（front matter + Markdown）
├── submissions/<id>.md             投稿记录
└── submissions/<id>/files/         投稿附件（各版本稿件、回复信）
└── .kero/                          Kero 元数据
```

## 代码结构

```
src/                    React 前端
  lib/api.ts            调用 Rust 后端（浏览器中自动切换为 mock）
  lib/useVaultDoc.ts    文档加载 / 自动保存 / 同步冲突处理
  components/           编辑器、迷你日历、侧边栏、搜索
  views/                日报、日历、文献库（library/）、设置、欢迎页
  i18n/                 界面文字：zh / en / ja
src-tauri/src/          Rust 后端
  vault.rs              数据文件夹布局、模板
  index.rs              SQLite + FTS5 索引
  watcher.rs            文件夹监听
  commands.rs           日报 / 周报 / 搜索 / 冲突命令
  google/               OAuth（loopback + PKCE）与 Calendar API
  library.rs            文献库：导入、元数据（Crossref / arXiv）、批注、笔记
  google/gmail.rs       Gmail：会话列表、阅读、发送、标签、附件
  records.rs            看板卡片 / 投稿（front matter Markdown）、项目、附件
```

## 路线图

- [x] v0.1 日报 / 周报、数据文件夹同步、Google 日历
- [x] v0.2 文献库：PDF 阅读、高亮批注、笔记、分类、BibTeX；多语言与主题；模板编辑
- [x] v0.3 Gmail 统一收件箱、项目看板、投稿追踪
- [ ] v0.4 AI 助理、每日晨报、MCP Server
