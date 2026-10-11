# Kero 销售方案

## 1. 模式（参考 Typora）

和 Typora 一样：官网直接卖一次性许可证、写明价格（不含税）、免费试用、一个许可证 3 台设备，官网上直接下载各平台安装包，另有「找回许可证」入口。

| 项目 | 方案 |
|---|---|
| 价格 | **US$19.99（不含税）**，一次性购买 |
| 销售方式 | 官网直销，付款后自动把**许可证**发到买家邮箱 |
| 一个许可证 | 最多激活 **3 台电脑**（研究室 + 家里 + 笔记本） |
| 试用 | 新安装 **3 天全功能试用**，不需要注册或绑卡 |
| 试用结束后 | 核心功能（日报、文献、日历、邮件、看板、投稿）继续免费可用；**Pro 功能**需要许可证：AI 助理与起草、GitHub 同步、桌面总览、远程 MCP（ChatGPT / dots） |
| 换电脑 | 旧电脑「设置 → 许可证 → 在本机停用」，再在新电脑激活 |
| 联网验证 | 激活时联网；之后约每 7 天后台验证一次，离线可继续使用 45 天 |

为什么是「核心免费 + Pro」而不是到期锁死：Kero 的数据都是用户自己的文件，到期把整个应用锁住体验很差、也容易引来退款；保留核心功能能让用户长期留下来，真正需要同步、AI、桌面总览的人会付费。如果想改成到期后全部只读，只需要改 `license.rs` 的 `require_pro` 调用位置。

## 2. 收款平台：Lemon Squeezy（推荐）

- 作为 **Merchant of Record（代收方）**：替你处理各国增值税 / 日本消费税 / 美国销售税、开票、退款和拒付，你只需要按月收款。
- 商品开启 **License keys** 后，每笔订单自动生成许可证，写在订单确认邮件里，买家也能在 *My Orders* 页面找回。
- 每个商品 / 规格可以设置 **Activation limit = 3**；许可证 API 提供激活（activate）、验证（validate）、停用（deactivate），Kero 已经接好。
- 有测试模式，可以在不真实收款的情况下完整测试购买 → 邮件 → 激活。

备选：Polar（同样是代收方、带许可证和激活上限）、Paddle（代收方，但许可证需要自己做）、Keygen + Stripe（最灵活，但税务要自己处理）。换平台只需要改 `src-tauri/src/license.rs` 里的三个接口调用。

### 开通步骤

1. 注册 Lemon Squeezy，建立 Store，完成收款账户和身份验证。
2. 新建商品「Kero Pro」：一次性付款；打开 **Generate license keys**；**Activation limit** 填 3；**License length** 选不过期（或 1 年，用来做「一年内免费更新」）。
3. 记下 **Store ID** 和 **Product ID**，以及商品的结账链接（Checkout URL）。
4. 在 GitHub 仓库 Settings → Secrets and variables → Actions → Variables：`KERO_LS_STORE_ID`、`KERO_LS_PRODUCT_IDS`（多个商品用逗号分隔）、`KERO_BUY_URL`（结账链接）。这些都不是机密，放 Variables 即可（放 Secrets 也能识别）。测试阶段见下方 2.1。
5. 重新打 tag 发布。之后构建出来的安装包才会开始检查许可证；**没有设置这些值的版本不检查许可证、全部功能开放**（现在的 v0.7.0 就是这样）。
6. 修改官网 `site/index.html` 末尾的 `CONFIG`：填入 `buyUrl` 和 `price`。
7. 用测试模式买一次，确认邮件里有许可证、能在 3 台电脑上激活、第 4 台会提示超出、停用后能再激活。

## 2.1 先用测试模式试一遍

Lemon Squeezy 新商店默认就是测试模式（Test mode），可以完整走一遍「购买 → 邮件收到许可证 → 在 Kero 里激活」，不会真的扣钱。测试模式的商品和正式模式是分开的（ID 不同，上线时用「Copy to Live Mode」复制过去）。

1. 在测试模式下新建商品「Kero Pro」：US$19.99、一次性付款；打开 **Generate license keys**，**Activation limit = 3**，**License length = 不过期**；发布。
2. 记下三样东西：
   - **Store ID**：Settings → Stores 里商店名旁边的数字
   - **测试商品 ID**：Products → 商品右侧「…」→ Copy ID
   - **测试结账链接**：商品 → Share
