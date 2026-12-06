# Kero 1.6 计划：收费（一次购买，全平台可用）

> 状态：第一期（iPhone 上架 App Store）在 `mobile-appstore` 分支开发，代码已写好，等真机沙盒测试和 App Store Connect 的配置。第二期（服务器按账号记权益）在第一期上架后做。
> 上架要做的配置和审核备注见 [APPSTORE.md](APPSTORE.md)。

## 0. 目标

在 iPhone（以后也包括 Mac App Store 版）里用 Apple 应用内购买收费；买一次，就能在 **1 台 Mac、1 台 iPhone、1 台 Windows** 上使用。在 Windows 和官网版上用同一个账号登录即可自动激活，不用再付钱。

## 1. 各平台的收费方式

| 平台 | 渠道 | 付款 |
|---|---|---|
| iPhone | App Store | Apple 应用内购买「Kero Pro」（非消耗型，买断）；也接受官网许可证 |
| Mac | 官网 | Lemon Squeezy 许可证（不变） |
| Mac | Mac App Store（以后） | Apple 应用内购买，和 iPhone 共用同一套 StoreKit 代码（也接受官网许可证） |
| Windows | 官网 / Microsoft Store | Lemon Squeezy 许可证；Microsoft Store 允许继续用自己的付款，不抽成 |

## 2. 用户看到的流程

第一期（已实现）：
1. App Store 版 iPhone **不锁、没有试用期**：基础功能（日程、任务、笔记、记账、宠物、小组件……）免费，只用本机数据也能完整使用。
2. Pro 功能（AI 助手和其他 AI、与电脑同步、论文雷达的 AI）在「我 → Kero Pro」里解锁：
   - **购买 Kero Pro**：Apple 付款，本机立即解锁，**不需要登录**；
   - **恢复购买**：不登录也能用（同一个 Apple ID）；
   - **我已经有许可证**：输入官网买的许可证（Lemon Squeezy，占一个名额）。
3. 退款后，下次打开时自动收回（StoreKit 的权益里没有了）。

第二期（服务器）：
4. 付款后显示**激活码**：在 Windows / 官网版「设置 → 许可证」里输入即可激活。
5. 可选的「关联账号」：关联后，在别的平台用这个账号登录会自动激活。**账号必须同时提供「通过 Apple 登录」**（见 §3 的 4.8）。
6. 换设备：在旧设备「停用」，或在官网账号页移除旧设备，名额空出来。

## 3. 规则上的约束（Apple）

- Apple 不提供买家的 Apple ID 邮箱，只有交易编号和购买时带上的 `appAccountToken`（第一期已经带上，每台设备随机生成一次）。
- 不能要求先注册 / 登录才能购买：先买、本机先解锁，关联账号放在之后、可选。
- App 里提供应用内购买的前提下，可以接受在官网买的许可证（3.1.3(b)）；但 App 里不能有去官网购买的链接或引导（3.1.1）。所以 App Store 版不显示官网链接和价格页，「关于」里只留隐私政策。
- 必须有「恢复购买」按钮。
- 时间限制的免费试用只能做成 0 元的应用内购买（3.1.1），所以 App Store 版**没有 3 天试用**。要试用的话以后加一个 0 元的「14 天试用」商品。
- **4.8 登录**：如果 Google 登录被当成「Kero 的账号」（用它激活许可证），就必须同时提供「通过 Apple 登录」。第一期 iPhone 上 Google、GitHub、OneDrive 只用来访问它们自己的数据（日历、邮件、同步），用 Google 激活许可证只在内测版里有。第二期做「关联账号」时要一起做 Sign in with Apple。
- **5.1.2(i) 把个人数据发给第三方 AI**：第一次保存 AI 的 Key 时明确告知会发送哪些内容、发给谁，用户同意才保存（第一期已实现）。
- **4.7 插件**：插件在沙盒 iframe 里运行、只能用 Kero 提供的接口。App Store 版只能装插件目录里的插件和在手机上用 AI 做的插件，不能再「从任意 GitHub 仓库安装」（界面和 Rust 都拦住）。
- **1.2 用户之间的内容**：宠物好友（好友请求的留言、互相拜访）还没有举报和屏蔽，App Store 版先隐藏。
- **隐私清单**：App 和小组件都要带 `PrivacyInfo.xcprivacy`（第一期已加）。

## 4. 要做的部分

