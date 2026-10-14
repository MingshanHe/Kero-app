# Kero — 科研管理桌面应用 · 方案

> 版本：v0.3 · 2026-10-11（v0.1 – v0.3 已完成）

## 1. 定位

Kero 是一个个人的"科研驾驶舱"桌面应用（macOS + Windows）。它把文献、日报、Gmail、Google 日历、项目和投稿放在同一个地方，后面再加上能读取这些数据的 AI 助理。

## 2. 技术选型

| 层 | 选择 | 理由 |
|---|---|---|
| 应用框架 | **Tauri 2** | 用系统自带的 WebView（macOS 是 WKWebView，Windows 是 WebView2），比 Electron 轻快；一套代码同时出 Mac 和 Win 版 |
| 前端 | React + TypeScript + Vite | 生态里有最成熟的编辑器、PDF 和邮件渲染方案 |
| 后端 | Rust（Tauri commands） | 负责文件读写、文件夹监听、SQLite、OAuth、系统钥匙串 |
| 编辑器 | TipTap（ProseMirror），存储为 Markdown | 编辑体验像 OneNote，文件仍是标准 Markdown |
| PDF | PDF.js | 应用内阅读、高亮、批注 |
| 本地数据库 | SQLite（rusqlite），每台电脑一份 | 只做索引和缓存，可以随时重建 |
| 凭证 | 系统钥匙串（macOS Keychain / Windows Credential Manager） | Google token 不落地成明文 |
| 构建发布 | GitHub Actions | 自动构建 .dmg 和 .msi / .exe |

## 3. 数据与同步设计

**原则：文件是正本，数据库是索引。**

- 用户在设置里选择一个**数据文件夹**，可以放在 Dropbox、OneDrive、Google Drive 等网盘里，由网盘负责在两台电脑之间同步。
- 需要同步的内容**全部以普通文件存放**在数据文件夹中，一个条目一个文件，尽量减少冲突。
- 每台电脑在本地应用目录里各自维护一个 `index.db`（SQLite），**不放在网盘上**。启动时扫描数据文件夹，运行时监听文件变化，增量更新索引。
- Gmail 和日历的缓存、Google 登录凭证只存在本地，每台电脑登录一次即可。
- 发现网盘生成的冲突副本时（文件名含 "conflicted copy"、"-conflict-" 等），提示用户合并。
- 不推荐 iCloud：Windows 端不稳定，而且"优化存储"会让 PDF 变成占位文件。

```
Kero-Data/                         ← 用户选择，放在网盘中
├── journal/YYYY/MM/YYYY-MM-DD.md  ← 日报
├── weekly/YYYY/YYYY-Www.md        ← 周报
├── templates/daily.md             ← 日报模板（可自定义）
├── library/<paperId>/             ← 文献（v0.2）
│   ├── paper.pdf
│   ├── meta.json
│   ├── annotations.json
│   └── notes.md
├── projects/<project>/cards/*.md  ← 看板（v0.3）
├── submissions/*.md               ← 投稿追踪（v0.3）
└── .kero/settings.json            ← 同步的设置（标签、分类等）

<本地应用目录>/                    ← 不同步
├── config.json                    ← 数据文件夹路径、窗口状态
└── index.db                       ← SQLite 索引 / 缓存
```

## 4. 功能模块

### 4.1 日报 / 周报（v0.1）
- 左侧迷你日历导航，有日报的日期带标记；点某一天就打开当天日报，没有则按模板新建。
- 块编辑器：标题、列表、待办、表格、代码、引用、图片，自动保存为 Markdown。
- 周报视图：汇总本周日报，写在单独的周报文件里（后续由 AI 起草）。
- 侧边显示当天的 Google 日历日程。
- 全文搜索日报内容（SQLite FTS5）。

