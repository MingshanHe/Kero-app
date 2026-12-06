## Kero 1.5.0 — 项目共享与报告、更丰富的手机版、桌面宠物小组件（测试版）

**中文**
- **项目「共享」**（桌面版，项目里的新标签）：用 Google Drive 给项目建一个共享文件夹，用对方的 Google 账号邀请合作者（可编辑 / 可评论 / 只读），文档、表格和幻灯片在浏览器里多人同时编辑。可以从 Kero 新建文档、上传文件、改名、移到回收站。
  - 文件列表显示文件夹里所有人的文件，包括协作者在浏览器里加的（测试版 2 起；Kero 申请的是整个 Google Drive 的权限，测试版 1 里已经允许过的账号要再允许一次）。
  - 别人建的文件夹粘贴链接就能在 Kero 里完整打开；之前只保存了链接的，可以点「在 Kero 里打开」。
  - 第一次使用要在 Google 页面上允许一次 Drive 权限。
- **项目「报告」**（桌面版，项目里的新标签）：把任务、实验、会议、文献和笔记整理成一份 `report.html`，可以发送或打印。之后每次「更新报告」只详细写新的内容，之前的部分压缩成几行（最近 5 期 + 一段「更早」）；之后又改过的旧内容单独列在「另有更新」。
  - 可以选写给谁（导师 / 自己 / 资助方）和报告的语言（中 / 英 / 日 / 韩）。
  - 用 AI 写时先给你一份可以修改的草稿，确认后才保存（需要 Pro 和 AI 设置）；不用 AI 时按规则整理。每一期另存一份带日期的副本。
- **手机「计划」**：分成 日程 · 待办 · 总览。日程里加入了里程碑（投稿截止、实验结束、标了「里程碑」的任务）、日报和周报，可以按类型筛选；「总览」有本周、里程碑和各项目进度。周报可以让 AI 起草，也可以自己写，不会悄悄覆盖。
- **手机「今天」**：参考桌面版的控制中心，加入了科研节奏、本周数据、截止、项目、活跃热力图、最近动态、纪念日、今天的时间，还有可选的实验、投稿、产出、阅读；可以在「编辑显示内容」里开关和排序。
- **手机桌面小组件**：新增「宠物」（小号、中号、锁屏）和「科研看板」（中号、大号）。不用打开 Kero 就能摸摸、喂食、玩耍、洗澡，待办可以直接在小组件上勾掉；效果在下次打开 Kero 时按正常规则结算。日程小组件也换成了同样的纸张风格。在「我 → 主屏幕小组件」里有说明。
- **手机同步**：除了 GitHub，现在也可以用 **OneDrive**（要和电脑用同一个应用 ID）。
- **同步更安全**（OneDrive / Dropbox）：网盘上的文件夹被清空或删除时同步会停下来，不会清空本机；一次要删除很多文件时先问你（「全部保留」或「删除这些文件」）；下载覆盖本地文件前先把旧文件放进 `.kero/trash`。
- 这是测试版，还没有的：用 Google Drive 同步数据文件夹（下一个测试版）、点小组件跳到 App 里的具体页面。

**English**
- **Project "Sharing"** (desktop, a new tab in each project): give a project a shared Google Drive folder and invite collaborators by their Google accounts (can edit / comment / view). Documents, spreadsheets and slides are edited together in the browser. Create documents, upload, rename and move files to the bin from Kero.
  - The file list shows everybody's files in the folder, also those collaborators add in the browser (from test version 2; Kero asks for access to the whole Google Drive, so an account allowed in test version 1 is asked once more).
  - A folder someone else created opens fully in Kero from its link; one kept as a link before can be opened with "Open in Kero".
  - The first time, allow Drive once on Google's page.
- **Project "Report"** (desktop, a new tab in each project): turns tasks, experiments, meetings, papers and notes into one `report.html` you can send or print. Each later update details only what is new and folds the earlier parts into a few lines (the last 5 periods plus one "Earlier"); older items edited since are listed under "Also updated".
  - Choose who it is for (advisor / yourself / funder) and its language (Chinese / English / Japanese / Korean).
  - With AI you first get an editable draft and nothing is saved until you confirm (needs Pro and AI set up); without AI the report is built by rules. Every edition also keeps a dated copy.
- **Phone "Plan"**: Schedule · To-do · Overview. The schedule now shows milestones (submission deadlines, experiment ends, tasks labelled "milestone"), the journal and the weekly review, with filters; Overview shows this week, milestones and project progress. The weekly review can be drafted by AI or written by hand, and is never overwritten silently.
- **Phone "Today"**: inspired by the desktop control center: research rhythm, this week, deadlines, projects, an activity heat map, recent activity, anniversaries and time today, plus optional experiments, submissions, output and reading; switch and reorder them under "Edit what shows here".
- **Home-screen widgets**: new "Pet" (small, medium, Lock Screen) and "Research" board (medium, large) widgets. Pat, feed, play and wash without opening Kero, and tick off to-dos right on the widget; the effects are settled with the normal rules next time Kero opens. The schedule widget has the same paper look. See Me → Home-screen widgets.
- **Phone sync**: besides GitHub, the phone can now sync with **OneDrive** (use the same app ID as on the computer).
- **Safer sync** (OneDrive / Dropbox): sync stops when the cloud folder was emptied or deleted instead of emptying this device; a run that would delete many files asks first ("Keep everything" or "Delete these files"); a download that replaces a local file first moves the old one to `.kero/trash`.
- This is a test version. Not yet: syncing the data folder through Google Drive (next test version), and opening a specific page from a widget.

**日本語**：プロジェクトに「共有」タブ（Google Drive の共有フォルダを作り、Google アカウントで共同編集者を招待）と「レポート」タブ（`report.html` を書き出し、次回からは新しい内容だけを詳しく、以前の部分は短くまとめる。読み手と言語を選べ、AI の下書きは確認してから保存）を追加しました。iPhone の「計画」に日程・ToDo・概要とマイルストーン・日報・週報、「今日」に研究リズムや今週の数字などのブロック、ホーム画面にペットと研究ボードのウィジェット（アプリを開かずにお世話や ToDo の完了ができます）、OneDrive での同期を追加しました。同期はクラウドのフォルダが空になったときに止まり、大量の削除の前には確認します。テスト版です。

**한국어**: 프로젝트에 「공유」 탭(Google Drive 공유 폴더를 만들고 Google 계정으로 공동 작업자 초대)과 「보고서」 탭(`report.html` 내보내기, 다음부터는 새 내용만 자세히 쓰고 이전 부분은 짧게 정리. 읽는 사람과 언어를 고를 수 있고 AI 초안은 확인한 뒤 저장)을 추가했습니다. iPhone 「계획」에 일정·할 일·개요와 마일스톤·일지·주간 보고, 「오늘」에 연구 리듬과 이번 주 숫자 등의 블록, 홈 화면에 펫과 연구 보드 위젯(앱을 열지 않고 돌보기와 할 일 완료), OneDrive 동기화를 추가했습니다. 클라우드 폴더가 비면 동기화가 멈추고, 많은 파일을 지우기 전에는 먼저 묻습니다. 테스트 버전입니다.

## Kero 1.4.0 — 全新的 iPhone 版

**中文**
- **iPhone 版整个重做了**：新的界面和导航：今天 · 计划 · ＋ · 工作台 · 我。「我」里的设置收短了，只有账号、提醒、外观与语言，以及各模块自己的设置。
- **工作台**里每个功能是一个模块，可以自己排序和隐藏，上面有搜索（日报、灵感、文献、项目）：
  - **宠物**：桌面上的宠物也在手机里，喂食、洗澡、玩耍、睡觉，商店、打工与上课、日记、聊天、好友；它也在「今天」的右上角。
  - **报销**：先填金额、拍下小票就能记一笔；状态一步步推进，材料清单，导出 CSV。
  - **文献**：论文、笔记和阅读状态；PDF 在点开时才从同步仓库下载，直接在手机里读。
  - **看板**：跨项目的总览看板（不是完整的项目页）。
  - 还有专注、日报（可以写，可以带照片）、灵感、论文雷达、投稿、课程、求职、邮件、助手。
- **我的卡片**：在「今天」里放自己的卡片：倒数日、计数器、打卡、便签、链接、快速记录。
- **手机上的插件**：声明了 `"mobile": true` 的插件可以在手机上运行；也可以描述想要的东西，让 AI 做一个插件（页面或「今天」卡片）。
- **快速记录**（中间的 ＋）：灵感、笔记、待办、日程、报销；灵感和笔记可以带照片。
- 手机上还没有的：宠物的房间和自定义宠物、周报；论文雷达加入文献时不会下载 PDF；专注结束时没有通知。
- **桌面版**：功能没有变化。插件接口新增 `mobile` 字段，`platform` 可以是 `ios` / `android`。

**English**
- **The iPhone app is rebuilt from scratch**: a new look and new navigation: Today · Plan · ＋ · Hub · Me. Settings under "Me" are short: account, reminders, look and language, and the settings the modules add.
- **Hub**: every feature is a module that you can reorder and hide, with search on top (journal, ideas, papers, projects):
  - **Pet**: the desktop pet lives on the phone too. Feed, wash, play, sleep, shop, work and classes, diary, chat, friends; it also sits at the top of Today.
  - **Expenses**: record one with the amount first and a photo of the receipt; status steps, a documents checklist, CSV export.
  - **Library**: papers, notes and reading state; a PDF is downloaded from the sync repository only when you open it, and read in the app.
  - **Board**: the Overview board across projects (not the full project view).
  - Also focus, journal (write it, with photos), ideas, paper radar, submissions, courses, jobs, mail, assistant.
- **My cards**: your own cards on Today: countdown, counter, habit, note, link, quick capture.
- **Plugins on the phone**: plugins that declare `"mobile": true` run on the phone; you can also describe what you want and let AI make a plugin (a page or a Today card).
- **Quick capture** (the ＋ in the middle): idea, note, todo, event, expense; ideas and notes can carry photos.
- Not on the phone yet: the pet's room and custom pets, the weekly report; adding a radar paper to the library does not download its PDF; no notification when a focus session ends.
- **Desktop**: no change in features. The plugin API gains the `mobile` field, and `platform` may be `ios` / `android`.

**日本語**：iPhone 版を作り直しました。新しいデザインと「今日・計画・＋・ワークベンチ・自分」のナビゲーション。ペット、経費（金額とレシートの写真ですぐ記録）、文献（PDF は開いたときにダウンロード）、ボード、集中、日報、アイデア、論文レーダー、投稿、授業、就職、メール、アシスタントがモジュールとして入り、並べ替えと非表示ができます。「今日」に自分のカードを置けます。`"mobile": true` のプラグインは iPhone でも動きます。デスクトップ版の機能は変わりません。

**한국어**: iPhone 버전을 새로 만들었습니다. 새 디자인과 「오늘 · 계획 · ＋ · 워크벤치 · 나」 내비게이션. 펫, 경비(금액과 영수증 사진으로 바로 기록), 문헌(PDF는 열 때 내려받음), 보드, 집중, 일지, 아이디어, 논문 레이더, 투고, 수업, 구직, 메일, 어시스턴트가 모듈로 들어 있고 순서를 바꾸거나 숨길 수 있습니다. 「오늘」에 나만의 카드를 둘 수 있습니다. `"mobile": true` 플러그인은 iPhone에서도 실행됩니다. 데스크톱 버전의 기능은 그대로입니다.

## Kero 1.3.2 — 修复「用 Google 登录」

**中文**
- **修复一键登录**：1.3.1 里点「用 Google 登录」后，Google 的页面显示 “The OAuth client was not found”（错误 401：invalid_client），无法登录。原因是安装包里内置的登录配置有误，这一版已改正。更新后在 设置 → 账号 再点一次「用 Google 登录」即可。
  - Google 对 Kero 的审核还没完成，登录时仍会先看到“Google 尚未验证此应用”，点「高级 → 继续」。
  - 用自己的 OAuth 客户端登录的账号不受影响。
- **iPhone**：从官网直接安装的版本（登记过的 iPhone）不再提示“每 7 天需要重新安装”，这个提醒只针对用免费 Apple ID 安装的版本。

**English**
- **One-click sign-in fixed**: in 1.3.1, "Sign in with Google" ended on Google's page with "The OAuth client was not found" (Error 401: invalid_client). The sign-in settings built into the installer were wrong; this version corrects them. After updating, choose "Sign in with Google" under Settings → Accounts again.
  - Google hasn't finished reviewing Kero yet, so you still see "Google hasn't verified this app" first: choose "Advanced → Continue".
  - Accounts that signed in with your own OAuth client are not affected.
- **iPhone**: the app installed from the website (on registered iPhones) no longer says it must be reinstalled every 7 days; that reminder is only for installs with a free Apple ID.

