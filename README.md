<p align="center"><img src="src-tauri/icons/128x128@2x.png" width="96" alt="Kero"></p>

# Kero

个人科研管理桌面应用（macOS / Windows），另有 iPhone 版；基于 **Tauri 2 + React + TypeScript**。
日报 / 周报、文献库、Google 日历与 Gmail、项目看板、研究故事线与答辩准备、会议记录、课程、投稿追踪、报销管理、AI 助理，数据文件夹可通过 GitHub、OneDrive 或 Dropbox 在多台电脑间同步。

官网：**https://mingshanhe.github.io/Kero-app/** · 完整方案见 [docs/PLAN.md](docs/PLAN.md) · 销售方案见 [docs/SALES.md](docs/SALES.md)。

## iPhone 版（内测）

见 [docs/IOS.md](docs/IOS.md)。今天的安排、Google 日历（含提醒）、待办和快速记录，工作台里有宠物、报销、文献、看板、专注、日报、灵感、论文雷达、投稿、课程、求职、邮件、助手、插件和自己的卡片；桌面小组件，跟随系统浅色 / 深色。

- **代码**：
  - 界面在 `src/mobile/`（入口 `mobile.html`）。
  - Rust 和桌面共用 `src-tauri/`：桌面专用部分用 `#[cfg(desktop)]` 关掉，iPhone 专用命令在 `mobile.rs`。
  - Xcode 工程由 `src-tauri/gen/apple/project.yml` 经 XcodeGen 生成。
  - Swift 部分：`KeroBridge.swift`（Kero 内登录窗口、小组件数据、安装到期时间）、`KeroWidget/`（WidgetKit 小组件）。
