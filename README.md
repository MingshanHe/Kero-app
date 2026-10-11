<p align="center"><img src="src-tauri/icons/128x128@2x.png" width="96" alt="Kero"></p>

# Kero

个人科研管理桌面应用（macOS / Windows），基于 **Tauri 2 + React + TypeScript**。
日报 / 周报、Google 多账号日历，以及后续的文献库、Gmail、项目看板、投稿追踪和 AI 助理。

完整方案见 [docs/PLAN.md](docs/PLAN.md)。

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

> 目前安装包**未签名**。
> - macOS：首次打开如提示“已损坏”或“无法验证开发者”，把 Kero 拖进“应用程序”后在终端执行
>   `xattr -cr /Applications/Kero.app`，或在「系统设置 → 隐私与安全性」中点击“仍要打开”。
> - Windows：SmartScreen 提示时点击“更多信息 → 仍要运行”。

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
└── .kero/                          Kero 元数据
```

## 代码结构

```
src/                    React 前端
  lib/api.ts            调用 Rust 后端（浏览器中自动切换为 mock）
  lib/useVaultDoc.ts    文档加载 / 自动保存 / 同步冲突处理
  components/           编辑器、迷你日历、侧边栏、搜索
  views/                日报、日历、设置、欢迎页
src-tauri/src/          Rust 后端
  vault.rs              数据文件夹布局、模板
  index.rs              SQLite + FTS5 索引
  watcher.rs            文件夹监听
  commands.rs           日报 / 周报 / 搜索 / 冲突命令
  google/               OAuth（loopback + PKCE）与 Calendar API
```

## 路线图

- [x] v0.1 日报 / 周报、数据文件夹同步、Google 日历
- [ ] v0.2 文献库：PDF 阅读、高亮批注、笔记、分类、BibTeX
- [ ] v0.3 Gmail 统一收件箱、项目看板、投稿追踪
- [ ] v0.4 AI 助理、每日晨报、MCP Server