### 4.1 第一期：iPhone 上架（`mobile-appstore` 分支，已实现）
- 编译开关 `KERO_APPSTORE=1`（`license.rs` 的 `appstore_mode()`）：不连内测服务器、不锁、没有试用、没有购买链接；Pro 来自 App Store 购买或官网许可证。
- StoreKit 2（`gen/apple/Sources/kero/KeroStore.swift`）：取商品价格、购买（带 `appAccountToken`）、恢复购买（`AppStore.sync()`）、启动时查 `Transaction.currentEntitlements`、监听 `Transaction.updates`（家长批准、另一台设备购买、退款）。经 Swift ↔ Rust 桥接（`ios_bridge.rs` 的 `kero_set_store_bridge` / `kero_store_reply`，Rust 这边在 `storekit.rs`）。
- 命令：`store_product`、`store_purchase`、`store_restore`；权益记在配置里（`license.apple`），启动时和每次交易更新时刷新。
- 手机界面：「我 → Kero Pro」页（价格、购买、恢复购买、输入许可证），助手的 Pro 提示指向这里；「账号」页在 App Store 版里不再显示许可证。
- 审核风险的修改（只影响 App Store 版）：隐藏官网链接、加隐私政策链接、隐藏宠物好友、不能从任意仓库装插件、首次引导里没有 Pro 时不推荐设置同步、去掉「Google 尚未验证此应用」的提示。所有版本：保存 AI Key 前征求同意。
- 隐私清单：App（文件时间、开机时间、UserDefaults 的理由；设备 ID 用于许可证）和小组件（什么都不收集）。
- 工作流：`ios-testflight.yml` 手动运行时勾选 **appstore**，就打出要提交审核的版本（同时不再签网页安装版）。

### 4.2 第二期：许可证服务器（现有的 Cloudflare 内测服务器扩展）
- 验证 Apple 交易的签名（JWS），生成激活码。
- 「权益」记录：来源（Apple / Lemon Squeezy）、关联的账号（Apple 或 Google）、各平台已激活的设备。
- 名额：每个平台 1 台（Mac 包括官网版和商店版）。
- 退款：接收 App Store Server Notifications v2 和 Lemon Squeezy 的 webhook，退款后收回权益。
- 接口：用账号查询 / 激活、用激活码激活、停用设备。
- App 里：购买后的激活码页、「关联账号」（Sign in with Apple + Google）、已激活的设备；关联账号后要能在 App 里**删除账号**（5.1.1(v)）。

### 4.3 桌面版（Windows / 官网 Mac），第二期
- 「用账号激活」（Apple 或 Google）。
- 原来「输入许可证」的方式保留。

## 5. 待确认

- **买断还是订阅**：买断（已定）。AI 用用户自己的 API Key，没有每月成本，和桌面版一致。
- **价格**：现在桌面版 US$19.99；iPhone 按 Apple 价格档位定（建议同样 US$19.99）。
- **官网许可证的名额**：现在是「3 台电脑」，建议统一改成「Mac / iPhone / Windows 各 1 台」；已售出的许可证建议保留 3 台电脑，另加 1 台 iPhone。第一期 iPhone 上输入官网许可证会占 Lemon Squeezy 的一个名额（和现在一样）。
- **插件**：第一次提交要不要干脆隐藏插件（最稳），还是保留「目录 + 手机上 AI 做的插件」（现在的做法）？
- **试用**：要不要加 0 元的「14 天试用」商品？
- **内测用户**：内测许可证在 App Store 版里不能用（App Store 版不连内测服务器）。是否给内测用户发官网许可证？

## 6. 需要你这边做的配置

见 [APPSTORE.md](APPSTORE.md)。简单说：付费 App 协议 + 银行税务、新建「Kero Pro」非消耗型商品、小企业计划、隐私标签、隐私政策网址、截图和描述、Google 应用验证、出口合规、审核备注。

## 7. 分期

1. iPhone 应用内购买 + 本机解锁 + 「输入许可证」解锁 + 审核风险修改（不依赖服务器的新功能）。← 现在
2. 服务器按账号记权益、激活码、按平台名额、退款处理；桌面版和 iPhone 的「关联账号 / 用账号激活」（含 Sign in with Apple 和删除账号）。
3. 以后：Mac App Store 版（沙盒适配，插件功能的审核风险见上），Microsoft Store 上架（只是多一个下载渠道）。

## 8. 验证

- 类型检查、各端编译、Rust 单元测试（`compute_store`：免费、购买后解锁、许可证解锁）在 CI 里跑。
- 付款流程只能在真机上用 Apple 的沙盒测试账号测试（TestFlight 里的购买也是沙盒，不收钱）：购买、取消、家长批准（pending）、恢复购买、重装后恢复、退款后收回（沙盒里可以申请退款）、断网时已购买仍是 Pro、输入官网许可证。
- 第二期：服务器的交易验证和名额逻辑写单元测试；关联账号后在 Windows 自动激活、名额满时的提示。
