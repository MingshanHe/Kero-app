<p align="center"><img src="src-tauri/icons/128x128@2x.png" width="96" alt="Kero"></p>

# Kero

个人科研管理桌面应用（macOS / Windows），基于 **Tauri 2 + React + TypeScript**。
日报 / 周报、文献库、Google 日历与 Gmail、项目看板、投稿追踪、AI 助理，数据文件夹可通过 GitHub 在多台电脑间同步。

官网：**https://mingshanhe.github.io/Kero-app/** · 完整方案见 [docs/PLAN.md](docs/PLAN.md) · 销售方案见 [docs/SALES.md](docs/SALES.md)。

## v0.8 研究工作台

- **项目笔记本**（项目 → 笔记本）：OneNote 式页面树，子页面无限嵌套、拖动排序、图标、状态（想法 / 进行中 / 已验证 / 放弃）；粘贴或插入图片（自动压缩，存到 `projects/<id>/assets/`）；`@` 引用文献或某条高亮（`kero://paper/<id>#page=3&h=<高亮>`，点击跳到阅读器），`[[` 链接页面、日报、卡片和灵感，页脚显示子页面、引用的文献和反向链接；`/` 命令菜单；页面 AI（头脑风暴、展开、挑刺、相关文献、实验步骤）。旧的 `notes.md` 自动迁移成第一页。
- **实验记录本**：「实验」页面带目标、状态、日期、参数、数据、代码版本、结果、结论；项目 → 实验 标签页可筛选、排序、对比 2~3 个实验。
- **灵感**（侧栏）：全局快捷键 ⌘⇧I / Ctrl+Shift+I 或托盘菜单随时记录；按状态分栏（火花 / 思考中 / 验证中 / 已转为项目 / 搁置）；AI 展开、挑刺、查找已有工作；一键转为项目页面；「今天」页每天重温一个。
- **专注计时**（侧栏底部）：番茄钟绑定项目和目标；内置白 / 粉 / 棕噪音、雨声、海浪、咖啡馆（Web Audio 本地生成），或播放本地音乐文件夹；记录到 `focus/YYYY/MM.jsonl` 和当天日报；托盘 / 菜单栏倒计时；每周统计。
- **新论文追踪**（文献库 → 新论文）：订阅关键词、作者、arXiv 分类或「引用了库里某篇文献」，每天通过 arXiv 和 Semantic Scholar 检查一次，一键加入文献库。
- **文献关系图**（文献库 → 关系图）：获取库里文献的参考文献（缓存在本机），画出引用网络，列出被多篇文献共同引用、但还没读的关键论文。
- **研究回顾**（日报 → 回顾）：按月 / 年统计、活跃度热力图、时间线，AI 生成回顾保存到 `reviews/YYYY-MM.md`；月底「今天」页提醒。

## v0.7.1 修复与调整

- **研究项目**：每个项目分成「概览 / 看板 / 文献 / 思路」四页。概览写研究方向和关键词，显示进度、即将到期的任务、文献阅读情况，并按关键词找出相关的过去研究（日报、周报、文献笔记、其他项目）；文献页管理项目关联的文献（包括卡片里关联的）；思路页是项目的研究笔记本（`projects/<id>/notes.md`，可被搜索），可以让 AI 结合项目进度、关联文献、你的笔记和过去的研究做头脑风暴或「联系过去的研究」，结果一键追加到笔记。
- **不再卡住**：50 个读写文件、搜索、钥匙串的操作移出界面线程；Windows 桌面总览改用 Mica 效果（Acrylic 拖动时会卡死）。
- **只能用许可证**：所有构建都必须输入内测许可证才能使用，没有试用。
- **多个 Google 账号**：每个账号记住自己登录时用的 OAuth 客户端（Google 的登录凭证只对签发它的客户端有效），更换默认客户端不会再让已登录的账号失效；设置 → 账号 会逐个检查账号状态（正常 / 需要重新登录 / 缺少权限 / 被组织禁止），并给出原因和「重新登录」按钮；学校、公司账号可以单独使用组织内部的 OAuth 客户端。
- **崩溃追踪**：日志和崩溃信息保存在本机日志文件夹（不含笔记、邮件、对话内容）；Kero 意外退出后，下次启动会显示追踪编号，可一键生成带诊断信息的问题报告。设置 → 关于 → 诊断 可打开日志文件夹或复制诊断报告。页面出错时只影响当前页面，不再整窗空白。
- **Windows 中文字体**：按界面语言选择字体（中文用微软雅黑，日文用 Yu Gothic），不再用日文字形显示中文。
- **只保留 App 内的 AI 助理**（通过 API Key 接入）：移除了全部 MCP 功能——ChatGPT / OpenAI dots 的远程接口、`kero --mcp` 本地服务、AGENTS.md 和 MCP 设置页；修复流式输出时中文偶尔乱码。