**日本語**：1.3.1 で「Google でログイン」を押すと Google のページに “The OAuth client was not found”（エラー 401: invalid_client）と表示されてログインできない問題を修正しました。アップデート後、設定 → アカウントでもう一度「Google でログイン」を押してください（「Google はこのアプリを確認していません」と表示されたら「詳細 → 続行」）。

**한국어**: 1.3.1에서 「Google로 로그인」을 누르면 Google 페이지에 “The OAuth client was not found”(오류 401: invalid_client)가 표시되어 로그인할 수 없던 문제를 고쳤습니다. 업데이트한 뒤 설정 → 계정에서 「Google로 로그인」을 다시 눌러 주세요(확인되지 않은 앱이라고 표시되면 “고급 → 계속”).

## Kero 1.3.1 — 用 Google 账号一键登录

**中文**
- **一键连接 Google**：设置 → 账号 →「用 Google 登录」，在浏览器里选账号，允许 Kero 访问日历和 Gmail 就连好了。不用再去 Google Cloud 建项目、建 OAuth 客户端。
  - 授权页请把日历和 Gmail 两项权限都勾上。
  - Google 对 Kero 的审核还没完成，登录时会先看到“Google 尚未验证此应用”，点「高级 → 继续」即可。
  - iPhone 版同样直接登录，不用再粘贴客户端 ID 和密钥。
- **已经登录的账号不受影响**：之前用自己的 OAuth 客户端登录的账号照常使用，不需要重新登录。
- **自己的 OAuth 客户端还在**：收进了 设置 → 账号 →「高级：使用自己的 OAuth 客户端」。填了就优先用你自己的，也可以随时「改用 Kero 内置的登录」。
- **学校 / 公司账号**：组织禁止外部应用时，仍然可以用「用另一个 OAuth 客户端添加」给这个账号单独用组织自己的客户端。
- 登录被 Google 拒绝时，提示会说明实际原因（点了取消、被组织禁止、登录名额已满），不再让你去 Google Cloud 里加测试用户。

**English**
- **Connect Google in one click**: Settings → Accounts → "Sign in with Google", pick an account in your browser and allow Kero to use your calendar and Gmail. No Google Cloud project or OAuth client to create any more.
  - Tick both permissions (calendar and Gmail) on Google's page.
  - Google hasn't finished reviewing Kero yet, so you first see "Google hasn't verified this app": choose "Advanced → Continue".
  - The iPhone app signs in the same way, without pasting a client ID and secret.
- **Accounts already signed in keep working**: accounts that signed in with your own OAuth client stay as they are, with no need to sign in again.
- **Your own OAuth client is still there**, under Settings → Accounts → "Advanced: use your own OAuth client". Once filled in it comes first, and "Use Kero's built-in sign-in" switches back.
- **School and work accounts** whose organization blocks outside apps can still use the organization's own client for that one account ("Add with a different OAuth client").
- When Google refuses a sign-in, the message now gives the likely reasons (cancelled, blocked by the organization, no sign-in places left) instead of pointing at test users in Google Cloud.

**日本語**：設定 → アカウント →「Google でログイン」だけで Google カレンダーと Gmail を接続できるようになりました。Google Cloud でプロジェクトや OAuth クライアントを作る必要はありません（「Google はこのアプリを確認していません」と表示されたら「詳細 → 続行」）。ログイン済みのアカウントはそのまま使えます。自分の OAuth クライアントは「詳細設定」から引き続き使えます。

**한국어**: 설정 → 계정 → 「Google로 로그인」만으로 Google 캘린더와 Gmail을 연결할 수 있습니다. Google Cloud에서 프로젝트나 OAuth 클라이언트를 만들 필요가 없습니다(확인되지 않은 앱이라고 표시되면 “고급 → 계속”). 이미 로그인한 계정은 그대로 쓸 수 있고, 직접 만든 OAuth 클라이언트는 「고급」에서 계속 사용할 수 있습니다.

## Kero 1.3.0 — 科研总控台、每篇论文的 AI 总结、最新引用、更好看的图谱

**中文**
- **总看板 → 总控台**（新的第一个标签，深色大屏风格）：
  - 顶部实时时钟、第几周，今日 / 本周 / 今年已过去的百分比，整体状态（正常 / 需关注 / 有逾期）。
  - 六个指标：总体完成率、进行中、逾期（附近 90 天按时完成率，点一下看逾期清单）、本周完成（比上周）、本周专注时长（比上周同期）、文献已读比例。数字会滚动更新。
  - **研究节奏指数**（0–100 仪表盘）：按时完成、专注达成、日志坚持、逾期控制、产出势头五项加权，每项都有百分比。
  - 近 8 周产出（任务 / 实验）、实验状态与成功率、正在运行的实验（第几天）、项目矩阵（每个项目的完成率环和健康状态：正常 / 需关注 / 滞后 / 停滞）。
  - 12 周活跃热力图（专注、完成、写日志）、截止倒计时（D-n，含投稿截止）、今日专注对比每日目标、投稿管线（写作 → 已投 → 审稿 → 修改 → 录用，录用率）、论文雷达今日数字、日志连续天数和今天的日程。
  - 底部滚动的实时动态；每两分钟和数据变化时自动刷新；「大屏」一键全屏。
- **论文雷达：每一篇论文都有 AI 总结**：
  - 超出每天打分上限的论文（或打分失败的）也会用更省的方式各写一段简短总结，不占打分上限。
  - 可以设置总结语言（默认中文，也可以英文 / 日文 / 韩文）和长度（一句话 / 两三句）；推荐理由和日报也用这个语言。
  - 今天的论文缺总结或语言不对时，「今日」页会提示一键补上；设置里也可以重新总结今天的论文。
- **学术主页：最新引用你的论文**：
  - 新的「引用我的」标签：过去 12 个月引用你论文的文章，最新在前，显示日期、引用了你的哪篇、是否自引，新出现的标「新」。
  - 近 30 / 90 / 365 天的数量、他引占比、按月的柱状图；可以按你的某篇论文筛选、隐藏自引。现在会查你所有被引过的论文，不再只看引用最多的 40 篇。
- **图谱更好看**：连线改成带颜色的弧线、节点有光泽和描边、悬停时高亮发光；标签带底色、不再互相重叠；新增放大 / 缩小 / 适应窗口按钮，缩放有动画；节点不再挤在一起。引用网络也换了同样的画法。

**English**
- **Overview → Command center** (the new first tab, a dark wall-screen look):
  - A live clock, the week number, how much of the day / week / year has passed, and an overall status (on track / needs attention / overdue).
  - Six tiles: overall completion, in progress, overdue (with the on-time rate of the last 90 days; click for the list), done this week (vs last week), focus this week (vs the same time last week) and papers read. Numbers count up as they change.
  - A **research rhythm index** (0–100 gauge) from on time, focus goal, journal, overdue control and momentum, each as a percentage.
  - 8 weeks of output (tasks / experiments), experiment states and success rate, running experiments (day n), and every project's completion ring and health (on track / watch / behind / stalled).
  - A 12-week activity heatmap (focus, things done, journal), deadline countdowns (D-n, submissions included), today's focus against a daily goal, the submission pipeline (drafting → submitted → in review → revision → accepted, acceptance rate), the paper radar's numbers today, the journal streak and today's calendar.
  - A live feed at the bottom; refreshes every two minutes and when data change; "Wall view" goes full screen.
- **Paper radar: an AI summary for every paper**:
  - Papers beyond the daily scoring limit (or whose scoring failed) now also get a short summary, in a cheaper pass that doesn't count against the limit.
  - Choose the summary language (Chinese by default; English, Japanese or Korean) and length (one line / two or three sentences); reasons and reports follow it.
  - The Today tab offers to fill in missing summaries, and Settings can summarize today's papers again.
- **Academic homepage: the latest papers citing yours**:
  - A new "Citing me" tab: papers of the last 12 months citing yours, newest first, with the date, which of your papers each cites, self-citations marked and new ones flagged.
  - Counts for 30 / 90 / 365 days, the share by others and a monthly chart; filter by one of your papers or hide self-citations. All your cited papers are checked now, not only the 40 most cited.
- **Nicer graphs**: curved, colour-tinted links, shaded nodes with an outline, a glow on hover, labels with a halo that no longer overlap, zoom in / out / fit buttons with eased zooming, and nodes that don't pile up. The citation network gets the same look.

**日本語**：
- **総合ボード → コントロールセンター**（新しい最初のタブ、暗い大画面スタイル）：時計と週番号、完了率・進行中・期限切れ・今週の完了・今週の集中・既読率のタイル、研究リズム指数（0–100）、8 週間の成果、実験の状況と成功率、プロジェクトごとの完了率と健康状態、12 週のヒートマップ、締切カウントダウン、集中の目標、投稿パイプライン、論文レーダー、日報の連続日数と今日の予定、最新の動き。自動更新し、「大画面」で全画面表示。
- **論文レーダー**：1 日の採点上限を超えた論文にも短い AI 要約を付けます。要約の言語（既定は中国語）と長さを選べ、今日の論文を要約し直せます。
- **学術ホームページ**：新しい「被引用」タブで、あなたの論文を引用した最新の論文（日付、どの論文を引用したか、自己引用、新着）と月ごとの件数を表示。
- **グラフ**：色付きの曲線、光沢のあるノード、重ならないラベル、ズームボタン。

**한국어**:
- **전체 보드 → 컨트롤 센터**(새 첫 탭, 어두운 대형 화면 스타일): 시계와 주차, 완료율·진행 중·기한 지남·이번 주 완료·이번 주 집중·읽은 논문 비율 타일, 연구 리듬 지수(0–100), 8주 성과, 실험 현황과 성공률, 프로젝트별 완료율과 상태, 12주 히트맵, 마감 카운트다운, 집중 목표, 투고 파이프라인, 논문 레이더, 일지 연속 일수와 오늘 일정, 실시간 소식. 자동으로 새로 고치고 「대형 화면」으로 전체 화면.
- **논문 레이더**: 하루 채점 한도를 넘은 논문에도 짧은 AI 요약을 달아요. 요약 언어(기본 중국어)와 길이를 고를 수 있고, 오늘 논문을 다시 요약할 수 있어요.
- **학술 홈페이지**: 새 「나를 인용」 탭에서 내 논문을 인용한 최신 논문(날짜, 어떤 논문을 인용했는지, 자기 인용, 새 논문)과 월별 수를 보여 줘요.
- **그래프**: 색이 있는 곡선 연결, 광택 있는 노드, 겹치지 않는 라벨, 확대/축소 버튼.

## Kero 1.2.0 — 论文雷达：每天快速看完和你领域相关的新论文

**中文**
- **论文雷达**（文献 → 论文雷达，原来的「新论文」）：
  - **你的方向**：可以设几个研究方向，每个方向有描述、权重、arXiv 分类、关键词（加分 / 必须有 / 排除）、关注的作者和种子论文（文献库的收藏夹或标签、你自己的论文）。
    - 写一段「我最近在做什么」，AI 帮你拆成几个方向。
    - 你自己的论文可以从 Google Scholar 主页（浏览器插件「这是我」）、BibTeX、学术主页或 ORCID / Semantic Scholar 作者 ID 导入。
    - 原来的订阅会自动迁移过来。
  - **抓得全**：
    - arXiv 每天公布的**全部**新论文（不再每个订阅只取 30 篇），Kero 没开的日子会补抓。
    - 关注的期刊和会议（OpenAlex），也可以按关键词搜所有期刊。
    - 期刊目录 RSS（IEEE Xplore、ScienceDirect、Springer、Nature……）。
    - Semantic Scholar 按种子论文推荐，以及引用了你库里论文的新论文。
    - Google Scholar 快讯：Scholar 没有公开接口，Kero 只读你 Gmail 里的快讯邮件，只读、不改邮件状态。
    - 同一篇论文的预印本和正式版合并成一篇，已经在文献库里的不再出现。
  - **排得准**：
    - 先在本机按和种子论文的相似度、关键词、关注的作者粗筛（不花钱）。
    - 每个方向最相关的几十篇交给 AI，每篇给出相关度（0–10）、一句话中文总结、推荐理由和标签（有代码、实物实验、仿真、数据集……）。
    - 点 👍 / 👎、加入文献库、稍后读，以后的排序会越来越准。
  - **看得快**：
    - 每个方向一份 AI 日报：今日要点、主题、必读 3–5 篇、值得一看；周一还有周报。
    - 论文按「必读 / 值得一看 / 其他」分组；键盘 j / k / a / l / u / x / o 快速过一遍。
    - 一键加入文献库，arXiv 的连 PDF 一起下载。
    - 可以导出成一个网页或 Markdown 发给组里，也可以插入当天的日报。
    - 「历史」里能按方向、分数、标签搜索最近 60 天的论文。
  - **自动更新**：Kero 开着时，arXiv 公布后（东京时间工作日 9–10 点）自动抓一次，其他来源每 6 小时一次；也可以随时点「立即更新」。两台电脑都开着时只有一台去抓，另一台等结果同步过来。
  - **AI 可以单独设置**：
    - 设置 → AI → 论文雷达：打分、日报、向量可以分别选模型，也可以给论文雷达单独用另一家 AI（例如助理用 Claude，打分用 Gemini 或 DeepSeek）。
    - 每天交给 AI 的论文有上限。
    - 发给 AI 的只有公开论文的标题、摘要和你写的方向描述。
  - **AI 助理和外部 agent**：
    - 助理可以读今天的论文、搜索最近的论文、让论文雷达更新。
    - 数据都是数据文件夹 `feeds/` 里的 JSON，Claude Code / Codex 等 agent 也能直接读，写一个文件就能请求更新（见 docs/RADAR.md）。
  - 「今天」页的卡片换成了今天的必读论文。

