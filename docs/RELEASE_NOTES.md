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