- **安装**：
  - 在 Mac 上：`./scripts/ios-install.sh`（免费 Apple ID 即可）。
  - 网页直接安装：登记过的 iPhone 在 Safari 里打开官网，输入许可证后点「安装到 iPhone」（Ad Hoc 签名，安装包在许可证服务器上）。
  - TestFlight：GitHub Actions 的 **iOS TestFlight** 工作流签名并上传（发布标签时自动运行），需要 Apple Developer Program 和仓库里的 App Store Connect API 密钥，见 [docs/IOS.md](docs/IOS.md#通过-testflight-安装需要-apple-developer-program)。
  - 内测用户：通过 AltStore Classic / SideStore 从网页安装。安装包放在内测许可证服务器，每个许可证有自己的源链接。
- **许可证**：一个内测许可证可以同时用在一台电脑和一台手机上。
- **第一次设置**：用 Google 登录（许可证登记的是这个邮箱时自动激活）→ 用 GitHub 登录（自动找到电脑用的数据仓库）→ 允许通知。内置的 GitHub 登录来自构建变量 `KERO_GITHUB_CLIENT_ID` / `KERO_GITHUB_CLIENT_SECRET`，见 [docs/IOS.md](docs/IOS.md#第一次设置)。

## v1.5 项目共享与报告、更丰富的手机版、桌面宠物小组件

- 方案和八个决定见 [docs/PLAN_1.5.md](docs/PLAN_1.5.md)。
- **项目「共享」**：`src/views/projects/ProjectShare.tsx`、`src/lib/drive.ts`，后端 `src-tauri/src/google/drive.rs`（权限是整个 Drive `https://www.googleapis.com/auth/drive`，常量 `DRIVE_SCOPE`；1.5.0 测试版 1 授权的 `drive.file` 仍可用，但只看得到通过 Kero 加的文件，界面会请它再授权一次；命令 `google_drive_grant`、`drive_*`）。文件夹记在 `project.json` 的 `drive` 字段。需要在 Google Cloud 启用 **Google Drive API**，并在同意屏幕的数据访问里加上 `https://www.googleapis.com/auth/drive`。
- **项目「报告」**：`src/views/projects/ProjectReport.tsx`、`src/lib/report.ts`、`src/lib/reportHtml.ts`，后端 `src-tauri/src/report.rs`。文件在 `projects/<id>/reports/`：`report.json`、`report.html`、`report-YYYY-MM-DD.html`。
- **手机「计划」**：`src/mobile/Plan.tsx` + `src/mobile/plan/`；**手机「今天」**：`src/mobile/Today.tsx` + `src/mobile/today/`（布局存在本机 `kero.m.today.v1`）。
- **小组件**：`src-tauri/gen/apple/KeroWidget/`（`KeroPetWidget.swift`、`KeroBoardWidget.swift`、`KeroActions.swift` 的 App Intents 按钮队列）；App 这边 `src/mobile/widget.ts`、`src/mobile/widgets/`、命令 `mobile_widget_actions`。`ios.yml` 会检查小组件里有没有 `Metadata.appintents`。
- **同步**：手机可以用 OneDrive（`src/mobile/OneDrive.tsx`）；同步引擎（`src-tauri/src/sync.rs`）加了空文件夹保护、删除上限（命令 `sync_resolve`）和覆盖前备份。内置 OneDrive 一键登录需要仓库变量 `KERO_ONEDRIVE_CLIENT_ID`。

## v1.4 全新的 iPhone 版

- 界面在 `src/mobile/`：外壳（`MobileApp.tsx`、`nav.tsx`、`kero.css`）加每个功能一个模块（`src/mobile/<名字>/index.tsx` 导出 `HubModule`，见 `modules.tsx`）。方案见 [docs/MOBILE_PLAN.md](docs/MOBILE_PLAN.md)。
- 模块：宠物、专注、日报、灵感、看板、报销、论文雷达、文献、投稿、课程、求职、邮件、助手、插件、我的卡片、搜索。手机上的排序和隐藏存在 `ui/mobile.json`，自己的卡片存在 `ui/mobile-cards.json`，都随数据文件夹同步。
- 后端：文献、邮件、雷达、插件、宠物活动等命令在 iPhone 上也注册；新增 `library_pdf_fetch`（只下载一篇 PDF）、`share_file` / `share_text`（系统分享面板）、`plugin_save_files`。
- 插件：manifest 新增 `"mobile": true`，`kero.platform` 可以是 `ios` / `android`。
- **Mobile preview** 工作流：`mobile-*` 分支每次推送做类型检查和网页构建，并把手机界面发布到 `ui-preview-mobile` 分支。

## v1.3.2 修复内置 Google 登录

- 1.3.1 的安装包里内置的 Google 客户端 ID 不是有效的客户端（仓库 secret 填错），登录时 Google 报 “The OAuth client was not found”。改正 secret 后重新出包。
- `scripts/google-client.rb` 检查 `KERO_GOOGLE_CLIENT_ID` / `KERO_GOOGLE_CLIENT_SECRET` 的格式，并向 Google 确认这个客户端存在、密钥正确（不打印值）。改了 secret 之后手动运行 **Google sign-in client** 工作流；每次构建也会跑一遍，有问题时给出警告。

## v1.3.1 用 Google 账号一键登录

- 带内置 Google 客户端的构建（构建变量 `KERO_GOOGLE_CLIENT_ID` / `KERO_GOOGLE_CLIENT_SECRET`）在 设置 → 账号 里直接「用 Google 登录」，不用自己建 OAuth 客户端；自己的客户端收进「高级」，填了就优先用。详见下面的[连接 Google 日历](#连接-google-日历)。
- `src-tauri/src/google/mod.rs`：`builtin_client`、`pick_client`（每个账号继续用它登录时的客户端）；`AppInfo` 新增 `googleBuiltin` / `googleOwnClient`。

## v1.3 科研总控台、每篇论文的 AI 总结、最新引用、图谱

- **总控台**（总看板的第一个标签，`src/views/board/CommandCenter.tsx`）：深色大屏，所有数字来自 `src/lib/dashboard.ts`（纯函数，可单独测试）：完成率、进行中、逾期与按时率、本周完成、专注、文献已读、研究节奏指数（按时完成 25%、专注达成 25%、逾期控制 20%、日志 15%、产出势头 15%，只算有数据的几项）、近 8 周产出、实验状态、项目健康、12 周热力图、截止倒计时、投稿管线、论文雷达、日志连续天数、今日日程和实时动态。每两分钟和数据变化时刷新；「大屏」= 专注模式 + 全屏。每日专注目标存在本机（`kero.cc`）。
- **论文雷达总结**：`sources.json` 新增 `sumAll`（默认开）、`sumLang`（`zh` / `en` / `ja` / `ko`，默认 `zh`）、`sumLen`（`line` / `para`）。打分之外的论文走 `aiSummarize`（`task: "summary"`，用打分模型，每批 20 篇，不计入每日打分上限）；论文的 `sl` 记录总结的语言。
- **学术主页「引用我的」**：`fetchCiting` 查你所有被引过的论文（最多 150 篇，每次 50 篇），返回过去 12 个月的引用文章，带 `mine`（引用了你的哪几篇）和 `self`（自引）；`citingSeen` 记录看过的。
- **图谱**：`src/lib/graphDraw.ts`（点阵背景、弧线、箭头、光泽、带底色的标签、标签避让、缓动缩放），`kgraph.ts` 的模拟加了碰撞力。

## v1.2 论文雷达

文献 →「论文雷达」（原来的「新论文」）：每天把各个来源的新论文合并去重，先在本机粗筛，再让 AI 按研究方向打分、写一句话总结和日报。

- **数据**（都在 `feeds/`，随同步；格式见 [docs/RADAR.md](docs/RADAR.md)）：
  - `profile.json`：方向，旧的订阅会迁移过来。
  - `sources.json`：来源和设置。
  - `days/YYYY-MM-DD.json`：每天的论文、分数和日报，保留 60 天，旧的由 `radar_prune` 删掉。
  - `marks.json`：👍 / 👎、稍后读、已加入。
  - `mine.json`：我的论文。
  - `radar.json`、`seen.json`、`claim.json`：内部状态。
  - `request.json`：助理或外部 agent 请求更新。
- **流程**（`src/lib/radar/run.ts`）：抓取（`fetch.ts`、`scholar.ts`）→ 去重 → 粗筛（`rank.ts`）→ AI 打分（`ai.ts`）→ 最终分 → 日报 → 保存。
  - **粗筛**：TF-IDF，或者配了向量模型时用 AI 向量；再加上关键词、作者、来源和反馈。每个方向留前 N 篇。
  - **AI 打分**：每批 12 篇，返回 JSON：每个方向的相关度、总结、理由、标签。
  - **最终分**：相关度 × 方向权重 + 关注作者加分，上限 10。
  - **日报**：每个方向一份，周一另有周报。
  - **什么时候跑**：`startScheduler` 在主窗口里每 10 分钟检查一次。arXiv 在公布（美东时间周日到周四 20:00）后 15 分钟抓，其他来源每 6 小时；看到 `request.json` 变了也立刻跑。两台电脑之间用 `claim.json` 认领。
- **后端**（`src-tauri/src/radar.rs`、`workbench.rs`）：
  - 抓取：`research_fetch` 新增 rss.arxiv.org 和 api.crossref.org，OpenAlex / S2 的 key 从钥匙串读取。
  - `research_feed`：读期刊 RSS，只限 https，不能是本机或局域网地址，最多 5 MB。
  - `research_post`：只用于 Semantic Scholar 推荐。
  - AI：`radar_ai` 按任务选模型（`radar::model_for`），可以用单独的服务。
  - 向量：`radar_embed` 调 OpenAI 兼容的 `/embeddings`，结果缓存在应用缓存目录。
  - `paper_fetch_arxiv_pdf`：加入文献库时下载 arXiv 的 PDF。
  - 助理工具：`radar_today`、`radar_search`、`radar_update`。
- **页面**（`src/views/library/radar/`）：
  - 今日：方向、日报、分组卡片、快捷键、导出 HTML / Markdown、插入日报。
  - 历史。
  - 方向：一段话生成、我的论文。
  - 设置：来源、排序、密钥、`RadarAiSettings`（也显示在 设置 → AI）。
- **预览**：`src/lib/radarMock.ts` 是一天虚构的 arXiv、期刊、RSS、Scholar 快讯邮件，以及按共同词打分的假 AI。

## v1.1 侧边栏与模块、插件、总看板与时间线、宠物朋友

- **侧边栏与模块**（`src/lib/modules.tsx`、`components/Sidebar.tsx`、`views/settings/ModulesSection.tsx`、`src-tauri/src/modules.rs`）：
  - 布局是「默认顺序 + 用户的条目」（模块、分组、分隔线、项目、链接、插件页面），存 `ui/sidebar.json`（随同步）或本机偏好 `sidebarLayout`。
  - 三级：隐藏（只是不显示）→ 关闭（`cfg.ui.modulesOff`，Rust 端邮件监视、宠物窗口等据此停止）→ 删除数据（先移到 `.kero/trash/module-<id>-<时间>/`，带 `meta.json`，保留 30 天，可恢复）。
  - Ctrl / ⌘ + K 的命令（`>` 前缀只看命令）。
- **插件**（`src/lib/plugins/`、`components/PluginFrame.tsx`、`views/settings/PluginsSection.tsx`、`src-tauri/src/plugins.rs`，接口 `plugin-api/kero.d.ts`）：
  - 内容包（主题：白名单变量 + 清理过的 CSS；宠物包：`.keropet`；项目模板）和代码插件。
  - 代码插件跑在 `sandbox="allow-scripts"` 的 srcdoc iframe 里，文档最前面是 CSP（不能联网、不能 eval）；`kero.*` 走 postMessage，宿主按 `event.source` 认插件，按清单权限和用户授权检查每个方法；启动时探测沙盒，探测失败就停用所有代码插件。看门狗 + 安全模式（localStorage `kero.plugins.booting`）。
  - Rust：zip 安装（大小、文件数、路径检查，爬出目录的路径直接拒绝，sha256）、`plugins/installed.json`、插件存储、按清单域名代发的 HTTPS 请求、钥匙串里的密钥、开发文件夹热重载、目录 `index.json`（GitHub，连不上用 jsDelivr）、从 GitHub Release 安装。
  - Kero-Agent 组织的仓库内容在 `org-repos/`（插件目录及其 Actions、模板、文档、官方示例、宠物广场）。
- **总看板与时间线**（`src/lib/plan.ts`、`views/board/`）：任务 `start` / `doneAt`、实验 `date` / `end`、列的 `kind`；Rust `overview()` 一次读出所有未归档项目（不读正文），`record_patch` 改 front matter 字段。日期一律是本地日期字符串，测试覆盖东京、纽约、柏林。
- **宠物朋友**（`src-tauri/src/social.rs`、`src/lib/social/`、`views/pet/Friends.tsx`、`src/pet/useGuest.ts`）：
  - 登录：Kero 的 GitHub App（只装在 `Kero-Agent/pet-plaza`，Issues 读写），设备码登录；token 存钥匙串，到期自动刷新。Rust 只代发 `/repos/Kero-Agent/pet-plaza/…` 和 `/user` 的请求。App 的 Client ID 可以写在 `social.rs` 的 `CLIENT_ID`；没写时从 pet-plaza 的 `app.json` 读（缓存，最多 10 分钟问一次），这样建好 App 不用再发版；设置 `socialClientId` 可以覆盖。
  - 家 = pet-plaza 里标题为 `home: <用户名>` 的 issue，正文末尾的 `<!-- kero-card v1 … -->` 是名片 JSON（逐字段检查）。留言 = 对方家里的评论，`<!-- kero-msg kero1:<发送者公钥>:<密文> -->`，crypto_box（X25519 + XSalsa20-Poly1305）；密钥在 `social/identity.json`（`data_read` 读不到）。收到时核对：评论作者 = 密文里的发送者，密文的公钥 = 作者自己名片上的公钥。
  - 每 3 分钟读一次自己家的新评论（`since` + ETag），每 15 分钟看一次朋友的名片（专注时每 2 分钟），名片有变化最多每 10 分钟更新一次（专注时 5 分钟心跳）。
  - 本地数据 `social/`：`me.json`、`friends.json`、`log.json`（亲密度、每日上限、徽章都从这里算）、`inbox.json`、`visitors.json`。礼物、活动、一起自习的奖励记在宠物的奖励账本里（`gift:` / `event:` / `cofocus:`），多台电脑不会重复领。
  - 广场的 `homes.json` / `featured.json` / `events.json` / `blocklist.json` 由 `social_plaza_file` 读（GitHub，连不上用 jsDelivr），缓存一小时。
  - 传输层是 `SocialTransport` 接口（`transport.ts`），以后可以换成自己的服务器。预览里是 `socialMock.ts` 的假广场。
- **小窝**（`src/lib/pet/room.ts`、`views/pet/Room.tsx`）：12 件像素家具，各有固定位置，宠物站在中间；`PetState.room`。

## v1.0 桌面宠物、学术主页、编辑区缩放、文字颜色、AI 设置

- **宠物引擎**（`src/lib/pet/engine.ts`，纯函数）：
  - 状态按 10 分钟一步推算（离线也算），QQ 宠物的速率；生病 / 死亡 / 复活、打工 / 上课 / 寄养、研究奖励（每天 200 币上限）。
  - 蛋：`pattern`、`seed`、`boost`。`HATCH_MS` 72 小时；摸摸每天最多提前 2 小时，研究活动最多提前 48 小时。孵化时 `speciesFor(seed)` 决定物种。
  - 阶段：Lv < 4 幼年期，< 20 成长期，之后成熟期。
- **像素画**（`src/lib/pet/pixel.ts`）：
  - 32×32 网格，每像素 6 个单位。形状按部件栅格化，每个部件单独描边、加阴影，再盖上表情（眼睛 / 嘴的各状态、腮红）。
  - 输出 rig SVG（`data-pixel="1"`）。装扮和道具也是像素画（装扮直接画进 SVG）。
  - 数码蛋 6 种花纹、4 档裂纹、孵化画面；幼年期把物种上移，叠上原来那颗蛋的下半个蛋壳。
- **动画**：`PetSprite` 遇到 `data-pixel` 时用整像素的 step 动画（`pet.css` 的 `.pixel.pixel` 规则），不旋转、不缩放。
- **自己设计**（`custom.ts`、`views/pet/CustomMaker.tsx`）：
  - 模型（用途 `avatar`）输出 `<pixelpet>` 文本：调色板（字母、颜色、部件）、32 行地图、眼睛和嘴的位置。提示词里附一只内置宠物做范例（`flatCells`）。
  - `parseCustom` 自动修正行数、落地、居中、缺头部和缺眼睛的情况。
  - 保存为 `pet/avatars/<id>.pixel`，导入导出 `.keropet`。
- **宠物窗口**：
  - `pet.html` → `src/pet/PetApp.tsx`，Rust `pet.rs`：透明置顶窗口；每 40 ms 按前端发来的可点击区域切换 `set_ignore_cursor_events`；Windows 用 `SHQueryUserNotificationState` 在全屏时隐藏。
  - 聊天：`PetChat.tsx`，用途 `pet`。
  - 记忆：`memory.ts`，`pet/memory.json`。
  - 每日日记：`diary.ts`，`pet/diary/<年-月>.md`。
  - 主动搭话不用 AI（localStorage `kero.pet.chatty`）。
- **宠物小屋**：`views/pet/PetHouse.tsx`，侧栏「宠物」。
- **数据**：`pet/` 目录，随同步：`profile.json`、`state.json`、`memory.json`、`chat.json`、`avatars/`、`diary/`。
- **学术主页**（`src/lib/scholar.ts`、`views/library/ScholarPane.tsx`）：
  - OpenAlex 经过 `research_fetch`：作者搜索 / ORCID、作品、`cites:` 过滤得到引用你的论文、关注作者的新论文、`related_works` 推荐。
  - 缓存 `scholar/cache.json`，20 小时刷新一次；新增引用写 `scholar/news.json`，由宠物告诉你。
  - 关联信息在 `scholar/links.json`。
- **插件 1.1**：
  - `extract.js` 识别 Scholar 个人主页（统计、每年引用、当前页的论文）和搜索结果页。
  - 新接口 `POST /scholar`（`action: me | follow`）写 `scholar/google-me.json` / `google-follows.json`；多选导入逐条调用 `/import`。
  - Kero 不在后台访问 Google Scholar。
- **编辑区缩放**（`lib/editorZoom.ts`）：每类编辑区一个 `zoomKey`，按电脑保存在 localStorage `kero.zoom.<key>`。用 `--md-zoom` 换算字号和宽度，不用 CSS `zoom`。
- **文字颜色**（`components/editor/color.ts`）：`<span style="color">` / `<mark style="background">` 和 markdown-it 规则互相转换；搜索索引（`index.rs`）和 AI 读取时去掉这些标签。
- **AI**（`src-tauri/src/llm.rs`）：
  - 同时支持 OpenAI 兼容接口和 Anthropic Messages（`cache_control`、thinking 块、SSE）。
  - `model_for(cfg, purpose)` 按用途（assistant / pet / avatar）选模型；支持图片；被截断时发 `ai-stop` 事件。

## v0.18 新建日程选分类、日程汇总与无时间日程、Chrome 插件（Kero Connector）

- **新建时的分类**（`CalendarView.tsx` 的 `useNewCategory`、`CategoryChips` / `CategorySelect`）：`suggestCategory`（`timeStats.ts`）先看关键词规则再看日历默认分类；选了就用选的，清掉建议记成 `"-"`（明确不分类）。建好后单个日程写 `calendar/marks/<yyyy-mm>.json`，重复日程写 `categories.json` 的 `series`（`account|calendarId|recurringEventId`）。
- **汇总**（`src/views/CalendarSummary.tsx`）：取 −30 到 +366 天的日程和投稿截止日期，`groupOf` 分组（过期未打勾 / 今天 / 7 天 / 30 天 / 以后），重复日程只留下一次（过期的留最近一次），`leftLabel` 显示剩余时间；展开状态存在 localStorage `kero.cal.sumOpen`，视图模式存在 `kero.cal.mode`。
- **无时间日程**（`src/lib/undated.ts`）：`calendar/undated.json`（`{version: 1, items}`，随同步），`useUndated()` 监听数据文件夹变化和 `kero:undated-changed`。「安排时间」打开新建窗口（`DraftInit.undatedId`），建好后从列表删除。
- **本机接口**（`src-tauri/src/connector.rs`）：Kero 启动后在 127.0.0.1:23120–23124 里第一个空闲端口监听（手写 HTTP，每个连接一个线程）。只接受 Host 是本机、Origin 为空或是浏览器插件（`chrome-extension://` / `moz-extension://` / `safari-web-extension://`）的请求；设置里的 `connectorOff` 打开后所有请求回 503（插件提示去设置里打开）。接口：`GET /ping`、`GET /collections`、`POST /import`（JSON 书目信息，按 DOI / arXiv / 规范化标题查重，用 Crossref / arXiv 补全空字段）、`POST /pdf?id=&name=`（PDF 原始字节，校验 `%PDF-`，写 `paper.pdf` 和 sha256）。导入后发 `connector-imported` 事件，界面提示并在缺少信息时对 PDF 跑 `identifyPaper`。
- **插件**（`browser-extension/`，Manifest V3，无构建步骤）：`extract.js` 读 `citation_*`、Dublin Core / PRISM、JSON-LD 和 arXiv / OpenReview 规则；`background.js` 找端口（缓存在 `storage`）、导入、带 Cookie 下载 PDF（拆开 HTML 外壳：iframe / embed / .pdf 链接 / meta refresh）；`popup.*` 是表单和进度，`i18n.js` 四种语言。权限：`activeTab`、`scripting`、`storage`，主机 `http://127.0.0.1/*`，跨站 PDF 用可选主机权限临时申请。插件文件编进 Kero（`connector_export_extension` 写出文件夹）；`scripts/package-extension.sh` 打包，网站发布 `/downloads/Kero-Connector.zip`；上架材料在 `browser-extension/store/`，隐私说明 `site/connector-privacy.html`。

## v0.17 项目里的「我的论文」：版本、批注与问题、版本对比

- **数据**：`projects/<项目>/manuscripts/<论文>.md` 是一条记录（front matter 里是信息和 `versions`，正文是论文笔记）；每个版本的文件在 `manuscripts/<论文>/v<N>/`，高亮和问题在同目录的 `review.json`（`data_read` / `data_write` 允许这个路径）。全部随同步；搜索索引新增 `manuscript` 类型（不是图谱节点）。
- **Rust**（`src-tauri/src/manuscripts.rs`，`zip` crate）：`manuscript_inspect`（类型、sha256、文件夹里的源文件数）、`manuscript_import`（先写 `.kero-tmp` 再改名；文件夹打包成 zip，去掉 .aux / .log / .synctex.gz 等和 `.git`、`_minted*`，单独保存的 PDF 不重复打进去；文件名按 Windows 规则清理）、`manuscript_import_github`（仓库 zipball）、`manuscript_zip_list` / `manuscript_zip_read`、`manuscript_source_texts`（zip 里的 .tex / .bib，.docx 的段落）、`manuscript_path_status`（关联的本地文件 / 文件夹最新修改时间）、`manuscript_disk_usage`、`manuscript_version_delete`（进回收站）。
- **问题清单**（`ManuscriptReader.tsx`、`PdfViewer` 的 `pins` / `areaMode` / `onCreateQuestion`）：问题的 `anchor` 是页码 + 归一化矩形 + 选中的文字；带到新版本时用 `locateQuote` 在新 PDF 的文字里重新找（先找整段，再找前 / 后 40 个字符，从原页码附近开始），找不到标 `lost`。
- **对比**（`src/lib/pdftext.ts`、`src/lib/compare.ts`、`src/lib/diff.ts`）：pdf.js 文字按基线成行、按大间距分栏，双栏按「通栏行分段、段内先左后右」排序，去掉重复的页眉页脚和页码、连字符断词；同栏同基线的单元格合成一行。段落用 Myers diff，同一块里的增删合并后再做词级 diff（分页拆段不算改动）。图注按文字相似度配对（编号变了也能对上），图的区域取图注上方（表在下方）到最近的正文行，渲染后裁到有墨迹的部分，在 ≤480 px 灰度图上逐像素比较（容忍 1 px 偏移），变化的格子合并成框；区域里的文字也比较。源文件按行 diff，图片文件按 CRC。
- **本地文件**：关联路径存在 localStorage（每台电脑各自），每 8 秒和窗口回到前台时查一次修改时间。

## v0.16 重复日程、点击新建、影响因子、关注期刊 / 会议、邮件附件、新白噪音

- **崩溃修复**：插入的图片在 Rust 里解码缩小（`src-tauri/src/imgproc.rs`，`image` crate，按 EXIF 方向转正，长边 2560 px）：拖入 / 选择的走 `asset_import_image`（路径），粘贴的走 `asset_write_image`（原始字节作为请求体，目录和文件名在 `x-dir` / `x-name` 头里）。`write_atomic` 每次用唯一的临时文件名，`record_save` 加写锁，前端同一页面的保存排队。`search` / `graph_data` / `graph_mentions` 改到阻塞线程，监视器按文件加锁。`tauri-plugin-single-instance`。主页面在启动 20 秒后才加载时记一条日志（`diag_uptime`）。
- **表格与并排**（`src/components/editor/media.ts`）：`KeroTable` 自己写 GFM 表格，单元格里的图片 / 视频写成 `![名\|50%](路径)`；`mediaRow` / `mediaItem` 节点，存成同一行的几张图；tiptap-markdown 会先把块级图片移出段落，所以在 `parse.updateDOM` 里先把「只有图片」的段落换成 `div.md-row`。
- **重复日程**（`src/lib/rrule.ts`、`RepeatPicker`）：生成 RRULE（`BYDAY` / `BYMONTHDAY=-1` / `BYDAY=3WE`、`UNTIL` / `COUNT`）、文字说明和接下来几次；第一次挪到符合规则的日期；定时的重复日程用本地时间 + `timeZone`。示例数据会展开重复规则。删除用已有的 `calendar_delete_event`（系列 = `recurringEventId`）。
- **快速新建**（`CalendarView.tsx` 的 `useTimeSelect`、`QuickCreate`）：时间格 15 分钟取整，单击 1 小时、拖动选范围；月视图 / 全天栏的单击也走气泡；双击仍打开完整对话框。
- **期刊指标**（`src/lib/venues.ts`、`VenuesDialog`）：`library/venues.json`（随同步），名称规范化 + 别名；OpenAlex `sources`（`research_fetch` 允许 `api.openalex.org`），按名称、缩写、首字母和 Crossref 的 ISSN（`PaperMeta.issn`）匹配。手填的 IF 优先，否则 `2yr_mean_citedness`（标 ≈）。
- **关注**（`src/lib/watch.ts`、`WatchView`）：`submissions/watch.json`（随同步）；会议来自 ccf-deadlines 的 `allconf.yml`（Rust `conf_deadlines_fetch`，`serde_yaml` 转 JSON，前端缓存一周），按时区（AoE、UTC±N）换算成时刻保存。截止日期以 `kero|deadlines|…` 伪日程进日历、手机和「今天」；可选写进 Google「Kero 投稿」日历（只有打开开关的电脑写，事件 id 存在 watch.json，日期变了删掉重建）。
- **邮件**（`gmail.rs`）：`SendInput` 加 `bcc` / `attachments`（路径）/ `forward`（原邮件的附件 id，Rust 取回后附上）；有附件时拼 `multipart/mixed`（RFC 2231 文件名）并走上传接口 `upload/gmail/v1/users/me/messages/send?uploadType=multipart`，单独 5 分钟超时，附件合计 ≤ 25 MB。签名在 `mail/signatures.json`，`gmail_signature` 读 Gmail 的 `settings/sendAs`（`gmail.modify` 就够）。草稿存在本机。
- **专注声音**（`src/lib/sounds.ts`、`scripts/sounds/render.py`）：十个声音离线渲染（全部在循环缓冲区上生成，无接缝），存成两端各带 0.25 秒重叠的 60 秒 AAC（放在官网 `site/sounds/`，CC0；不打进安装包——内测服务器的单个文件上限是 25 MB——第一次播放时由 Rust `focus_sound_cached` 下载到应用缓存），用 `AudioBufferSourceNode` 的 `loopStart` / `loopEnd` 播放；可以混合，各自音量；自己的文件在 `focus/sounds/`（`focus_sound_import`），列表在 `focus/sounds.json`；网络音频用 `<audio>` 播放（跨站音频进不了 Web Audio），歌单链接在浏览器打开。

## v0.15 笔记文件夹、独立窗口、专注记入日历、跨天日程

- **笔记本分类与文件夹**（`src/lib/nbTree.ts`、`src/views/projects/NotebookTree.tsx`）：`NotePage.type` 增加 `folder`；只有顶层条目带 `section`（内置 `page` / `experiment` / `meeting` 或自定义分类 id），子条目跟随父级。`project.json` 增加 `nbSections`（顺序）、`nbGroups`（自定义分类）、`nbNames`（内置分类改名）、`nbHidden`。内置分类只放自己的类型和文件夹，自定义分类可以混放。旧数据不用迁移。
- **指针拖动与跨项目移动**（`planMove`、`src/lib/nbMove.ts`）：Tauri 的文件拖入会吞掉 HTML5 拖放，笔记本和答辩准备都改成指针拖动（上 / 下 28% 调整顺序，中间变子页面）。移到别的项目时复制引用的 `assets/`、改写正文里的链接、取消原项目故事线的关联，返回撤销函数。
- **独立笔记窗口**（`src-tauri/src/notewin.rs`、`note.html`、`src/note/`、`src/lib/noteWindows.ts`）：`open_note_window` 创建 label 为 `note-<id>` 的窗口，用 initialization_script 传入 `window.__KERO_NOTE__`；窗口之间用 Tauri 事件 `kero-note-msg` 通信（预览里用 BroadcastChannel）。主窗口对独立窗口里打开的笔记只读显示，靠 `vault-changed` 实时刷新。`capabilities/default.json` 的 windows 加了 `note-*`。
- **研究故事线**（`src/lib/storyGeo.ts`）：`StoryNode.pages` / `papers` / `tags`，`StoryEdge.fromSide` / `toSide` / `style` / `dir`，`StoryGraph.line`。折线在两侧各留一段直线后走正交路线，先试备选的边，再绕上 / 下；同一边的端点分散，重叠的通道错开 8 / 16 px。自动排列：深度优先去掉回边后分层，每行最多 4 个。旧数据的 `page` 继续读。
- **专注 → 日程**（`src/lib/focusCalendar.ts`、Rust `calendar_patch_event` / `calendar_delete_event` / `calendar_create_calendar`）：`FocusSession` 增加 `id` / `end` / `category` / `attachedTo` / `mergedInto` / `cal`；`focus/events.json` 记录会话对应的 Google 日程。只有记录会话的电脑写 Google（待写入列表在本机）。没写进 Google 的会话以 `kero|focus|<id>` 伪日程显示在日历、日报和时间统计里（手机也显示）。
- **跨天日程**（`src/lib/dates.ts` 的 `eventDayRange` 等）：月视图按周排横条（每周最多 4 条，其余「+N」），周视图全天栏也放超过 24 小时的定时日程。`TimeCategory.allDayHours` 打开后，跨天全天日程按每个工作日 8 小时计入。
- **日期输入**（`src/components/DateField.tsx`）：本地草稿，失焦、回车或停顿 700 ms 后才提交，年份 1900–2100 之外和超出 min / max 的不提交；Esc 恢复。全应用的日期框都换成它。
- **招聘**（`src/lib/jobs.ts`、`src/views/jobs/JobsView.tsx`）：`jobs/<id>.md`，0.15.1 起常驻侧栏（0.15.0 的实验功能开关已去掉）。示例职位带 `sample: true`，可一键删除。

## v0.14 时间统计、子收藏夹、网盘同步

- **日程分类与时间统计**（`src/lib/timeStats.ts`、`src/components/TimeStats.tsx`）：分类定义、每个日历的默认分类、关键词规则、重复日程系列在 `calendar/categories.json`；每条日程的分类、完成、实际分钟数在 `calendar/marks/<yyyy-mm>.json`（键为 账号|日历|日程 ID）。只统计完成的日程；日报侧栏、周报（本周 vs 上周、每天堆叠图、完成率、CSV）、研究回顾（按周 / 按月）。专注计时不计入。默认分类颜色用通过色盲检查的固定顺序，深色主题换成对应的深色色阶。
- **子收藏夹与排序**（`src/lib/collections.ts`）：`Collection` 增加 `parent`、`order`、`paperOrder`（手动排序），`collections.json` 仍是平的列表；上一级默认包含子收藏夹的论文（本机设置）；论文图谱按最上层分区，知识图谱按最上层上色。排序偏好和最近打开时间存在本机。
- **OneDrive / Dropbox 同步**（`src-tauri/src/cloud.rs` + `sync.rs` 的 `run_cloud`）：OAuth PKCE（Dropbox 回调固定 `http://localhost:53682/`，Microsoft 用 `http://localhost:<随机端口>`），只申请应用文件夹权限；刷新令牌在系统钥匙串。三方比较：本地内容（git blob id）对上次同步，远端版本（Dropbox rev / OneDrive cTag）对上次同步；写入时带版本检查（Dropbox update rev / OneDrive If-Match eTag），冲突留两份。从未同步过的两边都有的文件先比内容哈希（Dropbox content_hash、OneDrive quickXorHash），不一致再下载比对。内置应用的 ID 由构建变量 `KERO_DROPBOX_APP_KEY` / `KERO_ONEDRIVE_CLIENT_ID` 提供，没有时用户在设置里填自己注册的。
- **投稿时间线**：`HistoryEntry.end`（空 = 下一个状态的开始），时长条与「第 N 天」。
- **侧栏**：专注写作在品牌行，主导航可收成图标（`navCollapsed`，右边框中间的竖条按钮）。

## v0.13 专注写作、研究故事线、答辩准备

- **专注写作**（`src/components/FocusMode.tsx`）：`body.focus-mode` 隐藏侧栏、各页面的第二栏和标签栏，只留编辑区；Tauri 窗口全屏（`core:window:allow-set-fullscreen`），⌘\ / Ctrl+\ 或 ⌘⇧F 切换，Esc 退出。取代 v0.12 的主导航收起。
- **项目概览**：实验卡片（按状态计数、最近实验）、会议卡片（下次会议、未完成待办、最近会议）。
- **研究故事线**（`src/views/projects/StoryBoard.tsx`）：`project.json` 的 `story: { nodes, edges }`，节点类型 背景 / 空白 / 问题 / 假设 / 方法 / 实验 / 结果 / 意义 / 备注，可关联笔记页（`page`），连线可加标签；拖动、平移、缩放（⌘ / Ctrl + 滚轮）、模板、放大编辑，AI 检查逻辑。
- **答辩准备**（`src/views/projects/DefenseQA.tsx`）：`project.json` 的 `defense: [{ q, a, kind, status }]`，类型 核心 / 审稿人 / 答辩委员 / 自问，状态 待回答 → 草稿 → 已准备；AI 出题（解析以问号结尾的行）、点评、起草，上下文包括研究问题、故事线和实验。
- **笔记本分区**：页面 / 实验 / 会议各自成树（子页面类型不同时显示在对应分区的顶层），分区顺序存 `project.json` 的 `nbSections`，折叠状态存在本机；条目只能在同一分区内拖动；新会议排在最上面。
- **移除地点**：删除 `places/` 视图、`kerotile://` 协议和 Nominatim 调用；旧的 `places/` 文件夹留在数据文件夹里不再读取。

## v0.12 会议、课程、地点、论文图谱、韩语

- **会议记录**：笔记本页面类型 `meeting`（`meta.meet`：日期、时间、类型、参会人、地点、议程、决定、待办、下次会议），会议类型和模板在 `templates/meetings.json`；项目 → 会议 标签页汇总未完成待办；待办一键转看板卡片；日历日程带回参会人和会议链接。
- **课程**：`courses/<id>.md`（课程信息、上课时间、课本列表），`courses/<id>/pages`（每讲笔记）、`courses/<id>/tasks`（作业考试）、`courses/<id>/files`（课本 PDF，高亮在 `<文件>.ann.json`，「同步 PDF」关闭时不同步）、`courses/<id>/assets`；课表、上课时间写入 Google 日历（RRULE 每周重复）。
- **地点**：`places/<id>.md`；地图图块经 `kerotile://` 协议从 tile.openstreetmap.org 获取并缓存在应用缓存目录，地名搜索 / 反查用 Nominatim（每秒最多一次），Google Maps 短链接由后端解析；日报页显示当天去过的地点。
- **论文图谱**（`src/views/library/PaperGraph.tsx`）：只含论文，引用（Semantic Scholar 缓存）、共同作者（姓名规范化）、收藏夹分区（凸包区域 + 锚点力）；「显示笔记」切换到原知识图谱。
- **投稿排行榜**：iframe 内嵌 RoboAtlas，自定义网址存 `submissions/leaderboards.json`。
- **PDF 导出**：日报 / 周报 / 附录 / 日期范围，打印样式 + 系统打印对话框（macOS 用 `print_page` 命令调用原生打印）。
- **编辑器**：表格行列工具与右键菜单、图片宽度（`![名|50%|center](…)`）、KaTeX 公式（`$…$` / `$$…$$`，`src/vendor/katex`）。
- **界面**：`PaneResizer` 可拖动 / 收起的第二栏，主导航收起（⌘\）；韩语（`src/i18n/ko.ts`）。
- **同步安全**：`check_repo_safety` 拒绝公开仓库和代码仓库（连接时和每次同步）。

## v0.11 报销管理

- **报销**（侧栏「报销」）：每笔购买一条 Markdown 记录（`expenses/<id>.md`，JSON front matter），附件在 `expenses/<id>/assets/`（删除记录时一起移到 `.kero/trash/`），设置在 `expenses/settings.json`（默认币种、财年开始月份、默认材料清单、常用经费）。
- 字段：物品、供应商、日期、金额 / 币种、谁付的钱（我垫付 / 公费支付）、类别、项目、经费来源、报销单号、明细（自动合计）、报销材料（勾选 + 附件）、备注；状态 未提交 → 已提交 → 已审批 → 已到账，另有被退回、自费。
- 汇总：待报销（所有未结清的、我垫付的，不受时间筛选影响）、本期总花费 / 我垫付 / 已到账 / 自费 / 公费支付，不同币种分开合计；按类别 / 项目 / 经费的分布；批量改状态和报销单号；CSV 导出（带 BOM，Excel 直接打开）。
- 邮件 → 报销：识别邮件里的合计金额（`guessAmount`），附件通过 `gmail_attachment_to_asset` 直接存进记录的附件文件夹。
- 「今天」页提示待报销；项目概览的「报销 / 经费」卡片。

## v0.10 代码仓库、纪念日、邮件分组与通知

- **项目 ↔ GitHub 仓库**（项目 → 代码）：最近提交与 4 周活跃度、Issue、PR、发布版本、README；项目概览的代码卡片；实验记录的「代码版本」可从最近提交中选择。只读，公开仓库无需登录，私有仓库使用「设置 → 同步」里的 GitHub 账号（`github_get` 只允许读取 `repos/…` 下的几类接口）。
- **日历纪念日**：给日报日历的某一天加 emoji 和说明，可每年提醒（「今天」页提前 7 天提示），保存在 `journal/marks.json`。
- **邮件缓存**：线程列表和最近读过的邮件缓存在应用本地缓存目录（不进数据文件夹、不同步），进入邮件先显示缓存再后台刷新；后端按 `historyId` 缓存线程摘要，刷新时只重新获取有变化的线程。
- **新邮件通知**：后台线程按间隔（默认 3 分钟，`config.mail`）检查各 Gmail 账号收件箱里的新未读邮件，按分组规则决定是否发桌面通知，并发出 `mail-new` 事件（邮件页刷新、侧栏角标）。
- **邮件分组**：`mail/groups.json`（数据文件夹，随同步）保存分组、规则和手动归类的发件人；默认规则见 `src/lib/mail-groups.default.json`，前端（`src/lib/mailGroups.ts`）和后端（`src-tauri/src/google/mailwatch.rs`）用同一套匹配规则。
- 账号系统已移除，仍是一个许可证对应一台电脑。

## v0.9 知识图谱

- **知识图谱**（文献库 → 图谱，可切换「知识图谱 / 引用网络」）：节点是文献、笔记页、灵感、日报 / 周报、项目、卡片（可选标签、共同作者），连线来自笔记里的 `kero://` 链接（@ 引用、[[ 链接）、页面层级、项目 / 卡片 / 灵感关联的文献和文献之间的引用。搜索过滤（`tag:` `type:` `year:`）、按类型 / 项目 / 收藏夹 / 状态上色、力参数、局部图谱、按创建时间回放。链接关系在建本地索引时一起记录（`links` 表，增量更新）。
- **局部图谱与未链接提及**：文献详情、笔记页底部、灵感面板显示局部图谱；列出提到了标题但没有链接的笔记，一键加链接。
- 0.8.1：专注计时实时刷新；日报 / 周报 / 阅读笔记 / 回顾可以插入图片、视频、音频和附件（`assets/` 文件夹），支持从访达 / 资源管理器拖入；许可证请求走系统代理并自动重试。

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

- **邮件**：多个 Gmail 账号统一收件箱（收件箱 / 未读 / 星标 / 已发送 / 所有邮件，支持 Gmail 搜索语法），可按分组显示 / 折叠 / 隐藏，新邮件桌面通知；会话阅读（HTML 在沙盒中显示，默认屏蔽远程图片以防追踪，正确解码日文 ISO-2022-JP 等编码）；回复、回复全部、写邮件；归档、星标、已读/未读、移到垃圾箱；下载附件；一键把邮件转为看板任务。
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

**带内置登录的安装包**：设置 → 账号 →「用 Google 登录」，在浏览器里选账号，勾选允许访问日历和 Gmail 即可，不用填任何东西。Google 验证通过之前，授权页会先提示“Google 尚未验证此应用”，点「高级 → 继续」。

**内置登录怎么来的**（`src-tauri/src/google/mod.rs` 的 `builtin_client`）：构建时读 `KERO_GOOGLE_CLIENT_ID` / `KERO_GOOGLE_CLIENT_SECRET`（Kero 自己的 Google Cloud 项目里「桌面应用」类型的 OAuth 客户端；CI 里 ID 放仓库变量或 secret，密钥放仓库 secret）。两个都有时，没填自己客户端的用户就用它登录；设置里填了自己的客户端则优先用自己的。每个账号记着自己登录时用的客户端，换默认客户端不影响已登录的账号。

- Google Cloud 项目要「发布应用」到 *In production*。没通过 Google 验证时，整个项目一共只能有 100 个用户（不能重置），授权页带未验证警告。
- 日历是「敏感」权限，`gmail.modify` 是「受限」权限：去掉上限和警告需要通过 Google 的 OAuth 验证，受限权限可能还要做安全评估。
- 学校 / 公司账号被组织禁止时，仍然可以在 设置 → 账号 里给那个账号单独用组织自己的客户端。

**自己的 OAuth 客户端**（没有内置登录的构建，或者不想用内置的；设置 → 账号 →「高级」）：

1. 打开 [Google Cloud Console](https://console.cloud.google.com/)，新建项目（如 “Kero”）。
2. 「API 和服务 → 库」中启用 **Google Calendar API** 和 **Gmail API**；要用项目的「共享」，再启用 **Google Drive API**，并在「Google Auth Platform → 数据访问」里加上 `https://www.googleapis.com/auth/drive`。
3. 「Google Auth Platform / OAuth 同意屏幕」：用户类型选 **外部**，填写应用名称和邮箱。
4. 「目标对象 / Audience」中点击 **发布应用**，切换到 *In production*（否则登录 7 天后失效）。
5. 「客户端 / 凭据」中创建 OAuth 客户端 ID，类型选 **桌面应用**。
6. 在 Kero「设置 → 账号」中填入客户端 ID 和密钥，点击“用 Google 登录”。浏览器中出现“Google 尚未验证此应用”时选择「高级 → 继续」。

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