3. 商店 keroai（Store ID 495195）、测试商品 1430504 和测试结账链接已经写进 `build.yml` 作为默认值，不需要再设置。以后要改，在 GitHub 仓库 → Settings → Secrets and variables → Actions → **Variables** 新建同名变量即可覆盖：
   - `KERO_LS_STORE_ID` = Store ID
   - `KERO_LS_TEST_PRODUCT_IDS` = 测试商品 ID
   - `KERO_TEST_BUY_URL` = 测试结账链接
   （`KERO_LS_PRODUCT_IDS`、`KERO_BUY_URL` 先留空，正式上线时再填正式商品的值。）
4. 两种拿测试版的方式：
   - Actions → Build → Run workflow，**release_tag 留空**，跑完后在这次运行的页面底部下载 `Kero-macOS` / `Kero-Windows`；
   - 或者 release_tag 填 **`v0.7.0-beta.1`** 这类带后缀的版本号：会发布成 GitHub **预发布版**（在仓库 Releases 页面下载），不会上官网，也不会触发应用内更新通知。
   - 测试商品只在这种普通构建里有效；带 `release_tag` 的正式发布只接受正式商品，所以测试许可证不能解锁发给用户的版本。
   - 这次运行的摘要里会显示「Licensing on … accepted products: …」，可以确认配置生效。
5. 打开测试结账链接，用测试卡 `4242 4242 4242 4242`（任意未来日期、任意 CVC）付款。收据邮件会发到你的 Lemon Squeezy 账号邮箱，里面有许可证。
6. 在 Kero「设置 → 许可证」粘贴激活，应显示 1 / 3 台。可以再试：停用 → 重新激活；在后台把这个许可证的激活上限改成 1，然后在第二台电脑激活，应提示超出上限；在后台停用（Disable）许可证，再在 Kero 里点「重新验证」，Pro 功能应被关闭。

## 2.2 日常管理（Lemon Squeezy 后台）

| 情况 | 在哪里处理 |
|---|---|
| 查看所有许可证、每个许可证激活了哪些电脑 | Store → **Licenses**（每台电脑显示为「Kero · 电脑名」） |
| 买家找不到许可证 | 让买家打开官网的「找回许可证」（app.lemonsqueezy.com/my-orders），或在 Orders 里重发收据 |
| 买家换电脑前忘了停用 | Licenses → 该许可证 → 调高激活上限（例如 3 → 4） |
| 退款、拒付、滥用 | Licenses → 「…」→ **Disable key**；Kero 联网后最多约 7 天内会验证失败，Pro 功能关闭 |
| 许可证泄露 | Licenses → **Regenerate** 生成新许可证发给买家，旧的失效 |
| 送朋友 / 评测 / 学生优惠 | Discounts 新建折扣码（100% 即免费，可限制次数）；用折扣码结账同样会生成许可证 |
| 销量、收入、提现 | Dashboard / Orders / Payouts |

正式上线：完成商店激活（身份与收款信息审核）→ 商品「…」→ **Copy to Live Mode** → 把正式商品 ID 填到 `KERO_LS_PRODUCT_IDS`、正式结账链接填到 `KERO_BUY_URL` 和官网 `site/index.html` 的 `CONFIG.buyUrl` → 用 `release_tag` 发布。

## 3. 价格

- 定价 **US$19.99（不含税）**，一次性买断（经费报销也更容易）。Lemon Squeezy 会按买家所在地区自动加税并显示当地货币。
- 建议写明「含 1.x 版本的所有更新」，以后出 2.0 时可以给老用户升级优惠。
- 可以考虑**学生 / 学术优惠**（用 Lemon Squeezy 的折扣码，按学校邮箱发放）。
- 上线初期可以设早鸟价，用折扣码实现，不需要改代码。
- 订阅制（按年）也可行：Lemon Squeezy 的订阅商品同样能生成许可证，许可证随订阅到期而失效，Kero 的验证逻辑已经能处理过期。

## 4. 开卖前还需要的准备