## v0.7 新增

- **许可证**（设置 → 许可证）：一个许可证可在 3 台电脑上激活，新安装 3 天全功能试用；试用结束后核心功能继续可用，AI 助理、GitHub 同步、桌面总览、远程 MCP 需要许可证。通过 Lemon Squeezy 销售，付款后许可证自动发到买家邮箱。没有配置商店信息的构建不检查许可证。详见 [docs/SALES.md](docs/SALES.md)。
- **发布**：macOS 改为通用版本（Apple 芯片 + Intel）。在 Actions → Build → Run workflow 中填写 `release_tag`（如 `v0.7.0`）即可构建并发布 GitHub Release。
- **免费更新**：Kero 启动后及每 6 小时检查官网的 `downloads/latest.json`（发布时自动生成，含 sha256 校验），有新版本时发系统通知并在侧栏/右下角提示；「立即更新」会下载、校验并替换安装（macOS 自动替换 Kero.app 并重启，Windows 启动安装程序）。设置 → 关于 可手动检查、关闭自动检查，也可以跳过某个版本。
- **反馈与问题报告**：侧栏底部「反馈与建议」，可选功能建议 / 报告问题 / 其他，附带可预览的系统信息（不含文件名和内容）。配置了 `KERO_FEEDBACK_URL`（Formspree、Web3Forms 等表单服务）时直接私下发送；否则打开预填内容的公开 GitHub Issue（`KERO_FEEDBACK_REPO`，默认 `MingshanHe/kero-feedback`，模板见 `docs/feedback-repo/`）。
- **隐私政策**：`site/privacy.html`（三语），官网页脚和 设置 → 关于 都有链接。
- **官网**：`site/` 下的静态网页（English / 中文 / 日本語），介绍全部功能，附各语言截图；可用 Actions → Website 发布到 GitHub Pages。

## v0.6 新增

- **文献收藏夹**：
  - 列表支持多选（⌘/Ctrl 点击、Shift 连选、⌘A 全选），选中后顶部出现批量操作栏（加入收藏夹、移出、收藏、阅读状态、复制 BibTeX、删除）。
  - 把选中的论文直接拖到左侧的收藏夹、「收藏」或阅读状态上。
  - 右键菜单；收藏夹列表会显示勾选状态（全部在 ✓ / 部分在 –），可以当场新建收藏夹并加入。
  - 空收藏夹里可以「添加论文」从文献库挑选；在收藏夹里导入的 PDF 会自动归入该收藏夹。
  - 详情面板的收藏夹改为标题下方的标签。删除收藏夹时会同时从论文中移除，论文本身保留。
- **桌面总览**（设置 → 桌面总览）：
  - 桌面上一块半透明（毛玻璃）的总览窗口，默认贴在桌面底层，所有窗口都会盖住它；也可以设为普通窗口或始终置顶。
  - 里面有今天日程、任务（可直接勾选完成）、投稿截止、日报速记（回车追加到今天的日报）、未读邮件、在读文献六种面板。
  - 点 ✎ 编辑布局：拖动、调大小、删除 / 添加面板；双击面板标题折叠成一行摘要；点条目会在主窗口中打开。
  - 开启后关闭主窗口时 Kero 留在菜单栏 / 托盘继续运行；菜单里可以显示 / 隐藏总览、编辑布局、立即同步、退出。
  - 位置、大小和布局保存在每台电脑上。

