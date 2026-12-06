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

**7 天限制**：免费 Apple ID 装的 App 7 天后会打不开（数据还在）。到期前一天 Kero 会发通知，到时再运行一次 `./scripts/ios-install.sh` 就好。开通 Apple Developer Program（US$99/年）后可以改用 TestFlight（见下一节），测试版 90 天有效、自动更新，也能发给别人。

**没有小组件的版本**：如果安装时报错说你的团队不能用 App Groups，运行 `KERO_NO_WIDGET=1 ./scripts/ios-install.sh`（App 照常，只是没有桌面小组件）。

## 通过 TestFlight 安装（需要 Apple Developer Program）

TestFlight 版由 Apple 分发：不用 Mac、不用每 7 天重装，每个版本 90 天有效，有新版本时自动更新。

TestFlight 版有自己的标识符（`com.mingshanhe.kero`），和 Xcode / AltStore 装的版本（`app.kero.mobile`）是两个 App：可以同时装，数据各自独立，装好后要重新输入许可证并开启同步。

**测试者**：在 iPhone 上从 App Store 安装「TestFlight」，接受邀请（邮件或链接）后点安装。打开 Kero 后照常输入许可证。

**一次性设置（开发者）**

1. [developer.apple.com/account](https://developer.apple.com/account) → Certificates, Identifiers & Profiles → Identifiers：
   - 右上角切到 **App Groups**，新建 `group.com.mingshanhe.kero`。
   - 切回 **App IDs**，注册 `com.mingshanhe.kero` 和 `com.mingshanhe.kero.widget`（类型 App，Explicit）。两个都勾选 **App Groups**，点 Configure 选上面的组。小组件的标识符要以 App 的标识符加一个句点开头。
   - 换成别的标识符时，改 `.github/workflows/ios-testflight.yml` 开头的三个值，或设置仓库变量 `KERO_IOS_BUNDLE_ID`、`KERO_IOS_WIDGET_BUNDLE_ID`、`KERO_IOS_APP_GROUP`。
2. [App Store Connect](https://appstoreconnect.apple.com) → Apps → + → New App：平台 iOS，Bundle ID 选 `com.mingshanhe.kero`，SKU 随意（如 `kero-mobile`）。名称在 App Store 上必须唯一，「Kero」被占用时换一个（如「Kero Research」），主屏幕上显示的仍是 Kero。
3. App Store Connect → Users and Access → Integrations → App Store Connect API → Team Keys → 生成一个 **Admin** 权限的密钥（Xcode 用它创建发布证书和描述文件）。下载 `AuthKey_XXXXXXXXXX.p8`（只能下载一次），记下 **Key ID** 和页面上方的 **Issuer ID**。
4. Team ID：developer.apple.com/account → Membership details 里的 10 位字符。
5. 把四个值存进仓库的 secrets（在仓库目录里运行，前两个和最后一个粘贴后回车）：

   ```bash
   gh secret set APPLE_API_KEY_ID
   ```

   ```bash
   gh secret set APPLE_API_ISSUER
   ```

   ```bash
   gh secret set APPLE_API_KEY_P8 < ~/Downloads/AuthKey_XXXXXXXXXX.p8
   ```

   ```bash
   gh secret set APPLE_TEAM_ID
   ```

   Issuer ID 和 .p8 也可以用 `APPSTORE_ISSUER_ID`、`APPSTORE_KEY_P8` 这两个名字。

6. App Store Connect → 你的 App → TestFlight → Internal Testing → 新建一个组，把自己（和团队成员）加进去。内部测试不需要审核；发给团队以外的人要建 External Testing 组，第一个版本要过一次 Beta App Review。

**官网上的 TestFlight 按钮（开发者）**：官网的 iPhone 一栏可以直接链接到 TestFlight，需要一个公开链接。

1. App Store Connect → 你的 App → TestFlight → External Testing → 新建一个组，把构建加进去并提交 Beta App Review（要填测试信息；Kero 需要许可证才能用，在审核备注里给审核员一个可用的许可证）。
2. 审核通过后，在这个组里打开 **Public Link**，得到 `https://testflight.apple.com/join/…`。
3. 把链接填进 `site/index.html` 里 `CONFIG` 的 `testflight`，推送到 `main` 后官网自动更新：iPhone 一栏显示「通过 TestFlight 安装」，AltStore / SideStore 作为另一个选择保留。留空时官网只提供 AltStore / SideStore。

任何人都能通过公开链接安装，但第一次打开 Kero 仍然要输入内测许可证。

**发布一个 TestFlight 版本（开发者）**：GitHub Actions → **iOS TestFlight** → Run workflow；每次推送 `v*` 发布标签也会自动运行。它先检查密钥、App 记录和两个标识符（缺哪一项会写在运行页面的错误里），然后编译、用上面的密钥签名并上传，Apple 处理完（通常 5–30 分钟）后新版本出现在 TestFlight 里。版本号取自 `tauri.conf.json`，构建号是这个工作流的运行次数。没有配置上面的 secrets 时，发布标签会跳过这一步。

## 网页直接安装（登记过的 iPhone）

不用 TestFlight，也不用 AltStore：在 iPhone 的 Safari 里打开 Kero 官网，点「安装 iPhone 版」，输入许可证，再点「安装到 iPhone」，装好后 Kero 就在主屏幕上。在电脑上打开官网时，iPhone 一栏有本页的二维码，用 iPhone 相机扫一下就能在手机上打开。

- 只有在开发者账号里登记过的 iPhone 能装（Ad Hoc 签名），一个开发者账号每年最多登记 100 台。给更多人用请用 TestFlight。
- 安装包放在许可证服务器上，凭许可证下载；许可证被收回后安装链接也失效。
- 有效期约一年（跟着描述文件走）；每次发布都会重新签名，装新版就续上了。
- 和 TestFlight 版是同一个 App（标识符相同），后装的替换先装的，数据保留。

**登记一台 iPhone（开发者）**

1. 找到 UDID：用数据线把 iPhone 连到 Mac，打开「访达」，点左边栏的 iPhone，在名字下面那行灰字上点几下，直到出现 UDID，右键拷贝。
2. [developer.apple.com/account/resources/devices/add](https://developer.apple.com/account/resources/devices/add) → 平台 iOS，名称随意，粘贴 UDID → 注册。
3. 重新运行一次 **iOS TestFlight** 工作流（只想更新网页安装版时，取消勾选 *upload*）。签名时会把所有登记过的设备写进描述文件，所以登记以后要再运行一次才能装。

没有登记任何 iPhone 时，这一步只给出一条警告，不影响 TestFlight 上传。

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

第一次打开会依次走三步，每一步都可以跳过，之后在「我」里补上：

1. **用 Google 登录**：连接 Google 日历。内测版需要许可证：如果许可证登记的邮箱（开发者在许可证后台 `/admin` 里填的 email）就是这个 Google 账号，登录后自动激活，不用输入许可证；否则会提示输入许可证，或者换一个 Google 账号。同一个许可证仍然是一台电脑加一台手机。
2. **用 GitHub 登录**：授权后 Kero 会在你的私有仓库里找电脑上用的那个数据仓库（顶层有 `.kero`、`journal` 或 `templates` 的私有仓库，名字或描述里带 kero 的优先），找到就直接开始同步；找不到时让你选一个私有仓库，或者新建私有仓库 `kero-data`。手机不同步 PDF。
3. **允许通知**。

手机上可以用 GitHub 或 OneDrive 同步（OneDrive 要和电脑用同一个应用 ID 和同一个文件夹名）。之前用 Dropbox 连好的手机继续可用。

- **小组件**：长按主屏幕 → 左上角 + → 搜索 Kero，有小号、中号、大号和锁屏样式。

### 内置的 GitHub 登录（开发者做一次）

和内置的 Google 登录一样，Kero 自己的 GitHub OAuth App 在构建时写进安装包，用户不用自己建：

1. GitHub → Settings → Developer settings → OAuth Apps → New OAuth App。Homepage URL 填官网，**Authorization callback URL（新版页面叫 Redirect URIs）填 `http://127.0.0.1/callback`**，并勾选 **Enable Device Flow**。必须是 `127.0.0.1`，填 `localhost` 会在登录时报 “The redirect_uri is not associated with this application”。
2. 把 Client ID 存成仓库 secret（或变量）`KERO_GITHUB_CLIENT_ID`，再生成一个 Client secret 存成仓库 secret `KERO_GITHUB_CLIENT_SECRET`。
3. 重新构建。两个都有时，登录是在 GitHub 页面上点一次 Authorize（网页授权，回调到本机 `127.0.0.1` 的一次性端口）；只有 Client ID 时是输入 8 位代码的方式（Device Flow，不需要 secret）；都没有时只能用访问令牌或自己的 OAuth App。

权限是 `repo`（GitHub 的 OAuth App 没有只限一个仓库的权限）。令牌只保存在手机的钥匙串里。

### Google 登录即激活（许可证服务器）

`beta-server/worker.js` 的 `POST /api/activate-google`：手机把 Google 的 ID token（只证明“这是哪个账号”，不能访问日历和邮件）发给许可证服务器，服务器用 Google 的公钥验证签名，确认它是发给 Kero 自己的 Google 客户端的（部署时由仓库 secret `KERO_GOOGLE_CLIENT_ID` 写入 Worker 的 `GOOGLE_CLIENT_ID`）、没有过期、邮箱已验证，然后找到登记在这个邮箱名下的许可证并绑定这台设备。用自己的 OAuth 客户端登录的账号不能这样激活，仍然输入许可证。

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

- 界面：`src/mobile/`（React，入口 `mobile.html`）。第一次设置的三步在 `Onboarding.tsx`，GitHub 登录和选仓库在 `Github.tsx`（「我 → 同步」也用它）。浏览器里打开 `mobile.html` 会用示例数据（`src/lib/mock.ts`）。
- Rust：和桌面共用 `src-tauri/`；桌面专用部分用 `#[cfg(desktop)]` 关掉，iPhone 专用命令在 `src-tauri/src/mobile.rs`。
- Xcode 工程：`src-tauri/gen/apple/project.yml`（XcodeGen 生成 `kero.xcodeproj`，不提交）。Swift：`Sources/kero/KeroBridge.swift`（Kero 内登录窗口、小组件数据、安装到期时间）、`KeroWidget/`（小组件：`KeroWidget.swift` 日程与待办、`KeroPetWidget.swift` 宠物、`KeroBoardWidget.swift` 看板、`KeroActions.swift` 不打开 App 就生效的按钮，`*.lproj` 是组件库里的名字）。
- CI：`.github/workflows/ios.yml` 在模拟器里编译、运行并截图（浅色 / 深色），截图推到 `ios-preview` 分支。
- TestFlight：`.github/workflows/ios-testflight.yml` 在 `macos-26` 上用最新的 Xcode 换成 TestFlight 版的标识符编出不签名的归档，补上版本号和权限声明（App Group）后用 App Store Connect API 密钥导出签名（`xcodebuild -exportArchive -allowProvisioningUpdates`），检查后用 `altool` 上传。`scripts/ios-asc.rb` 负责开头的检查和写出密钥文件。同一个归档再按 Ad Hoc 导出一次（`method: release-testing`），由 `beta-server/upload-ios.sh … ios-adhoc` 传到许可证服务器；服务器的 `/install/<token>/manifest.plist` 和 `/install/<token>/Kero.ipa` 供 Safari 安装。官网的二维码在部署网站时生成（`static.yml`）。
