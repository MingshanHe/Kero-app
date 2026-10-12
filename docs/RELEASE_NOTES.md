## Kero 0.9.0

**中文**
- **知识图谱**（文献库 → 图谱）：像 Obsidian 一样把文献、笔记页、灵感、日报、周报、项目和卡片画成一张图，连线来自 @ 引用、[[ 链接、关联的文献和文献之间的引用。支持搜索过滤（`tag:` `type:` `year:`）、按类型 / 项目 / 收藏夹 / 状态上色、显示标签和共同作者、调节节点大小和各种力、局部图谱（1～3 层），还能按创建时间**回放**研究是怎么长出来的。文献详情、笔记页和灵感里也有局部图谱。
- **未链接提及**：笔记里提到了某篇文献或页面的标题但没加链接时，会列出来，一键加上链接。
- **Kero 账号**：可以用 Google 账号登录。被邀请的账号可以在 2 台电脑和 1 部手机上使用，不需要许可证码；旧设备可以自己移除；也可以把许可证码兑换到账号上。（需要开发者先完成设置后才会出现登录按钮。）
- 搜索现在也能找到笔记页、灵感和研究回顾。

**English**
- **Knowledge graph** (Library → Graph): an Obsidian-style map of papers, notebook pages, ideas, journal days, projects and cards, linked by citations, links and project papers. Search filters, colour groups, tag and author nodes, adjustable forces, local graphs, and a timelapse replay. Local graphs also appear in paper details, notebook pages and ideas.
- **Unlinked mentions**: notes that mention a paper or page without linking it, with one-click linking.
- **Kero account**: sign in with Google; invited accounts work on 2 computers and 1 phone without a license key, and you can remove old devices yourself.
- Search now also finds notebook pages, ideas and reviews.

**日本語**：Obsidian 風のナレッジグラフ（文献・ページ・アイデア・日報・プロジェクトのつながり、フィルター、色分け、ローカルグラフ、タイムラプス）、リンクされていない言及、Google アカウントでのログイン（招待されたアカウントはライセンスキーなしで利用可能）を追加しました。検索でページ・アイデア・振り返りも見つかるようになりました。

## Kero 0.8.1

**中文**
- **专注计时实时走秒**：修复侧栏、专注面板和「今天」页的倒计时不刷新的问题。
- **日报 / 周报可以插入图片和媒体**：粘贴截图、从访达 / 资源管理器拖入文件，或点工具栏的图片和 📎 按钮；视频和音频在笔记里直接播放，PDF、PPT 等文件显示成附件，点击用系统程序打开（⌥ / Alt + 点击在文件夹中显示）。文件保存在笔记旁边的 `assets` 文件夹，随数据文件夹同步，单个文件上限 50 MB。阅读笔记、项目笔记本、灵感和研究回顾也支持。
- **网络**：许可证验证和下载更新会走系统代理（VPN 的「系统代理」模式也能用），连接失败会自动重试，并给出更清楚的提示。

**English**
- Focus timer now counts down live everywhere.
- Images, video, audio and file attachments in daily / weekly notes (paste, drag from Finder / Explorer, or the toolbar). Also in reading notes, notebook pages, ideas and reviews. Files are stored next to the note and sync with the data folder (up to 50 MB each).
- License checks and update downloads use the system proxy, retry on network errors and explain connection problems.

**日本語**：集中タイマーがリアルタイムで更新されるようになりました。日報・週報に画像・動画・音声・ファイルを挿入できます（貼り付け、ドラッグ、ツールバー）。ライセンス確認とアップデートはシステムのプロキシを使い、接続エラー時に再試行します。

## Kero 0.8.0 — research workbench

**中文**
- **项目笔记本**：像 OneNote 一样的页面树，子页面无限嵌套、拖动排序、图标和状态（想法 / 进行中 / 已验证 / 放弃）；可以粘贴图片；`@` 引用文献或某条高亮（点击直接跳到阅读器对应位置），`[[` 链接页面、日报、卡片和灵感，自动显示反向链接；`/` 命令菜单；页面 AI（头脑风暴、展开、挑刺、相关文献、实验步骤）。旧的项目笔记会自动迁移成第一页。
- **实验记录本**：「实验」页面带结构化字段（目标、状态、日期、参数、数据、代码版本、结果、结论）；项目里新增「实验」标签页，可筛选、排序，并对比 2~3 个实验的差异。
- **灵感**：侧边栏新增「灵感」，随时按 ⌘⇧I / Ctrl+Shift+I（或托盘菜单）记录；按状态分栏管理，AI 展开 / 挑刺 / 查找已有工作，一键转为项目页面；「今天」页每天帮你重温一个灵感。
- **专注计时**：番茄钟可以绑定项目和目标，内置白噪音、雨声、海浪、咖啡馆等声音，也可以播放本地音乐文件夹；结束后记录到日报，菜单栏 / 托盘显示倒计时，附每周统计。
- **新论文追踪**：按关键词、作者、arXiv 分类或「引用了库里某篇文献」订阅，每天自动检查 arXiv 和 Semantic Scholar，一键加入文献库。
- **文献关系图**：获取库里文献的参考文献，画出引用网络，找出被你多篇文献共同引用、但还没读的关键论文。
- **研究回顾**：日报里新增「回顾」，按月 / 年统计写日报天数、专注时长、文献、实验、灵感和完成的任务，附活跃度热力图和时间线，可以用 AI 生成回顾并保存；月底会在「今天」页提醒。

**English**
- **Project notebook** — a OneNote-style page tree with unlimited sub-pages, drag ordering, icons and statuses; paste images; `@` cites a paper or a specific highlight (click to jump to it in the reader), `[[` links pages, journal days, cards and ideas with backlinks; `/` command menu; page AI (brainstorm, expand, critique, related papers, experiment steps).
- **Experiment log** — experiment pages with goal, status, date, parameters, data, code version, result and conclusion; an Experiments tab to filter, sort and compare 2–3 runs.
- **Ideas** — capture anytime with ⌘⇧I / Ctrl+Shift+I or the tray menu; AI expand / critique / prior work; promote to a project page; one idea resurfaces on Today each day.
- **Focus timer** — pomodoro tied to a project, built-in noise / rain / waves / café sounds or a local music folder, logged to the journal, countdown in the menu bar / tray.
- **New-paper tracking** — subscribe to keywords, authors, arXiv categories or papers citing one in your library; checked daily via arXiv and Semantic Scholar.
- **Citation graph** — references of your papers drawn as a network, plus key papers several of them cite that you haven't read.
- **Research review** — monthly / yearly stats, heatmap and timeline in Journal → Review, with an AI summary saved to `reviews/`.

**日本語**：プロジェクトノート（OneNote 風のページツリー、画像、@ で文献・ハイライトを引用、[[ リンクとバックリンク、/ コマンド、ページ AI）、実験ノートと比較、アイデア（⌘⇧I / Ctrl+Shift+I で記録）、集中タイマー（環境音・ローカル音楽）、新着論文の追跡、引用グラフ、研究の振り返りを追加しました。

## Kero 0.7.1

- **Multiple Google accounts** — each account keeps the OAuth client it signed in with, Settings → Accounts checks every account and explains what's wrong, with a one-click “Sign in again”; school or work accounts can use their own OAuth client.
- **Crash reports** — a local log and crash details (no notes, mail or chat contents); after an unexpected quit Kero shows a tracking ID and can file a pre-filled bug report.
- **Windows** — Chinese text now uses Microsoft YaHei instead of a Japanese font.
- **AI** — only the in-app assistant (with your API key) remains; all MCP features (the ChatGPT / dots endpoint and `kero --mcp`) were removed. Fixed garbled characters in streamed Chinese answers.

## Kero 0.7.0

Kero is a local-first research desktop app for macOS and Windows: daily & weekly reports, a paper library with an in-app PDF reader, Google Calendar and Gmail, project boards, submission tracking, an AI assistant, GitHub sync and a desktop overview.

### New in 0.7
- **Licenses** — one license key activates up to three computers; new installs get a 3-day trial of everything (Settings → License).
- **Paper collections** — multi-select, drag papers onto collections, right-click menus, add existing papers to a collection.
- **Desktop overview** — a translucent panel board that sits on your desktop: today's events, tasks, deadlines, quick notes, unread mail, papers you're reading.
- **GitHub sync** — keep the data folder in a private GitHub repository instead of a cloud drive.
- **Free updates** — Kero checks for new versions, notifies you, and downloads and installs the update in one click (Settings → About).
- **Feedback** — send feature requests and bug reports from the sidebar.
- macOS builds are now universal (Apple Silicon + Intel).

### Install
- **macOS**: open the `.dmg` and drag Kero into Applications. The app is not notarized yet: run `xattr -cr /Applications/Kero.app` in Terminal once, then open it (or System Settings → Privacy & Security → “Open Anyway”).
- **Windows**: run the `.exe` (or `.msi`). If SmartScreen appears, choose “More info → Run anyway”.

---

**中文**：本版新增许可证（一个许可证可在 3 台电脑上激活，新安装可免费试用 3 天）、文献收藏夹多选与拖放、桌面总览、GitHub 同步、应用内免费更新（有新版本时通知并一键安装）、应用内反馈与问题报告；macOS 版改为通用版本（Apple 芯片 + Intel）。安装方法同上。

**日本語**：ライセンス（1 つのキーで 3 台まで、3 日間の無料試用）、文献コレクションの複数選択とドラッグ、デスクトップ概要、GitHub 同期、アプリ内の無料アップデート（通知とワンクリックインストール）、アプリ内フィードバックを追加しました。macOS 版はユニバーサル（Apple シリコン + Intel）になりました。
