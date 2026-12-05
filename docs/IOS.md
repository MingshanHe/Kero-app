# Kero for iPhone

Kero 的 iPhone 版：今天的安排、日程、待办与截止、随手记，加上本机提醒和桌面小组件。和电脑共用同一个数据文件夹（通过 GitHub / OneDrive / Dropbox 同步），数据不经过 Kero 的服务器。

## 安装到自己的 iPhone（免费 Apple ID）

需要：一台装了 Xcode 的 Mac、一根数据线（或同一个 Wi-Fi）、已经打开「开发者模式」的 iPhone。

1. 第一次准备（只做一次）
   - 从 App Store 安装 Xcode，打开一次，同意协议。
   - Xcode → Settings → Accounts → 左下角 + → 用你的 Apple ID 登录。选中「(Personal Team)」→ Manage Certificates… → + → Apple Development。
   - 安装 Homebrew（https://brew.sh）。
2. 在 Kero 仓库目录里运行：

   ```bash
   ./scripts/ios-install.sh
   ```

   脚本会装好需要的工具（XcodeGen、Rust 的 iOS 目标、npm 依赖），生成 Xcode 工程，编译并安装。出现设备列表时选你的 iPhone。第一次编译大约 10 分钟。
3. 第一次打开时，iPhone 会提示「不受信任的开发者」：设置 → 通用 → VPN 与设备管理 → 点你的 Apple ID → 信任。
4. 打开 Kero，允许通知；在「我的」里激活许可证、连接 Google 日历、开启同步。

**7 天限制**：免费 Apple ID 装的 App 7 天后会打不开（数据还在）。到期前一天 Kero 会发通知，到时再运行一次 `./scripts/ios-install.sh` 就好。开通 Apple Developer Program（US$99/年）后可以改用 TestFlight，测试版 90 天有效、自动更新，也能发给别人。

**没有小组件的版本**：如果安装时报错说你的团队不能用 App Groups，运行 `KERO_NO_WIDGET=1 ./scripts/ios-install.sh`（App 照常，只是没有桌面小组件）。

## 用 AltStore Classic / SideStore 安装（不需要 Mac 上的开发环境）

内测用户也可以从网页安装，签名用的是自己的免费 Apple ID：

1. 先在 iPhone 上装好 [AltStore Classic](https://altstore.io) 或 [SideStore](https://sidestore.io)（各自的官网有教程，需要用电脑配置一次）。
   - AltStore Classic：之后每 7 天自动续签，续签时电脑上的 AltServer 要开着，和手机在同一个 Wi-Fi。
   - SideStore：之后在手机上就能续签，不再需要电脑。
2. 在 Kero 官网（或内测下载页）点「安装 iPhone 版」，输入内测许可证，然后点「添加到 AltStore」或「添加到 SideStore」。Kero 会出现在 AltStore / SideStore 里，点安装即可；以后有新版本也在那里更新。
3. 打开 Kero，输入同一个许可证。

注意：
- 免费 Apple ID 最多同时装 3 个侧载 App（AltStore / SideStore 自己占 1 个），每 7 天最多注册 10 个 App ID（Kero 加小组件占 2 个）。
- Apple ID 的密码会交给 AltStore / SideStore，建议用一个单独的 Apple ID。
- 安装包只对有效的内测许可证提供，下载链接是每个许可证自己的，请不要转发。

发布新版本（开发者）：在 GitHub Actions 里运行 **iOS** 工作流，勾选 *publish*。它会编出不签名的 .ipa（带权限声明的临时签名），上传到内测许可证服务器，AltStore / SideStore 的源会自动显示新版本。

## 第一次设置

- **许可证**：和电脑用同一个。一个许可证可以同时用在一台电脑和一台手机上。
- **Google 日历**：带内置 Google 登录的安装包直接点「连接 Google 日历」登录；没有内置登录时，填电脑上用的同一个 OAuth 客户端（「桌面应用」类型）的 Client ID 和密钥——在 Mac 上复制，iPhone 上直接粘贴（通用剪贴板）。登录页在 Kero 里弹出，登录后自动回来。
- **同步**：选和电脑一样的方式。GitHub 需要电脑上同一个 OAuth App 的 Client ID（或一个访问令牌），然后选同一个仓库；OneDrive / Dropbox 直接登录。手机不同步 PDF。
- **小组件**：长按主屏幕 → 左上角 + → 搜索 Kero，有小号、中号、大号和锁屏样式。

## 提醒

都是手机本机通知，不经过服务器：

| 提醒 | 默认 | 什么时候 |
|---|---|---|
| Google 日程 | 开 | 每个日程在 Google 日历里设的提醒时间（可以按日历关闭） |
| 上课 | 开 | 开课前 10 分钟（可改 5 / 15 / 30） |
| 投稿截止 | 开 | 前 7 天、前 1 天、当天 9:00 |
| 作业 / 卡片 / 会议待办 | 开 | 前一天 20:00、当天 9:00 |
| 早上「今天」/ 晚上「今天怎么样」 | 开 | 8:00 / 21:30（可改） |
| 纪念日 | 开 | 当天 9:00 |

iOS 一个 App 最多同时排 64 个通知，Kero 按时间取最近的，每次打开 App、同步或数据变化时重新排。

## 开发

- 界面：`src/mobile/`（React，入口 `mobile.html`）。浏览器里打开 `mobile.html` 会用示例数据（`src/lib/mock.ts`）。
- Rust：和桌面共用 `src-tauri/`；桌面专用部分用 `#[cfg(desktop)]` 关掉，iPhone 专用命令在 `src-tauri/src/mobile.rs`。
- Xcode 工程：`src-tauri/gen/apple/project.yml`（XcodeGen 生成 `kero.xcodeproj`，不提交）。Swift：`Sources/kero/KeroBridge.swift`（Kero 内登录窗口、小组件数据、安装到期时间）、`KeroWidget/KeroWidget.swift`（小组件）。
- CI：`.github/workflows/ios.yml` 在模拟器里编译、运行并截图（浅色 / 深色），截图推到 `ios-preview` 分支。