## v0.5 新增

- **GitHub 同步**（设置 → GitHub 同步）：整个数据文件夹与一个 GitHub 私有仓库双向同步，可以代替 Dropbox / OneDrive。
  - 启动时、修改后约 30 秒、以及每隔 5–60 分钟自动同步，侧栏底部显示同步状态，点一下立即同步。
  - 每次同步会先下载 GitHub 上的改动，再把本机改动作为一次提交上传，所以 GitHub 上留有完整的修改历史。
  - 两台电脑改了同一个文件时两份都保留：GitHub 的版本放在原位置，本机版本另存为「… (conflict 电脑名 时间).md」；日报的冲突副本可在日报页直接合并。被另一台电脑删除的文件会移到 `.kero/trash/`。
  - 不需要安装 git，数据文件夹里也不会出现 `.git`。同步记录保存在本机应用目录。
  - PDF 和投稿附件可选择是否同步（GitHub 单文件上限 100 MB；PDF 很多时首次上传会分批进行）。

### 设置 GitHub 同步

1. 在 GitHub 新建一个**私有**仓库（或在 Kero 里直接新建）。
2. 登录方式二选一：
   - **用 GitHub 登录**：在 [GitHub → Settings → Developer settings → OAuth Apps](https://github.com/settings/applications/new) 新建一个 OAuth App（名称 Kero，Homepage / Callback URL 填 `http://localhost`），创建后勾选 **Enable Device Flow**，把 Client ID 填到 Kero，点「用 GitHub 登录」，在浏览器里输入 Kero 显示的代码。
   - **访问令牌**：在 [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new) 新建令牌，只选择数据仓库，权限 **Contents: Read and write**，粘贴到 Kero。
3. 选择仓库，点「保存并同步」。
4. 第二台电脑：选一个**空的本地文件夹**作为数据文件夹，同样登录并选择同一个仓库，第一次同步会把所有内容下载下来。

> 建议数据文件夹不要同时放在网盘里，避免网盘和 GitHub 同时同步互相干扰。

## v0.4 新增

- **AI 助理**（`⌘J` / `Ctrl J` 随时打开侧栏）：兼容 OpenAI Chat Completions 接口，流式输出。助理可以调用 Kero 工具——全文搜索、读取日报/周报、查文献、查看板任务和投稿、新建任务、往今天的日报追加内容；在允许的情况下还能看 Google 日程和未读邮件。每次调用了哪些工具都会显示在回答上方。
- **「今天」晨报页**：汇总今天的日程、未读邮件、逾期/今日到期/进行中的任务、21 天内的投稿截止、在读文献、昨天日报里的计划；可一键让 AI 生成晨报（保存在 `.kero/briefs/`，两台电脑同步），也可在设置里开启「每天首次打开时自动生成」。
- **一键起草**：日报和周报页的「AI 起草」（周报会参考本周 7 天日报）；邮件的「AI 回复」和「提取待办」（勾选后直接建到看板）；阅读器里的「AI」标签页可以针对当前论文提问。

### 设置 AI

1. **设置 → AI 助理**：填入 API Key（保存在系统钥匙串，不会写进数据文件夹），默认接口 `https://api.openai.com/v1`、模型 `gpt-5-mini`，可点「获取模型列表」选择其他模型。
2. 也可以填任何兼容 OpenAI 的接口地址（如 Azure OpenAI、OpenRouter、本地 Ollama 的 `http://localhost:11434/v1`，此时 Key 随便填一个即可）。
3. 「允许读取日历和邮件」关闭后，AI 只能看到数据文件夹里的内容。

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
├── projects/<id>/pages/<id>.md     笔记本页面 / 实验记录（front matter + Markdown）
├── projects/<id>/assets/           笔记本里的图片
├── ideas/<id>.md, ideas/assets/    灵感
├── reviews/2026-10.md              研究回顾
├── focus/2026/10.jsonl             专注记录
├── feeds/                          新论文订阅和状态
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
- [ ] v0.4 AI 助理、每日晨报