### 4.2 Google 多账号 + 日历（v0.1）
- 多个 Google 账号分别 OAuth 登录：桌面 loopback 加 PKCE，token 存入系统钥匙串。
- 一次授权就包含日历权限，Gmail 权限在 v0.3 时追加。
- 月视图和周视图，多个账号的多个日历按颜色叠加显示，可以单独开关。
- 需要用户在 Google Cloud Console 创建一个"桌面应用"类型的 OAuth Client（见 README）。

### 4.3 文献库（v0.2）
- 拖入 PDF；通过 DOI / arXiv 自动补全元数据（Crossref / arXiv API）。
- 内置 PDF 阅读器：高亮、批注、框选；笔记和高亮双向跳转。
- 文件夹、标签、智能分组；导出 BibTeX。
- 可选：从 Zotero 导入。

### 4.4 Gmail（v0.3）
- 多账号统一收件箱，可按账号筛选；阅读、回复、归档。
- 邮件可以转成任务，或关联到项目、投稿。

### 4.5 项目 / 实验看板（v0.3）
- 按项目划分看板；每个项目页面汇集文献、日报、任务和邮件。

### 4.6 论文投稿追踪（v0.3）
- 状态：写作 → 投稿 → 审稿中 → 大修/小修 → 接收/拒稿。
- 记录投稿期刊、投稿号、各版本文件、审稿意见和逐条回复的进度；截止日期同步到日历。

### 4.7 AI 助理（v0.4）
- 内置：填入 OpenAI API Key，可以起草日报和周报、对文献提问、从邮件中提取待办、生成每日晨报。
- （v0.7.1 起已移除）Kero 曾提供 MCP Server（`Kero --mcp`，stdio），可接入 Claude Desktop、Codex CLI 等；ChatGPT / dots 需要远程 HTTPS MCP，后续可考虑提供网关。

### 4.8 GitHub 同步与 dots 接入（v0.5）
- 数据文件夹与 GitHub 私有仓库双向同步（Git Data API，三方比较：本地 / GitHub / 上次同步的版本），冲突时保留两份，删除进回收站；自动定时 + 修改后同步。
- 登录：OAuth App Device Flow 或 Fine-grained token（只授权一个仓库）；令牌在系统钥匙串。
- （v0.7.1 起已移除）dots 接入两条路：① Kero 本机的 Streamable HTTP MCP（加隧道 → ChatGPT 开发者模式连接器）；② ChatGPT 的 GitHub 插件直接读仓库，仓库内附 AGENTS.md 说明数据结构。

### 4.9 文献收藏夹改进与桌面总览（v0.6）
- 文献：多选、批量操作、拖到收藏夹、右键菜单、在收藏夹内添加 / 导入论文（后端批量修改，仍是每篇论文一个 meta.json）。
- 桌面总览：第二个窗口（widget.html），透明 + 系统毛玻璃（macOS Popover / Windows Acrylic 或 Mica），macOS 放到桌面图标层（NSWindow level），Windows 置底；12 列网格面板，编辑模式下拖动 / 调大小 / 折叠；菜单栏 / 托盘常驻。
- 后续（v0.6c / d）：收藏夹面板与拖入 PDF、文献收件箱（下载文件夹）、AI 晨报面板、全局快捷键（显示 / 隐藏、快速搜索、快速记录）、Windows Win+D 后自动恢复、开机启动。

## 5. 里程碑