**English**
- **Paper radar** (Library → Paper radar, formerly "New papers"):
  - **Your directions**: several research directions, each with a description, a weight, arXiv categories, keywords (plus / must / exclude), followed people and seed papers (library collections or tags, your own papers).
    - Write a paragraph about what you work on and the AI splits it into directions.
    - Import your own papers from your Google Scholar profile (the browser extension's "This is me"), BibTeX, the academic homepage, or an ORCID / Semantic Scholar author id.
    - Old subscriptions move over by themselves.
  - **Everything new**:
    - **All** of arXiv's new papers every day (no longer 30 per subscription), with days Kero wasn't open caught up.
    - Followed journals and conferences (OpenAlex), or keyword search across all journals.
    - Journal RSS (IEEE Xplore, ScienceDirect, Springer, Nature…).
    - Semantic Scholar recommendations from your seeds, and new papers citing your library.
    - Google Scholar alerts: Scholar has no public API, so Kero only reads the alert e-mails in your Gmail, without changing them.
    - Preprints and published versions of the same paper are merged; papers already in your library are left out.
  - **Ranked for you**:
    - A free first pass on your computer (similarity to your seeds, keywords, people).
    - The best few dozen per direction go to the AI: relevance 0–10, a one-line summary, why it matters, and tags (code, real-world experiments, simulation, dataset…).
    - 👍 / 👎, adding to the library and "later" make the ranking better over time.
  - **Read fast**:
    - An AI report per direction: today at a glance, themes, 3–5 must-reads, more worth a look; a weekly one on Mondays.
    - Papers grouped as must-read / worth a look / other; keys j / k / a / l / u / x / o.
    - Add to the library in one click, with the arXiv PDF.
    - Export as one web page or Markdown for your lab, or add to the day's journal.
    - History: search the last 60 days by direction, score and tag.
  - **Updates by itself** while Kero is open: after arXiv's announcement (8 pm US Eastern), other sources every 6 hours, or "Update now". With two computers, one fetches and the other gets the result through sync.
  - **Its own AI settings**:
    - Settings → AI → Paper radar: separate models for scoring, reports and vectors, or a different AI service for the radar (e.g. Claude for the assistant, Gemini or DeepSeek for scoring).
    - A daily cap on papers sent to the AI.
    - Only public papers' titles and abstracts and your direction texts are sent.
  - **The assistant and other agents**:
    - The assistant can read the day's papers, search recent ones and ask the radar to update.
    - The data are JSON files under `feeds/` in the data folder, so agents like Claude Code or Codex can read them and request an update by writing one file (docs/RADAR.md).
  - The Today page's card now shows today's must-reads.

**日本語**：
- **論文レーダー**（文献 → 論文レーダー）：研究分野ごとに arXiv の毎日の新着論文**すべて**、フォローするジャーナル・会議（OpenAlex）、ジャーナルの RSS（IEEE Xplore など）、Semantic Scholar のおすすめ、Google Scholar アラート（Gmail から読むだけ）を集め、重複をまとめます。
- このコンピュータで一次選別したあと、AI が分野ごとに関連度（0–10）・一行要約・理由・タグを付け、分野ごとの日報（月曜は週報）を書きます。👍 / 👎 で精度が上がります。
- 分野は一つの文章から AI が作れます。自分の論文を Google Scholar・BibTeX・ORCID などから取り込んでシードにできます。
- ワンクリックでライブラリに追加（arXiv は PDF も）、HTML / Markdown で書き出し、日報に追加。Kero を開いていれば arXiv の公開後に自動で更新します。
- 設定 → AI → 論文レーダー：採点・日報・ベクトルのモデルを分けたり、別の AI サービスを使ったりできます。AI に送るのは公開論文のタイトルと要旨、分野の説明だけです。

**한국어**:
- **논문 레이더**(문헌 → 논문 레이더): 연구 분야마다 매일 arXiv의 새 논문 **전부**, 팔로우한 저널·학회(OpenAlex), 저널 RSS(IEEE Xplore 등), Semantic Scholar 추천, Google Scholar 알림(Gmail에서 읽기만)을 모으고 중복을 합쳐요.
- 이 컴퓨터에서 1차 선별한 뒤 AI가 분야마다 관련도(0–10)·한 줄 요약·이유·태그를 붙이고, 분야별 일일 보고서(월요일엔 주간 보고서)를 써요. 👍 / 👎로 점점 정확해져요.
- 분야는 글 한 단락으로 AI가 만들어 줘요. 내 논문을 Google Scholar·BibTeX·ORCID 등에서 가져와 시드로 쓸 수 있어요.
- 한 번에 라이브러리에 추가(arXiv는 PDF도), HTML / Markdown 내보내기, 일지에 추가. Kero가 열려 있으면 arXiv 공개 후 자동으로 업데이트해요.
- 설정 → AI → 논문 레이더: 채점·보고서·벡터 모델을 따로 고르거나 다른 AI 서비스를 쓸 수 있어요. AI에는 공개 논문의 제목·초록과 분야 설명만 보내요.

## Kero 1.1.0 — 侧边栏自定义、插件、总看板与时间线、宠物朋友

**中文**
- **侧边栏自己排**：
  - 侧边栏底部的「编辑」（或右键任意一项）：拖动排序、隐藏、加分组标题和分隔线、固定某个项目、插件页面或网页链接，一键恢复默认。
  - 设置 → 侧边栏与模块：每个模块可以**隐藏**（还在后台运行）、**关闭**（停止运行，例如邮件同步、论文追踪、桌面宠物）或**删除数据**（先备份到 Kero 的回收站，保留 30 天，可以恢复）。
  - 布局随数据文件夹同步，也可以勾选「这台电脑单独设置」。Ctrl / ⌘ + K 里可以直接运行命令（输入 `>` 只看命令）。
- **插件**（不检查 Pro）：
  - 两类：**内容包**（主题、宠物包、项目模板，不含代码）和**代码插件**（在沙盒里运行，碰不到你的文件、邮件和 AI 密钥；要用什么数据，安装时用大白话列出来，你同意才给）。
  - 设置 → 插件：浏览 Kero-Agent 的插件目录、从 GitHub 仓库安装（未收录的会提醒你确认作者）、自动更新（新增权限会再问你）、开发者可以加载文件夹，改了自动重载。
  - 「做一个插件」向导：选类型、写一句要做什么，生成给 Claude Code / Codex 的提示词，可以直接把模板写到文件夹。
  - 万一插件卡住，Kero 会停掉它；启动时卡过的话自动进入安全模式。
- **总看板和时间线**（侧栏「总看板」）：
  - 所有项目里的任务和实验，按「计划中 / 进行中 / 已完成」汇总，拖到另一列就改状态。
  - 时间线（甘特图）：按日 / 周 / 月缩放，拖动条形改日期，拖两端改开始或结束，没排期的事项从右边拖进来；Ctrl / ⌘ + Z 撤销；可以导出图片。
  - 任务新增「开始日」，进入进行中、已完成时自动记日期；列可以设成计划中 / 进行中 / 已完成。
  - 项目页多了「时间线」标签，今天页多了「本周计划」，手机的待办里可以按状态看所有项目。
- **宠物朋友**（不检查 Pro）：
  - 用 GitHub 登录一次（Kero 的 GitHub App 只装在 Kero-Agent/pet-plaza 这一个仓库上，碰不到你自己的仓库）。你的宠物有一个「家」，名片是公开的：名字、样子、等级、心情、一句介绍和徽章。研究数据、日记、邮件、宠物的记忆都不会分享。
  - 加朋友（输入 GitHub 用户名），然后**串门**（宠物去朋友家玩 30 分钟，朋友的桌面上会出现它，可以招待点心；回来时带回见闻和几个币）、**送礼物**、**留言**（朋友的宠物会说出来）。这些都是加密的，只有对方能看。
  - **一起自习**：你专注时，正在专注的朋友的宠物会坐在你的宠物旁边看书；一起满 20 分钟多得币。也可以约朋友一起专注。
  - 亲密度五级，「朋友」以上可以拍**合影**（导出 PNG）；「好朋友」以上，串门时两只宠物会用 AI 聊几句（只用两只宠物的名片）。
  - **宠物广场**：随便逛逛别人的宠物，打招呼就是发好友请求；还有小**活动**和**徽章**。
  - 不登录也能玩：导出名片文件（`.kerocard`）发给朋友，他打开后你的宠物会去他桌面玩一次。
  - 可以拉黑，也可以一键退出：删掉你发过的留言，清空并关闭你的家。
  - 「在线 / 专注中」默认不显示在名片上（GitHub 会保留名片的每次修改），可以在朋友页打开；一起自习需要双方都打开。
  - 宠物广场开放后就能登录（Kero 会自动发现，不用更新）；在那之前朋友页会提示「还没开放」，名片文件照样能用。
- **宠物的小窝**：商店里新增 12 件像素家具（书架、书桌、台灯、窗户、望远镜……），买了自动摆进小窝；朋友也能看到你的小窝。

**English**
- **Arrange the sidebar**:
  - "Edit" at the bottom of the sidebar (or right-click any item): drag to reorder, hide, add group titles and separators, pin a project, a plugin page or a web link, reset in one click.
  - Settings → Sidebar & modules: **hide** a module (it keeps running), **turn it off** (it stops: mail sync, paper tracking, the desktop pet…) or **delete its data** (first backed up to Kero's trash for 30 days, and restorable).
  - The layout syncs with the data folder, or stays on one computer if you like. Ctrl / ⌘ + K runs commands too (type `>` for commands only).
- **Plugins** (no Pro needed):
  - Two kinds: **content packs** (themes, pet packs, project templates; no code) and **code plugins**, which run in a sandbox with no access to your files, mail or AI keys. What a plugin may use is listed in plain words when you install it, and it only gets what you allow.
  - Settings → Plugins: browse the Kero-Agent directory, install from any GitHub repository (unlisted ones ask you to trust the author), automatic updates (new permissions ask again), and development folders that reload on save.
  - "Make a plugin": pick a kind, say what it should do, and get a ready prompt for Claude Code or Codex — or write the template straight into a folder.
  - A plugin that hangs is stopped; if Kero hung while starting, it starts in safe mode.
- **Overview board and timeline** (sidebar → Overview):
  - Every project's tasks and experiments by planned / in progress / done; drag between columns to change their state.
  - A timeline (Gantt chart): day / week / month, drag a bar to move it, drag its ends to change the start or end, drag unscheduled items in from the side, Ctrl / ⌘ + Z to undo, export as an image.
  - Tasks get a start date; moving to in progress or done records the date. Columns can be marked planned / in progress / done.
  - Projects have a Timeline tab, Today a "this week" card, and the phone's to-do list shows every project by state.
- **Pet friends** (no Pro needed):
  - Sign in once with GitHub (Kero's GitHub App is installed only on Kero-Agent/pet-plaza and can't touch your own repositories). Your pet gets a home with a public card: name, look, level, mood, a line about it and badges. Your research, journal, mail and the pet's memory are never shared.
  - Add friends by GitHub name, then **visit** (your pet spends half an hour on their desktop, where they can treat it to a snack; it comes back with a story and a few coins), send **gifts** and **notes** (their pet says them). All of it is sealed: only your friend can read it.
  - **Study together**: while you focus, friends who are focusing too sit next to your pet and read; 20 minutes or more together earns extra coins. You can invite friends to study.
  - Five levels of closeness: from "Friends", take **photos** of your two pets (PNG); from "Good friends", the pets chat a little when they visit (AI, using only the two pets' cards).
  - The **pet plaza**: look around other people's pets and say hi (a friend request), plus small **events** and **badges**.
  - Without signing in: export a card file (`.kerocard`) for a friend; when they open it, your pet visits their desktop once.
  - Block anyone, or leave in one click: your messages are deleted and your home is emptied and closed.
  - "Online / focusing" isn't shown on your card unless you turn it on (GitHub keeps every edit of the card); studying together needs both of you to turn it on.
  - Signing in works as soon as the pet plaza opens (Kero notices by itself, no update needed); until then the Friends page says so, and card files work.
- **The pet's room**: 12 pieces of pixel furniture in the shop (bookshelf, desk, lamp, window, telescope…) go straight into the room; friends see it too.

**日本語**：
- **サイドバーのカスタマイズ**：並べ替え・非表示・グループ・固定。モジュールは「非表示」「オフ」「データ削除（30 日間バックアップ、復元可）」から選べます。
- **プラグイン**（Pro 不要）：テーマ・ペットパック・テンプレートの「コンテンツパック」と、サンドボックスで動く「コードプラグイン」（使うデータはインストール時に確認）。Kero-Agent のディレクトリや GitHub からインストールでき、Claude Code / Codex 向けのプロンプトを作る「プラグインを作る」ガイドもあります。
- **全体ボードとタイムライン**：全プロジェクトのタスクと実験を「計画中・進行中・完了」で一覧し、ガントチャートでドラッグして日程を決められます。
- **ペットのともだち**（Pro 不要）：GitHub で一度サインイン（Kero の GitHub App は Kero-Agent/pet-plaza だけに入っています）。遊びに行く・プレゼント・メッセージ（暗号化）、いっしょに勉強、記念写真、ペット広場、イベント、バッジ。`.kerocard` ファイルならサインインなしでも遊べます。いつでもワンクリックでやめられます。ペット広場のオープン後にサインインできるようになります（Kero の更新は不要）。
- **ペットのお部屋**：ショップに 12 種類のドット絵家具。

**한국어**:
- **사이드바 꾸미기**: 순서 바꾸기·숨기기·그룹·고정. 모듈은 「숨기기」「끄기」「데이터 삭제(30일 백업, 복원 가능)」 중에서 고를 수 있어요.
- **플러그인**(Pro 불필요): 테마·펫 팩·템플릿 같은 「콘텐츠 팩」과 샌드박스에서 실행되는 「코드 플러그인」(쓰는 데이터는 설치할 때 확인). Kero-Agent 디렉터리나 GitHub에서 설치할 수 있고, Claude Code / Codex용 프롬프트를 만들어 주는 「플러그인 만들기」 도우미도 있어요.
- **전체 보드와 타임라인**: 모든 프로젝트의 작업과 실험을 「계획·진행 중·완료」로 모아 보고, 간트 차트에서 끌어서 일정을 정해요.
- **펫 친구**(Pro 불필요): GitHub로 한 번 로그인(Kero GitHub App은 Kero-Agent/pet-plaza에만 설치돼요). 놀러 가기·선물·쪽지(암호화), 같이 공부, 기념사진, 펫 광장, 이벤트, 배지. `.kerocard` 파일로는 로그인 없이도 놀 수 있어요. 언제든 한 번에 그만둘 수 있어요. 펫 광장이 열리면 로그인할 수 있어요 (Kero 업데이트 필요 없음).
- **펫의 방**: 상점에 픽셀 가구 12종.

## Kero 1.0.0 — 桌面宠物（数码蛋）、学术主页、编辑区缩放、文字颜色、Claude 原生接口

**中文**
- **桌面宠物**：
  - 先领一颗花纹随机的**数码蛋**，像开盲盒。它在桌面上陪你大约三天，裂纹一天天变多，快孵化时会发光；摸摸它、写日报、专注、完成任务都能让它早点孵化。
  - 孵出来的伙伴是随机的：小恐龙、小猫、团子兔、小企鹅。刚出生时坐在自己那颗蛋的蛋壳里，之后随等级长成成长期、成熟期。全部是像素画。
  - **照顾**（按 QQ 宠物的标准）：
    - 它会饿、会脏、会累、会不开心，关着 Kero 也按真实时间变化；照顾不好会生病，甚至死去，可以用复活药或完成复活任务救回来，记忆还在。
    - 你写日报、专注、完成任务、读论文、投稿都能赚到「蝌蚪币」，用来买吃的、洗澡用品、药、玩具和装扮；它也能打工、上课（智力、体力、魅力），出差时可以寄养。
  - **在桌面上**：透明、置顶，只有点到它才算点它，其他地方可以点穿。单击打开菜单，双击打开 Kero，拖动就是把它拎起来，鼠标在它身上来回滑是摸摸。它会提醒快开始的日程，告诉你它饿了或病了，早上和你打招呼，偶尔说两句话（可以关掉）。Windows 上有全屏程序或在放演示时会自动躲起来。
  - **聊天和记忆**：用 AI 设置里的「宠物聊天」模型和它聊天。它会记住关于你的事（可以在「宠物小屋 → 记忆与日记」里查看、修改、钉住、删除，也可以暂停记录）；每天写一篇日记，顺便整理记忆。
  - **自己设计一只**：描述它，或者给一张图（自家猫狗、自己画的角色都行），AI 画出三只像素版本让你挑，还可以接着说「耳朵再大一点」来改；可以导出、导入 `.keropet` 文件。
  - 「宠物小屋」在侧栏「宠物」里：照顾、商店、装扮、打工与上课、图鉴、记忆与日记、设置。
- **学术主页**（文献库 → 学术主页）：
  - **我的发表**：找到你在开放学术数据（OpenAlex）里的作者身份（姓名或 ORCID），就能看到总引用、h 指数、i10 指数、每年的引用，以及上次看过以后新增的引用、过去一年引用你的论文。
  - **关注的作者**：他们最近两个月的新论文。
  - **推荐**：和你引用最多的论文相关、还不在文献库里的文章。
  - 每篇都可以一键加入文献库；论文多了引用时，宠物会告诉你。
  - **Kero 不会自己访问 Google Scholar**：在 Chrome 里打开自己的 Scholar 主页，用插件「设为我的学术主页」，就能把 Scholar 上的数字一起带进来；打开别人的 Scholar 主页可以「关注这位作者」；Scholar 搜索结果页可以勾选多篇一起导入。
- **Kero 文献助手插件 1.1**：支持上面的 Scholar 功能，请求里带版本号。Kero 发现插件版本比自带的旧时，会提示重新保存插件文件夹，再到 `chrome://extensions` 点刷新。
- **编辑区缩放**：像 Chrome 一样放大、缩小正文：
  - Ctrl / ⌘ + `=` / `-` / `0`，或 Ctrl + 滚轮、触控板捏合，档位 50–200%。
  - 正文宽度跟着变宽，也可以「铺满宽度」。
  - 日报、项目笔记、课程笔记、想法、卡片、阅读笔记、稿件笔记等各记各的比例。
- **文字颜色和背景高亮**：工具栏的「A」和荧光笔，选中文字后的浮动菜单里也有；Ctrl / ⌘ + Shift + H 高亮。保存成普通 Markdown 的 `<span>` / `<mark>`，Obsidian、Typora 也能显示；深色模式下自动换成深色版本。
- **文献库里的插件指引**：文献库顶部「从浏览器导入」，三步装好 Chrome 插件。
- **AI 设置**：
  - 服务类型可选「OpenAI 兼容」或「Claude」。Claude 走 Anthropic 原生接口，并缓存提示词：同样的长前缀只算一次，更快、更省钱。
  - 助理、宠物聊天、生成宠物形象三个用途可以各选一个模型。
  - 可以给 AI 发图片。
  - 回答被截断时会提示，可以点「继续」。

**English**
- **A desktop pet**:
  - It starts as a **digital egg** with a random pattern — a blind box. The egg keeps you company for about three days, cracking a little more each day and glowing when it's close; stroking it, writing your journal, focusing and finishing tasks make it hatch sooner.
  - Who hatches is random: a little dino, a kitten, a mochi bunny or a little penguin. It sits in its own eggshell at first, then grows up as it levels up. All in pixel art.
  - **Care**, QQ-pet style:
    - It gets hungry, dirty, tired and sad, in real time even while Kero is closed. Neglected, it falls ill and can even die; revive it with medicine or a revival task, and it still remembers you.
    - Journals, focus sessions, finished tasks, papers read and papers submitted earn coins for food, baths, medicine, toys and outfits. It can also take jobs and lessons (intelligence, strength, charm), and stay in a pet hotel while you travel.
  - **On your desktop**: transparent and on top; only the pet itself takes clicks. Click for its menu, double-click to open Kero, drag to pick it up, move the mouse back and forth over it to stroke it. It reminds you of upcoming events, tells you when it's hungry or ill, says good morning and the odd word (can be turned off). On Windows it hides during full-screen apps and presentations.
  - **Chat and memory**: talk to it with the "pet chat" model from the AI settings. It remembers things about you (see, edit, pin or delete them in the pet house, or pause it) and writes a diary every day while tidying its memory.
  - **Design your own**: describe it or give a picture (your cat, a character you drew) and the AI draws three pixel versions to choose from; ask for changes ("bigger ears"); export and import `.keropet` files.
  - The pet house is under "Pet" in the sidebar: care, shop, wardrobe, work & lessons, dex, memory & diary, settings.
- **Academic homepage** (Library → Academic homepage):
  - **My publications**: find yourself in open scholarly data (OpenAlex, by name or ORCID) for citations, h-index, i10-index and citations per year, plus new citations since you last looked and the papers that cited you in the past year.
  - **Followed authors**: their new papers from the last two months.
  - **Recommended**: papers related to your most cited ones that aren't in your library yet.
  - Add anything to the library in one click; the pet tells you about new citations.
  - **Kero never visits Google Scholar on its own**: open your Scholar profile in Chrome and click "Set as my academic homepage" in the extension to bring Scholar's numbers in. On anyone else's profile, "Follow this author". On a Scholar results page, tick several papers and import them together.
- **Kero Connector 1.1** adds the Scholar features above and sends its version. When yours is older than the one built into Kero, Kero asks you to save the extension folder again and click reload in `chrome://extensions`.
- **Zoom in the editors** like in Chrome:
  - Ctrl / ⌘ + `=` / `-` / `0`, Ctrl + wheel or pinch, 50–200%.
  - The text column widens with it, or fills the width.
  - Each kind of editor (journal, project notes, course notes, ideas, cards, reading notes, manuscript notes…) keeps its own zoom.
- **Text colour and highlight**: the "A" and highlighter buttons, also in the menu over selected text; Ctrl / ⌘ + Shift + H highlights. Saved as plain-Markdown `<span>` / `<mark>` that Obsidian and Typora show too, with dark-mode versions of each colour.
- **Extension guide in the library**: "Import from browser" at the top of the library sets up the Chrome extension in three steps.
- **AI settings**:
  - Choose "OpenAI-compatible" or "Claude". Claude uses Anthropic's own API with prompt caching, so a long prefix that repeats is only paid for once: faster and cheaper.
  - Pick a model for each use: the assistant, pet chat and drawing pets.
  - Send pictures to the AI.
  - A cut-off answer says so and can "continue".

**日本語**：
- **デスクトップペット**：
  - ランダムな柄のデジタルたまご（ガチャ）から始まり、約3日で恐竜・ねこ・おもちうさぎ・ペンギンのどれかが生まれて、ドット絵で育ちます。
  - QQペット式のお世話（空腹・清潔・気分・体力・健康、病気と復活）ができます。研究活動でコインがたまります。
  - AI と会話でき、あなたのことを覚えて日記を書きます。
  - 画像や説明からドット絵のペットを AI に描いてもらうこともできます。
- **学術ホーム**（文献 → 学術ホーム）：
  - OpenAlex で自分の業績・被引用・新しい引用、フォローした著者の新しい論文、おすすめを表示します。
  - Google Scholar には Kero から直接アクセスせず、拡張機能 1.1 で自分の Scholar ページを取り込み、著者をフォローし、検索結果をまとめて取り込めます。
- **その他**：
  - エディターごとの拡大・縮小（50–200%）。
  - 文字色と蛍光ペン。
  - 文献画面の拡張機能ガイド。
  - AI 設定の改善：Claude の公式 API とプロンプトキャッシュ、用途ごとのモデル、画像入力、途中で切れた回答の続き。

**한국어**:
- **데스크톱 펫**:
  - 무늬가 랜덤인 디지털 알(랜덤 박스)로 시작해, 약 사흘 뒤 공룡·고양이·찹쌀떡 토끼·펭귄 중 하나가 태어나 픽셀 아트로 자랍니다.
  - QQ 펫처럼 돌봐야 해요(배고픔·청결·기분·체력·건강, 질병과 부활). 연구 활동으로 코인을 법니다.
  - AI와 대화하고, 나에 대해 기억하며 일기를 씁니다.
  - 그림이나 설명으로 AI에게 픽셀 펫을 직접 그리게 할 수도 있어요.
- **학술 홈**(문헌 → 학술 홈):
  - OpenAlex로 내 논문·인용·새 인용, 팔로우한 저자의 새 논문, 추천 논문을 보여 줍니다.
  - Kero는 Google Scholar에 직접 접속하지 않습니다. 확장 1.1로 내 Scholar 프로필을 가져오고, 저자를 팔로우하고, 검색 결과를 한꺼번에 가져올 수 있어요.
- **그 밖에**:
  - 편집기별 확대·축소(50–200%).
  - 글자 색과 형광펜.
  - 문헌 화면의 확장 프로그램 안내.
  - AI 설정 개선: Claude 공식 API와 프롬프트 캐시, 용도별 모델, 이미지 입력, 잘린 답변 이어 받기.

## Kero 0.18.0 — 新建日程时选分类、日程汇总与「无时间」日程、Chrome 插件一键导入论文

**中文**
- **新建日程时选分类**：日历上单击出现的小窗口和完整的新建窗口都可以直接选分类，不用建好再改。Kero 会按你设的关键词规则和日历的默认分类先帮你选好（例如标题里有「组会」就选「会议」），可以改或清掉；重复日程的分类对整个系列生效。
- **日程汇总**：日历右上角多了「汇总」，按时间远近分成几个可以展开 / 收起的组：已过期未完成（过去 30 天里没打勾的）、今天、一周内、一个月内、一个月以后、无时间。每条日程显示「还有 3 天」「明天」「2 小时后」「进行中」等，重复日程只显示下一次；可以按分类筛选，点一下打开日程详情。投稿截止日期也在里面。
- **「无时间」的日程（待办）**：新建日程时勾选「暂不定时间」，或者在汇总的「无时间」组里直接输入，就是一件想做、还没定时间的事：可以选分类、写地点和备注，打勾完成，双击修改。想好时间后点「安排时间」，填上日期就变成日历里的正常日程，并从待定列表里移走。待定事项保存在数据文件夹（`calendar/undated.json`），随同步。
- **Kero 文献助手（Chrome 插件）**：在期刊、会议、arXiv、OpenReview 的论文页或直接打开的 PDF 上点插件图标，自动识别标题、作者、期刊 / 会议、年份、DOI / arXiv，可以先改一下、选收藏夹、加标签，点「保存到 Kero」，论文信息和 PDF 全文一起进文献库。
  - PDF 用浏览器自己的登录状态下载，学校订阅的期刊也能下；PDF 在别的网站时插件会先请你允许。
  - 已经在库里的论文会提示，可以只补上 PDF；缺的信息 Kero 用 DOI / arXiv 自动补全，只有 PDF 时自动识别。
  - 插件只和你电脑上的 Kero 通信（本机 127.0.0.1），Kero 只接受浏览器插件的请求；可以在「设置 → 浏览器插件」关闭。
  - **安装**：Kero「设置 → 浏览器插件」→「保存插件文件夹」，然后在 Chrome 打开 `chrome://extensions`，打开右上角「开发者模式」，点「加载已解压的扩展程序」选这个文件夹。上架 Chrome 网上应用店后可以一键添加。Edge 等 Chromium 浏览器也能用。

**English**
- **Pick the category when creating an event**: both the quick bubble and the full dialog have the category, so there's no need to change it afterwards. Kero preselects one from your keyword rules and the calendar's default (a title with "group meeting" → Meeting); change or clear it. For a repeating event it applies to the whole series.
- **Schedule summary**: a new "Summary" view in the calendar groups what's coming into sections you can open and close — overdue (last 30 days, not ticked), today, this week, this month, later, and no time yet. Each event says "in 3 days", "tomorrow", "in 2 h", "now"…; a repeating event shows only its next time. Filter by category; click to open the event. Submission deadlines are included.
- **Events without a time (to-dos)**: tick "No time yet" when creating an event, or type one into the summary's "No time yet" section — something you want to do but haven't scheduled. It can have a category, a place and notes; tick it done, double-click to edit. When you know when, "Schedule" gives it a date and it becomes a normal calendar event and leaves the list. The list lives in your data folder (`calendar/undated.json`) and syncs.
- **Kero Connector (Chrome extension)**: on a paper's page — a journal, a conference, arXiv, OpenReview — or a PDF, click the extension: the title, authors, venue, year and DOI / arXiv id are recognised; fix them, pick a collection, add tags, and "Save to Kero" puts the details and the full-text PDF into your library.
  - The PDF is downloaded with the browser's own sign-ins, so your institution's subscriptions work; a PDF on another site asks for permission first.
  - Papers already in the library are flagged (add just the PDF); missing details are filled from the DOI / arXiv id, and a bare PDF is identified automatically.
  - The extension only talks to Kero on your own computer (127.0.0.1), and Kero only accepts requests from browser extensions; turn it off in Settings → Browser extension.
  - **Install**: in Kero, Settings → Browser extension → "Save the extension folder"; then in Chrome open `chrome://extensions`, turn on Developer mode (top right), click "Load unpacked" and pick that folder. Once it's on the Chrome Web Store it's one click. Edge and other Chromium browsers work too.

**日本語**：予定の新規作成時にカテゴリーを選べるように（キーワードのルールとカレンダーの既定から自動で選択、繰り返し予定はシリーズ全体に適用）、カレンダーに「まとめ」ビューを追加（期限切れ・今日・1週間以内・1か月以内・1か月以降・時間未定に分けて「あと◯日」を表示）、時間未定の予定（ToDo）を作成して後から日時を決められるように、Chrome 拡張機能「Kero Connector」でページ上の論文の情報と PDF 全文をワンクリックで文献ライブラリに保存できるように（設定 → ブラウザ拡張 からフォルダーを保存し、chrome://extensions で「パッケージ化されていない拡張機能を読み込む」）しました。

**한국어**: 새 일정을 만들 때 분류를 바로 고를 수 있습니다(키워드 규칙과 캘린더 기본값으로 자동 선택, 반복 일정은 시리즈 전체에 적용). 캘린더에 '요약' 보기 추가(지난 일정·오늘·일주일 이내·한 달 이내·한 달 이후·시간 미정으로 나누고 'n일 남음' 표시), 시간 미정 일정(할 일)을 만들고 나중에 날짜를 정할 수 있습니다. Chrome 확장 프로그램 'Kero Connector'로 페이지의 논문 정보와 PDF 전문을 한 번에 문헌 라이브러리에 저장합니다(설정 → 브라우저 확장에서 폴더를 저장한 뒤 chrome://extensions에서 '압축해제된 확장 프로그램을 로드').

## Kero 0.17.0 — 项目里的「我的论文」：版本、批注与问题、版本对比

**中文**
- **项目新标签页「论文」**：项目要产出的论文放在这里，一个项目可以有多篇（会议论文、期刊扩展版、学位论文的一章……）。每篇论文有目标期刊 / 会议（可以从「关注」里选）、状态、作者、Overleaf 链接和笔记。
- **版本**：把 PDF 和源文件一起拖进来就是一个新版本（v1、v2……）。源文件可以是 LaTeX 文件夹（自动打包成 zip，去掉 .aux、.log、.synctex.gz 等编译文件）、Overleaf 下载的 Source zip 或 Word 文件，还可以附补充材料。每一版写明名称（初稿、投稿版、R1 修改稿……）、日期、改了什么，可以标「投稿版 / 预印本 / 录用版 / 终稿」，可以记下对应的 Git 提交。重复上传同一个 PDF 会提示。zip 和 Word 里的文件可以直接查看，不用解压。所有版本都随数据文件夹同步，超过 95 MB 的文件会提醒。
- **PDF 标注 + 问题清单**：每个版本用 Kero 的 PDF 阅读器打开，可以高亮、批注；PDF 下方是这一版的问题 / 意见列表。选中一段文字或框出一块区域（图、表、公式）点「提问」，问题就定位在那里，点问题跳回去；每条有提出人、待处理 / 已处理 / 不改、回复。上传新版本时，没处理完的问题可以带过去，Kero 按原来选中的文字在新版本里重新找位置，找不到的标「需要重新定位」。问题清单可以导出成回复信草稿。
- **版本对比**：任选两个版本，只看改动的部分，换行、分页、字体等排版变化不算。
  - 文字：按段落对比，新增绿色、删除红色，标出两版的页码，点一下跳过去。
  - 图表：按图注对应，图编号变了也能对上；把图画出来比较，变化的地方框出来；新增、删除的图表单独列出。
  - 源文件：两版都有源文件时，对比 .tex（Word 按段落）的改动，并列出改过的图片文件。
- **从本地文件取新版本**：给论文关联 LaTeX 编译出的 PDF 和源文件夹（或 Word 文件），文件更新后会提示「有更新」，一键保存为新版本（不会自动保存；只在这台电脑上记住）。Overleaf 的项目下载 PDF 和 Source 拖进来即可；用 Overleaf 的 GitHub 同步时，也可以直接从 GitHub 仓库取源文件。
- **链接和打通**：笔记里的 `[[` 链接能找到论文和版本（`kero://manuscript/…`，可以带版本和页码）；研究故事线的方框可以关联论文或它的某个版本；全局搜索能搜到论文和每版的修改说明；论文页面一键「投稿到……」新建投稿记录并把当前版本标为投稿版，投稿页能看到这篇论文的版本、直接上传修改稿，时间线的每一步可以对应到版本；代码标签页里提交旁边显示对应的论文版本。
- **修复：项目「实验」表格的「结果」一列错位**：现在和同一行对齐；太长时显示两行加省略号，鼠标停上去看全文。

**English**
- **A new "My papers" tab in projects** for the papers a project produces — several per project (a conference paper, the journal extension, a thesis chapter…), each with its target venue (pick from your watch list), status, authors, Overleaf link and notes.
- **Versions**: drop the PDF together with its sources and that's a new version (v1, v2…). Sources can be a LaTeX folder (zipped without build files such as .aux, .log, .synctex.gz), Overleaf's Source zip or a Word file, plus supplements. Each version has a name (first draft, submitted, R1 revision…), a date, what changed, marks (submitted / preprint / accepted / final) and optionally its Git commit. The same PDF uploaded twice is flagged. Files inside zips and .docx open without unpacking. All versions sync with the data folder; files over 95 MB are flagged.
- **PDF annotations and a question list**: each version opens in Kero's PDF reader with highlights and notes, and the version's questions / comments sit below the PDF. Select text or draw a box (a figure, a table, an equation) and click Question to pin it there; clicking the question jumps back. Each has who raised it, open / done / won't change, and a reply. Open questions can be carried over to a new version: Kero finds their quoted text again and marks the ones it can't find. The list exports as a response-letter draft.
- **Comparing versions**: pick any two and see only what changed — line breaks, page breaks and fonts don't count. Text by paragraph (added in green, removed in red, with both versions' pages); figures and tables matched by caption (renumbering is fine), compared as pictures with the changed areas boxed, added / removed ones listed; and the .tex sources (Word by paragraph) plus changed figure files when both versions have sources.
- **New versions from local files**: link the PDF LaTeX compiles and the source folder (or a Word file); when they change Kero says so and saves a new version in one click (never automatically; remembered per computer). From Overleaf, drop the downloaded PDF and Source zip; with Overleaf's GitHub sync the source can come straight from the repository.
- **Links everywhere**: `[[` links in notes find papers and versions (`kero://manuscript/…`, with version and page); research-story boxes link to a paper or one of its versions; search finds papers and each version's notes; "Submit to …" creates the submission and marks the current version; a submission shows the paper's versions, takes a revision upload and maps each timeline step to a version; the code tab shows which paper version a commit is.
- **Fixed: the Result column of a project's experiment table was out of line** with the rest of the row. Long results show two lines with an ellipsis; hover for the whole text.

## Kero 0.16.0 — 重复日程、点击新建、期刊影响因子、关注期刊 / 会议、邮件附件与签名、新白噪音

**中文**
- **修复：崩溃**：刚打开 Kero 就插入大图片、或连续改实验状态时可能崩溃。图片现在在 Kero 的原生部分解码、缩小（长边 2560 像素，按拍摄方向转正）后再保存，界面不再处理大图；多张图片排队处理；同一条笔记的保存按顺序进行、不再互相冲突；搜索、关系图在专门的线程里等待索引；Kero 只允许开一个（再次打开会切到已经开着的窗口）。
- **修复：表格里的图片 / 视频消失**：单元格里的图片和视频现在会正确保存（以前存成了空格子；单元格里有文字又有图时整张表会变成 `[table]`）。
- **图片 / 视频并排**：工具栏「并排插入」一次选多张，或者在图片的小工具栏点「并排」和上一张排在一起；可以拖动调整每张的宽度、「等宽」「拆开」。存成同一行连续的几张图，其他 Markdown 软件也能看。
- **重复日程**：新建日程时可以设每天 / 每周几 / 每月几号、第几个星期几、最后一天 / 每年，每隔几天 / 周 / 月，到某天为止或重复几次；下面一句话说明规则并列出接下来几次。手机版也可以。日程详情加了「删除」，重复日程可以只删这一次或删整个系列。
- **在日历上点哪里建哪里**：周视图单击空白处出现一个 1 小时的日程块（按住拖动选时间段），旁边弹出小窗口：写标题回车就建好，「更多选项」打开完整的新建窗口；月视图单击某一天 / 拖过几天建全天日程。
- **按影响因子排序**：文献排序多了「影响因子」，期刊名旁边显示 IF。官方 IF（JCR）不能自动获取，「期刊指标」里可以填官方数值；没填时显示 OpenAlex 的「2 年平均被引」（≈ IF，开放数据），可以一键补全、手动纠正匹配、合并同一期刊的不同写法。
- **关注目标期刊 / 会议**：投稿页的新「关注」栏，搜索期刊（OpenAlex）或会议（ccf-deadlines）后关注，也可以粘贴官网链接。会议的摘要 / 投稿 / 通知等日期自动填好，按原时区换算成本地时间，每周更新、有变化会标出；期刊可以加特刊的截止日期；「开始投稿」直接新建投稿记录。所有截止日期显示在日历（单独的「投稿截止」图层）、「今天」页和手机里，也可以写进 Google 日历的「Kero 投稿」日历。
- **邮件**：可以加附件（选择或拖进写信窗口），转发时带上原附件，加了密送；每个账号可以设签名（也可以从 Gmail 导入），新邮件自动加在最后、回复时放在引用的原文上面；写了一半关掉的邮件会存在本机，下次写信时可以恢复。
- **专注的声音**：重新做了一套声音（第一次播放时从 Kero 官网下载，每个约 0.7 MB，之后离线可用）：小雨、大雨雷声、海浪、溪流、篝火、风声、夏夜虫鸣和棕 / 粉 / 白噪音，可以同时开几个、各自调音量，选的时候能试听；可以添加自己的音频文件（随同步）、网络音频 / 电台地址，或者歌单链接（在浏览器 / App 里打开）；结束提示音可选钟声、木鱼、鸟鸣或无。

**English**
- **Fixed: crashes** when inserting a big image right after opening Kero, or changing an experiment's status repeatedly. Images are now decoded and shrunk natively (long side 2560 px, turned upright from the camera's orientation) instead of in the web view, one at a time; saves of a note run in order; searches and the graph panel wait for the index on their own threads; and only one Kero runs at a time.
- **Fixed: images and videos in table cells disappeared** after leaving the page (cells were saved empty; a cell with text and an image turned the whole table into "[table]").
- **Images and videos side by side**: "Insert side by side" picks several at once, or "Side by side" on an image joins it with the one before; drag the widths, "Equal widths", "Take out". Saved as images on one line, readable in other Markdown apps.
- **Repeating events**: daily, weekly on chosen days, monthly (a day, the nth weekday or the last day), yearly, every N, until a date or N times, with the rule in words and the next dates — on the iPhone too. Event details can delete an event, or one occurrence / the whole series.
- **Click to create on the calendar**: click an empty spot in the week view for a one-hour event there (or drag a time range); a small bubble takes the title — Enter saves, "More options" opens the full dialog. In the month view click a day or drag over days for all-day events.
- **Sort by impact factor**: a new library sort, with the IF next to the venue. The official JCR value can't be fetched, so you can type it in "Journal metrics"; otherwise Kero shows OpenAlex's 2-year mean citedness (≈ IF, open data) — filled in one click, matches fixable by hand, spellings mergeable.
- **Watch journals and conferences**: Submissions → Watching. Follow journals (OpenAlex) or conferences (ccf-deadlines), or paste a homepage link; conference deadlines fill in by themselves in your local time (original time zone shown), refresh weekly and flag changes; add special issues to journals; "Start a submission" from any of them. All deadlines show in the calendar (a "Submission deadlines" layer), on Today and on the iPhone, and can be copied to a "Kero 投稿" Google calendar.
- **Mail**: attachments (pick or drag into the compose window), forwarding with the original attachments, Bcc, a signature per account (importable from Gmail) added to new mail and above the quote in replies, and an unsent draft kept on this computer.
- **Focus sounds**: a new set (downloaded from Kero's website the first time each plays, about 0.7 MB each, then offline) — light rain, storm, waves, stream, fireplace, wind, summer night, brown / pink / white noise — that can play together at their own levels, with a preview while picking; add your own audio files (synced), audio / radio stream links, or playlist links (opened in the browser or their app); the end sound can be a bell, a wood block, birds or nothing.

**日本語**：起動直後の大きな画像の挿入や実験ステータス変更でのクラッシュを修正（画像はネイティブ側で縮小、保存の順序化、二重起動の防止）、表のセル内の画像・動画が消える不具合を修正、画像・動画の横並び、繰り返し予定（毎週・毎月末・毎年など、終了日／回数、iPhone 版も）と予定の削除、カレンダーをクリック／ドラッグしてその場で予定を作成、インパクトファクター順の並べ替え（公式 IF は手入力、未入力なら OpenAlex の近似値）、投稿先ジャーナル・会議のフォロー（会議の締切を自動取得・現地時間で表示、カレンダーと「今日」に表示、Google カレンダーにも書き込み可）、メールの添付・転送・Bcc・署名・下書き、集中モードの新しい環境音（重ねて再生、自分の音声ファイルやネットラジオ、終了音の選択）を追加しました。

**한국어**: 실행 직후 큰 이미지 삽입이나 실험 상태 변경 시 앱이 종료되던 문제 수정(이미지를 네이티브에서 축소, 저장 순서 보장, 중복 실행 방지), 표 셀 안의 이미지·동영상이 사라지던 문제 수정, 이미지·동영상 나란히 배치, 반복 일정(매주·매월 말일·매년 등, 종료일/횟수, iPhone 포함)과 일정 삭제, 캘린더를 클릭·드래그해 그 자리에서 일정 만들기, 임팩트 팩터 순 정렬(공식 IF는 직접 입력, 없으면 OpenAlex 근사값), 투고할 저널·학회 관심 등록(학회 마감일 자동 입력·현지 시간 표시, 캘린더와 '오늘'에 표시, Google 캘린더 기록 가능), 메일 첨부·전달·숨은 참조·서명·초안, 집중 모드의 새 환경음(겹쳐 재생, 내 오디오 파일·인터넷 라디오, 종료음 선택)을 추가했습니다.

## Kero 0.15.1 — 修复独立窗口崩溃，招聘常驻侧栏

**中文**
- **修复：在新窗口打开笔记时 Kero 崩溃**（会议页「新窗口」按钮等）。窗口现在在后台线程里创建，和桌面总览窗口一样；打不开时会提示原因，不会崩溃。连点两次也只开一个窗口。
- **招聘**不再放在「实验功能」里，侧栏里直接有「招聘」（在「投稿」下面），设置里的开关去掉了。

**English**
- **Fixed: Kero crashed when opening a note in its own window** (the Window button on meetings and elsewhere). The window is now made off the command thread, like the desktop overview; if it can't open you get a message instead of a crash, and a double click opens one window.
- **Jobs** is no longer a Labs feature: it's in the sidebar (under Submissions) for everyone, and the Settings switch is gone.

**日本語**：ノートを別ウィンドウで開くとクラッシュする不具合を修正しました。「求人」は試験機能ではなくなり、サイドバーに常に表示されます。

**한국어**: 노트를 별도 창으로 열 때 앱이 종료되던 문제를 고쳤습니다. '채용'은 실험 기능에서 빠져 사이드바에 항상 표시됩니다.

## Kero 0.15.0 — 笔记文件夹、独立窗口、专注记入日历、跨天日程

**中文**
- **笔记本：自定义分类和多层文件夹**：除了「页面 / 实验 / 会议」，可以新建自己的分类（里面可以混放页面、实验和会议），分类里可以一层层建文件夹；内置的三个分类可以改名、隐藏（笔记不会删除）。左侧树可以按标题筛选，⇧ / ⌘ 多选后一起移动。
- **拖动笔记（桌面版终于能拖了）**：拖到一条笔记的上 / 下边缘调整顺序，拖到中间变成它的子页面；拖到左侧项目列表里的某个项目，就移到那个项目的笔记本顶层（图片和附件一起复制、链接自动改好，可以撤销）。右键「移动到…」可以选具体位置。答辩准备的拖动排序也修好了。
- **任意笔记在独立窗口打开**：会议页标题栏的「新窗口」按钮（其他笔记在右键菜单和标题栏），开会时主窗口查实验数据、图和论文，小窗口记要点。小窗口可以置顶、一键插入主窗口正在看的笔记或论文页的链接、显示会议进行了多久、「收回主窗口」；里面点的链接在主窗口打开。笔记在小窗口里编辑时，主窗口显示实时更新的只读预览。窗口大小和位置按笔记类型记住。
- **会议快捷键**：⌘↵ / Ctrl+Enter 新增一条待办，⌘⇧D / Ctrl+Shift+D 新增一条决定。
- **研究故事线**：方框四边都能连箭头、数量不限；箭头默认是自动避开方框的圆角折线（可切换曲线 / 直线），可以设虚线（待验证）、双向或无箭头，拖动箭头两端改接到别的方框。一个方框可以关联多条笔记、整个文件夹和文献库里的论文，还可以加自己的标签（如「第 3 章」「待验证」），点标签只突出带这个标签的方框。「自动排列」沿箭头从左到右排好（可撤销）。笔记顶部会显示它出现在故事线的哪个方框，点一下跳过去。
- **专注结束后自动记入日历**：开始专注前选好分类，结束后日历里多一条带 🍅 的「已完成」日程，计入时间统计；连续的番茄合并成一条，也可以「记到正在进行的日程里」不新建。默认写进 Google 里单独的「Kero 专注」日历（离线时先在 Kero 里显示，联网后补写），也可以只在 Kero 里显示。结束时的提示里可以改分类或撤销。
- **跨多天的日程**：新建日程时可以选结束日期（休假、学会、出差），月视图里画成跨天的横条，周视图在全天栏，「今天」页显示「第 2 天 / 共 3 天」；在月视图拖选几天直接新建。跨天的全天日程默认不计入时间统计，可以在分类设置里按分类打开。
- **修复：日期输入**：投稿时间线等处输入日期时，打第一个数字后输入框失去焦点、日期乱跳的问题已修好（全应用的日期框都换成了新的输入方式：输完或停顿后才保存，Esc 恢复原值）。
- **招聘**：侧栏里的「招聘」（0.15.0 里要在「设置 → 通用 → 实验功能」打开，0.15.1 起直接显示）：记录博后、博士、RA 职位的单位、方向、截止日期、要求和申请进度（新发现 → 感兴趣 → 准备材料 → 已申请 → 面试 → offer / 被拒 / 放弃），按类型、国家、状态、「两周内截止」筛选，截止日期一键加进日历，「今天」页列出两周内截止的职位。还在测试，可以先加几条示例职位（虚构的单位）试用。
- **iPhone**：识别笔记本里的文件夹，能新建和显示跨天日程，也显示电脑上记录的专注日程。

**English**
- **Notebook categories and folders**: besides Pages / Experiments / Meetings, make your own categories (any kind of note can go in) with folders nested as deep as you like; the three built-in categories can be renamed or hidden (nothing is deleted). Filter the tree by title; ⇧ / ⌘ to pick several notes and move them together.
- **Drag notes — now in the desktop app too**: drop on the top / bottom edge of a note to reorder, in the middle to make it a sub-page, or on a project in the project list to move it there (images and attachments are copied, links rewritten, with undo). Right-click → Move to… picks an exact place. Dragging in Defense prep works again too.
- **Any note in its own window**: the Window button on a meeting (and in the menu and header of any note) keeps your notes beside the main window, which stays free for data, figures and papers. Keep it on top, insert a link to the note or paper page the main window shows, see how long the meeting has run, hand it back; links clicked there open in the main window, which shows a live read-only preview meanwhile. Window size and place are remembered per kind of note.
- **Meeting shortcuts**: ⌘↵ / Ctrl+Enter adds an action item, ⌘⇧D / Ctrl+Shift+D a decision.
- **Research story**: arrows from any side of a box, as many as you like; rounded right-angle arrows that route around boxes by default (or curves / straight), dashed for "to verify", two-way or no arrowhead, and drag an arrow's ends to reattach it. A box can link several notes, whole folders and papers from the library, and carry your own tags ("chapter 3", "to verify") — click a tag to highlight its boxes. Arrange lays the story out left to right along the arrows (with undo). A note shows which boxes it appears in; click to jump there.
- **Focus sessions become done events**: pick a category before you start; when the session ends a 🍅 event marked done appears in the calendar and counts in your time stats. Back-to-back sessions merge into one, or count a session in the event that's going on instead. Written to a separate "Kero 专注" Google calendar (shown in Kero while offline, written later) or kept in Kero only; change the category or undo from the notice.
- **Events over several days**: give a new event an end date (holidays, conferences, trips); the month view draws a bar across the days, the week view puts it in the all-day row, Today shows "day 2 of 3", and you can drag across days in the month view to create one. Multi-day all-day events don't count in time stats unless you turn that on for a category.
- **Fixed: typing dates**: date fields (submission timeline and everywhere else) no longer lose focus or jump after the first digit; a date is saved when you finish or pause, and Esc puts the old one back.
- **Jobs** in the sidebar (behind Settings → General → Labs in 0.15.0, always shown from 0.15.1): postdoc, PhD and RA positions with institution, fields, deadline, requirements and where you are in applying (new → interested → preparing → applied → interview → offer / rejected / dropped), filters by kind, country, status and "closing within 2 weeks", deadlines to the calendar, and positions closing soon on Today. Still a test — try it with a few sample postings (fictional institutions).
- **iPhone**: understands notebook folders, creates and shows multi-day events, and shows focus sessions recorded on the computer.

**日本語**：ノートの独自カテゴリと多階層フォルダ（既定カテゴリの名前変更・非表示、絞り込み、複数選択）、ノートのドラッグ（デスクトップ版でも動作。並べ替え・サブページ化・別プロジェクトへ移動、画像も一緒に、元に戻せる）、どのノートも別ウィンドウで開ける（常に手前、メインウィンドウの表示内容をリンク挿入、会議の経過時間、メインに戻す）、会議のショートカット（⌘↵ アクション、⌘⇧D 決定事項）、研究ストーリーの改良（四辺から何本でも矢印、ボックスを避ける折れ線、破線・双方向、端をドラッグで付け替え、複数ノート・フォルダ・論文のリンク、タグ、自動配置）、集中セッションを完了した予定としてカレンダーに記録（分類、連続セッションの統合、「Kero 集中」カレンダー）、複数日にわたる予定（月表示の帯、「2 日目 / 3 日間」）、日付入力の不具合修正、試験機能の求人ボード（ポスドク・博士・RA、既定オフ）、iPhone 版のフォルダ・複数日予定・集中予定の表示を追加しました。

**한국어**: 노트의 사용자 분류와 다단계 폴더(기본 분류 이름 바꾸기·숨기기, 필터, 여러 개 선택), 노트 드래그(데스크톱 앱에서도 동작. 순서 변경·하위 페이지·다른 프로젝트로 이동, 이미지 포함, 되돌리기), 모든 노트를 별도 창으로 열기(항상 위, 메인 창에 보이는 것 링크 삽입, 회의 경과 시간, 메인으로 돌려보내기), 회의 단축키(⌘↵ 실행 항목, ⌘⇧D 결정 사항), 연구 스토리 개선(네 변에서 개수 제한 없는 화살표, 상자를 피하는 꺾은선, 점선·양방향, 끝을 드래그해 다시 연결, 여러 노트·폴더·논문 연결, 태그, 자동 정렬), 집중 세션을 완료된 일정으로 캘린더에 기록(분류, 연속 세션 합치기, 'Kero 집중' 캘린더), 여러 날에 걸친 일정(월 보기의 막대, '2일째 / 3일'), 날짜 입력 버그 수정, 실험 기능 채용 게시판(박사후·박사·RA, 기본값 꺼짐), iPhone 앱의 폴더·여러 날 일정·집중 일정 표시를 추가했습니다.

## Kero 0.14.0 — 时间统计、子收藏夹、OneDrive / Dropbox 同步

**中文**
- **日程分类与时间统计**：日历里的日程可以分类（工作、学习、研究、会议、运动……分类和颜色可以自己改），勾选完成并填实际用时。每个日历可以设默认分类，也可以按标题关键词自动归类，重复日程一次设整个系列。日报侧栏一键确认今天的日程、看今天的时间并插入日报；周报里有本周按分类的时长、每天的堆叠图、和上周对比、完成率，可插入周报或导出 CSV；研究回顾的按月 / 按年视图有「时间分布」。分类和完成状态保存在数据文件夹，不会改 Google 日历。
- **子收藏夹**：收藏夹可以一层层往下分（右键「新建子收藏夹」，或把收藏夹拖到另一个上面），侧栏显示成可折叠的树；点上一级默认也显示子收藏夹里的论文，可切到「只看这一层」。删除时可以让子收藏夹移到上一级，或连同子收藏夹一起删除。
- **文献排序**：按添加时间、最近修改、最近打开、年份、标题、第一作者、期刊 / 会议、阅读状态排序，可切换升降序，点表头也能排序；每个收藏夹记住自己的排序；收藏夹里可以「手动」拖动论文排顺序；收藏夹本身也能拖动调整顺序或一键按名称排序。
- **OneDrive / Dropbox 同步**：「设置 → 同步」可以选 GitHub、OneDrive 或 Dropbox。登录后 Kero 只在网盘的「应用 / Kero」文件夹里保存数据（看不到你的其他文件），只同步改过的文件，冲突时两份都保留；网盘没有 GitHub 的 100 MB 单文件限制。
- **投稿时间线**：每个状态有开始和结束日期（结束默认是下一个状态开始的那天），时间线上方有一条按时长画的进度条，当前状态显示「第 N 天」；投稿列表也显示当前阶段的天数。上方的投稿日期 / 决定日期从时间线读取，改它就是改时间线。
- **侧栏**：「专注写作」移到侧栏顶部 Kero 标志旁，「设置」在最下面；侧栏右边框中间有一个小竖条按钮，可以把导航栏收成只有图标的窄条。

**English**
- **Calendar time by category**: give events a category (work, study, research, meetings, exercise… your own names and colours), tick them off and adjust the actual time. Calendars can have a default category, keyword rules sort events by title, and a repeating series is set once. The journal confirms today's events and shows (and inserts) today's time; the weekly report shows time per category, a stacked bar per day, the change from last week and the completion rate, with insert and CSV export; the monthly / yearly review adds "Where the time went". Stored in the data folder; Google Calendar is not changed.
- **Sub-collections**: collections nest to any depth (right-click → New sub-collection, or drag one collection onto another) and show as a tree; a parent shows its sub-collections' papers too, or "This level only". Deleting asks whether sub-collections move up or go too.
- **Library sorting**: date added, last modified, recently opened, year, title, first author, venue, reading status, ascending or descending, also by clicking column headers; each collection remembers its sort; a manual order you drag; collections themselves can be dragged or sorted by name.
- **OneDrive and Dropbox sync**: Settings → Sync offers GitHub, OneDrive or Dropbox. Kero only gets its own Apps / Kero folder in your drive, syncs changed files only and keeps both copies on conflicts — and there's no 100 MB file limit.
- **Submission timeline**: every status has a start and an end date (the end defaults to the next status's start), a duration bar above the timeline and "day N" for the current stage, also in the list. The submitted / decision dates at the top come from the timeline.
- **Sidebar**: Distraction-free moves next to the Kero logo, Settings is last, and a small handle in the middle of the sidebar's edge collapses it to icons.

**日本語**：予定の分類と時間の集計（分類・完了・実際の時間、カレンダーごとの既定やキーワードのルール、日報・週報・振り返りで分類ごとの時間、CSV 出力）、サブコレクション（何階層でも、ドラッグで入れ子、ツリー表示）、文献の並べ替えの追加と手動の並べ替え、OneDrive / Dropbox での同期（アプリフォルダだけを使用）、投稿タイムラインの開始日・終了日と所要日数、集中モードのボタンをサイドバー上部へ・サイドバーをアイコンだけに折りたたむボタンを追加しました。

**한국어**: 일정 분류와 시간 통계(분류·완료·실제 시간, 캘린더별 기본값과 키워드 규칙, 일지·주간 보고·회고의 분류별 시간, CSV 내보내기), 하위 컬렉션(단계 제한 없음, 드래그로 넣기, 트리 표시), 문헌 정렬 추가와 수동 정렬, OneDrive / Dropbox 동기화(앱 폴더만 사용), 투고 타임라인의 시작일·종료일과 소요 일수, 집중 모드 버튼을 사이드바 위로·사이드바를 아이콘만 보이게 접는 버튼을 추가했습니다.

## Kero 0.13.0 — 专注写作、研究故事线、答辩准备

**中文**
- **专注写作**：日报、周报、项目笔记、实验、会议和课堂笔记的标题栏有「专注」按钮（或侧栏底部，⌘\ / Ctrl+\），一键隐藏导航栏和所有侧栏，只留正在写的内容；右上角可以切换全屏，Esc 退出。取代了原来的「收起导航栏」。
- **项目概览更丰富**：新增「实验」卡片（计划中 / 进行中 / 完成 / 失败 的数量和最近的实验）和「会议」卡片（下次会议、未完成的待办、最近的会议），点一下直接打开。
- **研究故事线（流程图）**：在概览里用方框和箭头讲清楚这项研究——背景 → 空白 → 研究问题 → 假设 → 方法 → 实验 → 结果 → 意义。方框可拖动、连线可加说明（「因此」「验证」），可以关联到笔记本里的页面或实验；可以从模板开始，也可以放大全屏编辑；AI 帮你检查逻辑链哪里薄弱。
- **研究问题 & 答辩准备**：单独的一栏记录自己、审稿人或答辩委员可能会问的问题和你的回答，标记 待回答 / 草稿 / 已准备，拖动排序、按状态筛选，看准备进度；AI 扮演答辩委员出题（一键全部加入），也可以点评你的回答或帮你起草。
- **笔记本分区**：页面、实验、会议分成三个分区，各自可以新建、折叠；条目在分区内拖动排序或嵌套，分区本身也能拖动调整上下顺序。新会议排在最上面。
- **去掉了「地点」地图功能**（不再访问 OpenStreetMap）。

**English**
- **Focus mode** for writing: a button on the journal, weekly report, notebook pages, experiments, meetings and lecture notes (and "Distraction-free" at the bottom of the sidebar, ⌘\ / Ctrl+\) hides the sidebar and every side panel; go full screen from the corner, Esc to leave. Replaces "collapse sidebar".
- **Richer project overview**: an Experiments card (planned / running / done / failed and the latest runs) and a Meetings card (next meeting, open action items, recent meetings).
- **Research story flowchart**: tell the story of the work with boxes and arrows — background → gap → question → hypothesis → method → experiment → result → impact. Drag boxes, label links, link boxes to notebook pages or experiments, start from a template, edit full size, and let AI check the logic for weak links.
- **Questions & defense prep**: the questions you, a reviewer or the committee might ask, with your answers, marked open / draft / ready, drag to reorder, filter, track progress; AI plays the committee and asks questions, reviews your answers or drafts one.
- **Notebook sections**: pages, experiments and meetings each get a section; drag items within a section to reorder or nest them, and drag the sections themselves to reorder. New meetings go on top.
- **Places (maps) removed** — Kero no longer contacts OpenStreetMap.

**日本語**：集中モード（サイドバーをすべて隠して書くことに集中、全画面にも。⌘\ / Ctrl+\、Esc で終了）、プロジェクト概要に実験・会議のカード、研究ストーリーの流れ図（背景 → 課題 → 問い → 仮説 → 手法 → 実験 → 結果 → 意義、ページへのリンク、テンプレート、AI で論理チェック）、想定問答・審査準備（状態・並べ替え・進捗、AI が審査員として質問・講評・下書き）、ノートのページ／実験／会議のセクション分け（項目もセクションもドラッグで並べ替え）を追加し、スポット（地図）機能を廃止しました。

**한국어**: 집중 모드(사이드바를 모두 숨기고 글쓰기에 집중, 전체 화면 가능, ⌘\ / Ctrl+\, Esc로 종료), 프로젝트 개요의 실험·회의 카드, 연구 스토리 흐름도(배경 → 공백 → 질문 → 가설 → 방법 → 실험 → 결과 → 의의, 페이지 연결, 템플릿, AI 논리 점검), 예상 질문 & 디펜스 준비(상태·순서 변경·진행률, AI가 심사위원으로 질문·검토·초안 작성), 노트의 페이지/실험/회의 섹션 분리(항목과 섹션 모두 드래그로 정렬)를 추가하고 장소(지도) 기능을 없앴습니다.

## Kero 0.12.0 — 会议、课程、地点、论文图谱、韩语

**中文**
- **修复：投稿时间线**：切换状态不再重复追加；时间线每一条都能改日期、状态、备注，也能删除或补记以前的节点；当前状态、投稿日期和决定日期按时间线自动得出。
- **Google 账号设置说明**：步骤改成 Google Auth Platform 的新界面，重点说明「目标对象 → 测试用户」要把每个登录的账号加进去；出现 access_denied 时有直接打开设置的按钮。
- **项目会议记录**：笔记本里新增会议页面（📅）——日期时间、类型（组会 / 导师面谈 / 合作讨论，可自定义模板）、参会人、地点或会议链接、议程、决定、待办（负责人、截止日期，一键变成看板卡片）、下次会议；可以从当天的日历日程自动填写，AI 整理纪要。项目新增「会议」标签页，汇总所有未完成的待办。
- **课程**（侧栏新增）：课程信息和上课时间，自动列出每一讲并各有笔记页；课本、讲义放在课程文件夹里阅读，可高亮、加书签、复制某一页的链接贴进笔记；作业和考试（截止、状态、分数）；一周课表；上课时间一键加到 Google 日历（每周重复）；AI 根据笔记整理复习提纲、出练习题。
- **地点**（侧栏新增）：OpenStreetMap 地图上记录美食、咖啡、书店、会场……可打标签（emoji 图钉）、标记想去 / 去过、评分、价位、备注和照片；按名称搜索、粘贴 Google Maps 链接或在地图上点选；去过的日子关联当天的日报。
- **论文图谱**：文献库的图谱只显示论文——引用画成箭头，有共同作者的论文用虚线相连，按收藏夹分区（一篇论文属于多个收藏夹时画成多色并放在它们之间）；可按收藏夹、状态、年份筛选。保留「显示笔记」开关切换到完整的知识图谱。
- **投稿 → 排行榜**：内嵌 RoboAtlas（T-RO、IJRR、Science Robotics 的机构、国家、作者排名），也可以添加其他排行榜网址。
- **日报 / 周报导出 PDF**：一天、周报、周报 + 本周日报（附录）、一周或任意日期范围的日报；正式（姓名、单位、页眉、页码）或简洁版式，A4 / Letter，先预览再用系统打印对话框「存储为 PDF」。
- **编辑器**：表格可以增删行列（工具栏、右键菜单、插入时选行列数）；图片拖动调整大小或选 25% / 50% / 75% / 100%、居中；**LaTeX 公式**：`$…$` 行内、`$$…$$` 独立公式（KaTeX，离线），可在设置里定义宏。
- **侧栏可拖动、可收起**：各页面的第二栏拖动调宽度、双击恢复、可收起；主导航栏可以收成图标（⌘\ / Ctrl+\）。
- **한국어**：界面全部文字、日期格式、日报 / 周报 / 会议模板加入韩语，设置 → 语言里可选。
- **同步更安全**：GitHub 同步只允许私有、且不是代码仓库的仓库，连接时和每次同步前都会检查。
- 「今天」页显示今天的课、近期作业考试和快到期的会议待办。

**English**
- **Fixed: submission timeline** — changing the status no longer stacks duplicate entries; every entry's date, status and note can be edited or deleted, past steps can be added, and the status and dates follow the timeline.
- **Google setup**: steps updated for Google Auth Platform, highlighting Audience → Test users; a button opens it when sign-in fails with access_denied.
- **Meeting notes in projects**: meeting pages with date, type (with templates), attendees, place or link, agenda, decisions, action items (owner, due date, one click to a board card) and the next meeting; fill from a calendar event; AI minutes. A Meetings tab gathers open action items.
- **Courses** (new): class times and a notes page per lecture, textbooks and slides with highlights, bookmarks and page links, assignments and exams, a weekly timetable, class times to Google Calendar, AI review outlines and practice questions.
- **Places** (new): an OpenStreetMap map of restaurants, cafés, bookshops and venues with emoji tags, want / been, rating, price, notes and photos; search, paste a Google Maps link or pick on the map; visits link to the journal.
- **Paper graph**: Library → Graph shows papers only — citation arrows, dashed links for shared authors, collections as coloured areas (papers in several collections sit between them); "Show notes" switches to the full knowledge graph.
- **Submissions → Rankings**: RoboAtlas inside Kero, plus any ranking sites you add.
- **PDF export** of a day, the weekly report (optionally with the week's journal as an appendix) or a date range; formal or simple layout, A4 / Letter, preview, saved through the system print dialog.
- **Editor**: add / remove table rows and columns, resize images by dragging or by percentage, LaTeX math with `$…$` and `$$…$$` (KaTeX, offline) and your own macros.
- **Resizable, collapsible side panels**; the main sidebar can shrink to icons (⌘\ / Ctrl+\).
- **Korean** interface, date formats and templates.
- **Safer sync**: GitHub sync refuses public repositories and code repositories.
- Today shows today's classes, coursework due soon and meeting action items.

**日本語**：投稿タイムラインの修正（重複しない・日付の編集・削除・追加）、Google 設定手順の更新（対象 → テストユーザー）、プロジェクトの議事録（ToDo をボードのカードに、カレンダーから入力、AI で整理）、授業（毎回のノート・教科書・課題と試験・時間割）、スポット（OpenStreetMap の地図、タグ・評価・訪問日）、論文グラフ（引用・共著・コレクション）、投稿のランキング（RoboAtlas）、日報・週報の PDF 出力、表の行列編集・画像サイズ変更・LaTeX 数式、サイドバーの幅変更と折りたたみ、韓国語、非公開リポジトリだけに同期する安全対策を追加しました。

**한국어**: 투고 타임라인 수정(중복 없음, 날짜 편집·삭제·추가), Google 설정 안내 업데이트(대상 → 테스트 사용자), 프로젝트 회의록(할 일을 보드 카드로, 캘린더에서 입력, AI 정리), 수업(회차별 노트, 교재, 과제·시험, 시간표), 장소(OpenStreetMap 지도, 태그·평점·방문일), 논문 그래프(인용·공동 저자·컬렉션), 투고 랭킹(RoboAtlas), 일지·주간 보고 PDF 내보내기, 표 행·열 편집, 이미지 크기 조절, LaTeX 수식, 사이드바 너비 조절·접기, 한국어 지원, 비공개 저장소에만 동기화하는 안전장치를 추가했습니다.

## Kero 0.11.0 — 报销管理

**中文**
- **报销**（侧栏新增）：记录买的实验耗材、试剂、设备、书籍、会议注册费等——花了多少、谁付的钱（我垫付 / 公费支付）、关联项目和经费来源，可以分项填写明细自动合计。
- **报销材料清单**：每笔记录自带需要准备的材料（例如 领收书、纳品书、付款凭证；公费支付时是 报价单、纳品书、请求书），可在设置里修改默认清单。收据、发票的 PDF 或照片可以直接拖到对应的材料上，附件保存在数据文件夹（`expenses/`），随同步，删除记录时一起移到回收站。
- **进度**：未提交 → 已提交 → 已审批 → 已到账，另有「被退回」和「自费（不报销）」；切换状态时自动填日期，到账时可以填实际到账金额。缺材料的记录会标出来。
- **汇总**：顶部显示待报销（所有还没拿回来的钱，分未提交 / 审批中）、本期总花费、我垫付的、已到账、自费和公费支付金额，以及我垫付的钱的进度条；按本月 / 上月 / 本财年（日本默认 4 月开始）/ 全部筛选，也可以按项目、经费筛选和搜索。右侧显示按类别、项目、经费来源的支出分布。
- **批量处理**：勾选几笔一起标记为已提交并填写报销单号，或导出 CSV（Excel 可直接打开）给财务。
- **从邮件创建**：在订单确认邮件里点 🧾，自动填好物品、店铺、日期和金额，邮件里的 PDF / 图片附件直接保存为报销材料。
- 「今天」页提示待报销金额和被退回的记录；项目概览显示项目的支出和待报销。
- 「今天」页的未读邮件只列出完整显示的邮件分组（折叠或隐藏的推广、社交等不再出现），AI 晨报也一样。

**English**
- **Reimbursements** (new in the sidebar): track lab purchases — amount, who paid (you or the lab), project, budget, optional line items.
- **Documents checklist** per purchase (receipt, delivery note, proof of payment… configurable), with PDFs and photos dragged onto each document; attachments live in the data folder and sync.
- **Progress**: not submitted → submitted → approved → reimbursed, plus returned and self-paid; dates fill in automatically; missing documents are flagged.
- **Totals**: owed to you (not submitted / in process), total spent, paid by you, reimbursed, self-paid and lab-paid for the month, fiscal year or all time, a progress bar, and breakdowns by category, project and budget.
- Bulk status and claim numbers, CSV export for the accounting office, and 🧾 in Mail turns an order confirmation into a record with its attachments.
- Today shows what is still owed; the project overview shows the project's spending.
- Today's unread mail (and the AI brief) only lists mail groups that are shown in full.

**日本語**：立替精算を追加しました。購入した消耗品などの金額・支払い（立替／公費）・プロジェクト・予算・明細、必要書類のチェックリストと添付（ドラッグで追加）、提出〜入金までの進行状況、未精算額・支出合計・入金済み・自己負担の集計（年度は 4 月始まり）、まとめて提出済みにする、CSV 書き出し、メールの注文確認から作成。

## Kero 0.10.0

**中文**
- **项目连接 GitHub 仓库**：项目里新增「代码」标签页，填写仓库地址或从自己的仓库里选一个，就能看到最近的提交（附 4 周活跃度）、Issue、PR、发布版本和 README；项目概览里有代码卡片，实验记录的「代码版本」可以直接从最近的提交里选，并在 GitHub 上打开。公开仓库直接可用，私有仓库沿用「设置 → 同步」里连接的 GitHub 账号。Kero 只读取，不会改动仓库。
- **日历纪念日 emoji**：在日报里点日期旁的按钮，给重要的日子加一个 emoji 和说明（论文被接收、生日……），日历上直接显示；可以设为每年提醒，「今天」页会提前 7 天提示周年纪念。保存在数据文件夹（`journal/marks.json`），随同步。
- **邮件不用每次重新加载**：进入邮件立刻显示上次的列表，后台再更新；最近读过的邮件和收件箱前几封会提前缓存，点开就能看。缓存只保存在这台电脑上。
- **新邮件桌面通知**：Kero 运行时（包括关掉窗口留在托盘 / 菜单栏时）每 3 分钟检查一次新邮件并发送桌面通知，侧栏「邮件」显示新邮件数。只通知开启了 🔔 的分组，正在看邮件时不打扰；可以在「设置 → 账号」或邮件里的「分组与通知」中关闭或调整间隔。
- **邮件分组**：收件箱按「主要 / 学术 / 通知 / 论坛 / 社交 / 推广」分组显示，每个分组可以设为显示、折叠（只显示一行摘要）或隐藏。学术邮件按大学域名、出版社和投稿系统、Google Scholar 和关键词自动识别；可以新建分组、设置规则（发件人、域名、主题、收件人、邮件列表、Gmail 分类、群发邮件），也可以在邮件右上角一键「归入分组」（某个地址或整个域名）。分组设置保存在数据文件夹，多台电脑共用。
- 账号登录已取消，仍然是一个许可证对应一台电脑。

**English**
- **Projects ↔ GitHub**: a Code tab with recent commits (4-week activity), issues, pull requests, releases and the README; a code card on the project overview; pick an experiment's code version from recent commits. Public repositories work right away; private ones use the GitHub account connected for sync. Read-only.
- **Emoji for special days** in the journal calendar, with yearly anniversary reminders on Today.
- **Mail opens instantly**: cached lists and recently read messages, refreshed in the background (the cache stays on this computer).
- **New-mail notifications** while Kero runs (also from the tray / menu bar) and a badge on Mail; only groups with 🔔 on, and quiet while you're reading mail.
- **Mail groups**: Primary / Academic / Updates / Forums / Social / Promotions, each shown, collapsed or hidden; academic mail recognized by university domains, publishers, submission systems and keywords; your own groups and rules; "Move to group" for one sender or a whole domain. Groups sync with the data folder.
- Kero accounts were removed: still one beta license per computer.

**日本語**：プロジェクトと GitHub リポジトリの連携（コミット、Issue、PR、リリース、README）、日報カレンダーの記念日絵文字と毎年のリマインド、メールのキャッシュ（すぐに開く）、新着メールのデスクトップ通知、メールのグループ分け（メイン／学術／通知／フォーラム／ソーシャル／プロモーション。表示・折りたたみ・非表示、独自のルール、差出人の振り分け）を追加しました。アカウント機能は廃止し、引き続き 1 ライセンス 1 台です。

## Kero 0.9.0

**中文**
- **知识图谱**（文献库 → 图谱）：像 Obsidian 一样把文献、笔记页、灵感、日报、周报、项目和卡片画成一张图，连线来自 @ 引用、[[ 链接、关联的文献和文献之间的引用。支持搜索过滤（`tag:` `type:` `year:`）、按类型 / 项目 / 收藏夹 / 状态上色、显示标签和共同作者、调节节点大小和各种力、局部图谱（1～3 层），还能按创建时间**回放**研究是怎么长出来的。文献详情、笔记页和灵感里也有局部图谱。
- **未链接提及**：笔记里提到了某篇文献或页面的标题但没加链接时，会列出来，一键加上链接。
- 搜索现在也能找到笔记页、灵感和研究回顾。

**English**
- **Knowledge graph** (Library → Graph): an Obsidian-style map of papers, notebook pages, ideas, journal days, projects and cards, linked by citations, links and project papers. Search filters, colour groups, tag and author nodes, adjustable forces, local graphs, and a timelapse replay. Local graphs also appear in paper details, notebook pages and ideas.
- **Unlinked mentions**: notes that mention a paper or page without linking it, with one-click linking.
- Search now also finds notebook pages, ideas and reviews.

**日本語**：Obsidian 風のナレッジグラフ（文献・ページ・アイデア・日報・プロジェクトのつながり、フィルター、色分け、ローカルグラフ、タイムラプス）、リンクされていない言及を追加しました。検索でページ・アイデア・振り返りも見つかるようになりました。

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
