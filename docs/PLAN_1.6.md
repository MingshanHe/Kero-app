# Kero 1.6 计划：收费（一次购买，全平台可用）

> 状态：方向已定，细节待开工前确认。1.5.0 测试版 2 之后做。

## 0. 目标

在 iPhone（以后也包括 Mac App Store 版）里用 Apple 应用内购买收费；买一次，就能在 **1 台 Mac、1 台 iPhone、1 台 Windows** 上使用。在 Windows 和官网版上用同一个 Google 账号登录即可自动激活，不用再付钱。

## 1. 各平台的收费方式

| 平台 | 渠道 | 付款 |
|---|---|---|
| iPhone | App Store | Apple 应用内购买（也接受官网许可证） |
| Mac | 官网 | Lemon Squeezy 许可证（不变） |
| Mac | Mac App Store（以后） | Apple 应用内购买，和 iPhone 共用同一套 StoreKit 代码（也接受官网许可证） |
| Windows | 官网 / Microsoft Store | Lemon Squeezy 许可证；Microsoft Store 允许继续用自己的付款，不抽成 |

## 2. 用户看到的流程

1. 在 iPhone（或 Mac 商店版）里用 Apple 付款 → **本机立即解锁，不需要登录**。
2. 付款后显示：
   - **激活码**：在 Windows / 官网版「设置 → 许可证」里输入即可激活；
   - **「关联 Google 账号」**（可选）：关联后，任何平台用这个 Gmail 登录都会自动激活。
3. 在 Windows 上用同一个 Gmail 登录 → 服务器查到权益且 Windows 名额空着 → 自动激活。
4. 换设备：在旧设备「停用」，或在官网账号页移除旧设备，名额空出来。
5. 「恢复购买」在不登录的情况下也能用（Apple 审核要求）。

## 3. 规则上的约束（Apple）

- Apple 不提供买家的 Apple ID 邮箱，只有交易编号；所以「激活账号」用 **Google 账号**（Kero 已有 Google 登录），不用 Apple ID。
- 不能要求先注册 / 登录才能购买：先买、本机先解锁，关联账号放在之后、可选。
- App 里提供应用内购买的前提下，可以接受在官网买的许可证；但 App 里不能引导用户去官网购买（美国、欧盟、日本的放宽规则上架前按当时条款确认）。
- 必须有「恢复购买」按钮。

## 4. 要做的部分

### 4.1 App（iPhone，之后 Mac 商店版）
- StoreKit 2：取商品、购买、恢复购买、监听交易更新（Swift，经现有的 Swift ↔ Rust 桥接接入，参考小组件的做法）。
- 购买时带上 Kero 生成的账号标识（`appAccountToken`），服务器据此把交易和人对上。
- 购买后的页面：激活码、「关联 Google 账号」。
- 设置里：Pro 状态、恢复购买、输入许可证、已激活的设备。

### 4.2 许可证服务器（现有的 Cloudflare 内测服务器扩展）
- 验证 Apple 交易的签名（JWS），生成激活码。
- 「权益」记录：来源（Apple / Lemon Squeezy）、关联的 Google 账号、各平台已激活的设备。
- 名额：每个平台 1 台（Mac 包括官网版和商店版）。
- 退款：接收 App Store Server Notifications v2 和 Lemon Squeezy 的 webhook，退款后收回权益。
- 接口：用 Google 账号查询 / 激活、用激活码激活、停用设备。

### 4.3 桌面版（Windows / 官网 Mac）
- 「用 Google 账号激活」。
- 原来「输入许可证」的方式保留。

## 5. 待确认

- **买断还是订阅**：建议买断（AI 用用户自己的 API Key，没有每月成本），和桌面版一致。
- **价格**：现在桌面版 US$19.99；iPhone 价格按 Apple 价格档位定。
- **官网许可证的名额**：现在是「3 台电脑」，建议统一改成「Mac / iPhone / Windows 各 1 台」；已售出的许可证怎么过渡（建议老用户保留 3 台电脑，另加 1 台 iPhone）。
- Apple 小企业计划（抽成 15%）要先申请。

## 6. 需要你这边做的配置

- App Store Connect：签「付费 App 协议」，填银行和税务信息；新建应用内购买商品「Kero Pro」（非消耗型）；申请小企业计划。
- App Store Server Notifications：把通知地址设为许可证服务器的接口。
- iPhone 版要提交正式上架审核（TestFlight 里的购买是测试，不会真正收钱）。

## 7. 分期

1. iPhone 应用内购买 + 本机解锁 + 「输入许可证」解锁（不依赖服务器的新功能）。
2. 服务器按 Google 账号记权益、激活码、按平台名额、退款处理；桌面版「用 Google 账号激活」。
3. 以后：Mac App Store 版（沙盒适配，插件功能的审核风险见讨论），Microsoft Store 上架（只是多一个下载渠道）。

## 8. 验证

- 类型检查、各端编译在 CI 里跑；服务器的交易验证和名额逻辑写单元测试。
- 付款流程只能在真机上用 Apple 的沙盒测试账号测试：购买、恢复购买、退款后收回、关联 Google 账号后在 Windows 自动激活、名额满时的提示。