| 版本 | 内容 |
|---|---|
| **v0.1** ✅ | 应用框架、数据文件夹选择与同步监听、本地索引、日报和周报、Google 多账号登录、日历视图、CI 构建 |
| **v0.2** ✅ | 文献库（导入、DOI/arXiv 识别、阅读、高亮批注、笔记、收藏夹/标签/状态、BibTeX）；设置分类；中/英/日三语；五种主题与强调色；模板编辑 |
| **v0.3** ✅ | Gmail 统一收件箱（阅读、回复、归档、附件、转任务）、项目看板（拖拽、截止日期、关联文献）、投稿追踪（时间线、审稿意见回复、附件） |
| **v0.4** ✅ | AI 助理（流式对话 + Kero 工具调用）、「今天」晨报页、日报/周报/邮件一键起草与提取待办、阅读器内论文问答、MCP Server（stdio） |
| **v0.5** ✅ | GitHub 同步（代替网盘，自动备份与历史）、远程 MCP 接口（ChatGPT / dots）、AGENTS.md |
| **v0.6** ✅ | 文献收藏夹：多选 / 拖放 / 右键 / 批量；桌面总览：半透明桌面层窗口、可编辑网格面板、托盘常驻 |
| **v0.12** ✅ | 修复投稿时间线、Google 测试用户说明；项目会议记录、课程、地点地图（OpenStreetMap）、论文图谱（引用 / 共同作者 / 收藏夹）、投稿排行榜（RoboAtlas）、日报周报导出 PDF、表格行列 / 图片缩放 / LaTeX 公式、可拖动收起的侧栏、韩语、只同步到私有仓库（详见项目文档 Kero-v0.12-PLAN） |
| **v0.11** ✅ | 报销管理：实验耗材购买记录（明细、项目、经费、我垫付 / 公费）、每笔所需报销材料清单与附件、进度（未提交 → 已提交 → 已审批 → 已到账，被退回 / 自费）、待报销 / 总花费 / 已到账 / 自费 / 公费汇总与分布、批量提交与报销单号、CSV 导出、从邮件创建 |
| **v0.10** ✅ | 项目连接 GitHub 仓库（代码标签页、提交 / Issue / PR / 发布 / README、实验代码版本）、日历纪念日 emoji 与周年提醒、邮件缓存、新邮件桌面通知、邮件分组（显示 / 折叠 / 隐藏、学术识别、自定义规则、按发件人归类）；移除账号系统 |
| **v0.9** ✅ | 知识图谱（Obsidian 式全局 / 局部图谱、筛选、上色、力参数、回放）、未链接提及；0.8.1：计时器修复、笔记插入图片 / 媒体 / 附件、拖放文件、系统代理（手机 App 和账号登录已取消，仍是一个许可证一台电脑） |
| **v0.8** ✅ | 研究工作台：项目笔记本（页面树、图片、@ 文献 / 高亮、[[ 链接与反向链接、/ 命令、页面 AI）、实验记录本与对比、灵感收集（全局快捷键）、专注计时（内置声音 + 本地音乐）、新论文追踪（arXiv / Semantic Scholar）、文献关系图、研究回顾（详见项目文档 Kero-v0.8-PLAN） |
| **v0.7.1** ✅ | 多 Google 账号修复（按账号记住 OAuth 客户端、状态检查与重新登录、组织内部客户端）、崩溃追踪与诊断报告、Windows 中文字体、移除全部 MCP（远程接口、`kero --mcp`、AGENTS.md），只保留 App 内 AI 助理、自建内测许可证服务器（docs/BETA.md） |
| **v0.7** ✅ | 许可证（3 台设备、3 天试用、Pro 功能）、macOS 通用版、Release 流程、三语官网、销售方案（docs/SALES.md）、隐私政策、应用内免费更新与通知、应用内反馈 / 问题报告 |
| v0.6c | 收藏夹面板、文献收件箱、AI 晨报面板、全局快捷键 |
| v0.6d | Windows Win+D 恢复、开机启动、多显示器布局 |

## 6. 已知风险

- **Gmail 受限权限**：个人使用不需要 Google 审核，但 OAuth 同意屏幕必须设为"生产"状态，否则 refresh token 7 天就会过期；登录时会出现"未验证应用"提示。
- **学校的 Google Workspace** 可能禁止未验证应用，需要实际测试。
- **OpenAI dots**（2026-09 发布，Pro / Business Premium）没有开放 API，只能通过 ChatGPT 插件（自定义 MCP 需公网 HTTPS）访问 Kero；Kero 内置助理无法反过来调用 dots。
- **GitHub 同步**：仓库体积建议控制在几 GB 内；GitHub 对写入请求有速率限制，大量 PDF 首次上传需分批。
- **两台电脑同时离线编辑同一文件**会产生冲突副本，由应用检测并提示。