1. **下载**：安装包随官网一起发布在 GitHub Pages 上（`/downloads/Kero-mac-universal.dmg`、`Kero-windows-x64-setup.exe`、`Kero-windows-x64.msi`）。官网按钮是同站链接，点了就在当前页面直接开始下载，不会跳转到 GitHub，也不需要公开仓库。每次在 Actions 里发布新版本，官网会自动带上新的安装包。
2. **macOS 签名与公证**：加入 Apple Developer Program（年费），用 Developer ID 证书签名并公证，用户就不需要执行 `xattr` 命令。CI 里加证书和 App 专用密码即可。
3. **Windows 代码签名**：Azure Trusted Signing 或 OV 证书，避免 SmartScreen 警告。（走 Microsoft Store 时由商店处理。）
4. **官网**：隐私政策已完成（`site/privacy.html`，三语）。还需要：使用条款、退款政策、联系邮箱（Lemon Squeezy 审核商店时会看这些页面）。联系邮箱填到 `site/privacy.html` 末尾的 `CONTACT_EMAIL` 即可显示。
5. **支持渠道**：应用内「反馈与建议」已完成。建一个公开仓库 `kero-feedback`（模板在 `docs/feedback-repo/`），想要私下接收反馈时，再注册一个表单服务（Formspree / Web3Forms 免费版即可），把地址填到仓库变量 `KERO_FEEDBACK_URL`（Web3Forms 的 access key 放 Secret `KERO_FEEDBACK_KEY`）。

## 4.1 Lemon Squeezy 费用

- **没有月费、没有开店费**，注册和建商店免费。
- 每笔成功交易收 **5% + US$0.50**；海外（非美国）买家、PayPal、订阅等会有少量附加费（以 Lemon Squeezy 官网当前价格页为准）。
- 作为代收方，各国税费由它代缴，不另收费；退款时手续费一般不退。
- 以 US$19.99 为例：每单大约到手 US$18.5 左右（不含附加费），提现到银行可能还有少量提现费。

## 4.2 免费更新

- 每次在 Actions 里发布新版本，官网部署时会自动生成 `downloads/latest.json`（版本号、更新说明、安装包 sha256 和大小）。
- 已安装的 Kero 会在启动后及每 6 小时检查一次，有新版本时发系统通知，用户点「立即更新」即可下载、校验、安装并重启，**所有用户免费**。
- 如果以后想做「买断 1 年内免费更新」，可以在 `update.rs` 里比较许可证的购买日期和新版本发布日期。

## 5. Mac App Store 与 Microsoft Store

以下按目前的商店政策整理，提交前请再核对官方最新条款。

### Mac App Store

- **付费方式**：在 App Store 版里解锁功能必须用 Apple 的应用内购买（App Review Guidelines 3.1.1），不能只靠许可证。可以同时承认在官网买的许可证，但前提是应用内也提供同样的内购（3.1.3(b) 多平台服务）。
- **需要单独的构建版本**：
  - 必须开启 App Sandbox：数据文件夹要用 security-scoped bookmark 记住授权；Google 登录的本地回调、远程 MCP 接口需要网络服务器权限。
  - Kero 现在的透明窗口用到了私有 API（`macOSPrivateApi`），App Store 不允许，桌面总览需要改成不透明背景或换实现方式。
  - `kero --mcp` 给 Claude Desktop 用的方式在沙盒里要另外处理。
- **抽成**：小型开发者计划 15%，否则 30%。
- **建议**：先做直销版，稳定后再出 App Store 版（内购解锁同一套 Pro 功能）。

### Microsoft Store

- 非游戏应用可以使用**自己的收款方式**（继续用 Lemon Squeezy 许可证），也可以使用商店自己的付费 / 试用。使用自己的收款时商店不抽成。
- 商店接受普通的 `.msi` / `.exe` 安装包提交（需要已签名），也可以打成 MSIX。
- 上架后商店负责分发和安装信任，用户不会再看到 SmartScreen 警告。
- **建议**：直销版稳定后很容易上架，许可证逻辑不用改。

## 6. Kero 里已经实现的部分（v0.7.0）

- `src-tauri/src/license.rs`：激活 / 验证 / 停用，商品校验（只接受你商店里 Kero 的许可证），3 天试用（试用开始时间同时记在系统钥匙串中，删配置文件不会重置），离线宽限期，Pro 功能在后端统一拦截。
- 设置 → 许可证：显示状态、已激活设备数（例如 2 / 3）、本机名称、激活 / 停用 / 重新验证、购买按钮。
- 侧栏在试用期显示剩余天数，到期后提示。
- CI：从仓库 Secrets 注入商店配置；打 `v*` tag 时自动构建 macOS 通用版和 Windows 安装包并发布到 GitHub Release。
