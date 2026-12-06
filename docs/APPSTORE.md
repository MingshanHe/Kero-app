# iPhone 版上架 App Store：清单

App Store 版是 `KERO_APPSTORE=1` 编译出来的 iPhone 版（见 [PLAN_1.6.md](PLAN_1.6.md) §4.1）。它和 TestFlight 内测版是同一个 App（`com.mingshanhe.kero`），只是编译方式不同：
- 不连内测服务器，不锁，没有试用期；
- Kero Pro 是按月自动续期订阅（US$3.99/月），或者输入官网许可证；
- 不显示官网链接；
- 宠物好友隐藏；
- 不能从任意 GitHub 仓库装插件。

## 1. 打出要提交的版本

GitHub → Actions → **iOS TestFlight** → Run workflow，勾选 **appstore**（「upload」保持勾选，「web_install」勾不勾都行，App Store 版不会签网页安装版）。

上传后，这个版本先出现在 TestFlight 里。在 TestFlight 里用沙盒账号把购买流程走一遍（TestFlight 里的购买不收钱），没问题就在 App Store Connect 里选这个版本提交审核。

可选的仓库变量：
- `KERO_IAP_PRODUCT_ID`：订阅的产品 ID，默认 `com.mingshanhe.kero.pro.monthly`。App Store Connect 里建的商品 ID 不一样时才需要设。
- `KERO_LS_STORE_ID` / `KERO_LS_PRODUCT_IDS`：官网许可证的店铺和商品，和电脑版用同一套设置。

> 注意：推送版本标签（v*）时自动跑的仍然是内测版。要提交审核时一定手动运行并勾选 appstore。

## 2. App Store Connect 里要做的事（需要你本人操作）

1. **协议、税务和银行**：在「商务」（Business）里签「付费 App 协议」（Paid Apps Agreement），填写银行账户和税务表格。没签之前，应用内购买在沙盒里也取不到商品。
2. **小企业计划**（App Store Small Business Program）：在 developer.apple.com 申请，抽成从 30% 降到 15%。
3. **新建订阅**：App →「订阅」（Subscriptions）：
   - 新建订阅组，例如「Kero Pro」（组的显示名称也要填各语言）；
   - 组里新建订阅：参考名称「Kero Pro 月付」，产品 ID `com.mingshanhe.kero.pro.monthly`，时长 1 个月；
   - 价格 US$3.99（其他地区按 Apple 自动换算）；
   - 可选的免费试用：「订阅价格 → 推广优惠（Introductory Offer）→ 免费，例如 1 周」。App 只对还没用过试用的 Apple ID 显示「免费试用」；
   - 各语言的显示名称和描述；
   - 审核用截图（Kero Pro 页的截图）。

   旧的非消耗型「Kero Pro」（`com.mingshanhe.kero.pro`）不再使用，可以删除（删除后这个产品 ID 不能再用）。

   第一次提交时，订阅要和 App 版本**一起提交审核**：在版本页面的「App 内购买项目和订阅」里把它加进去。
   
   订阅的额外要求（3.1.2）：App 描述的最后要有使用条款（EULA）的链接，例如 `Terms of Use: https://www.apple.com/legal/internet-services/itunes/dev/stdeula/`；隐私政策网址已经填了。App 里的 Kero Pro 页已经有价格和周期、续订说明、管理订阅、使用条款和隐私政策链接。
4. **沙盒测试账号**：「用户和访问」→「沙盒」→ 新建测试账号。在 iPhone 的「设置 → App Store → 沙盒账户」里登录它（不影响真实 Apple ID）。
5. **App 隐私**（隐私标签），按 App 现在的实际行为填：
   - 不追踪（No tracking）。
   - 收集的数据：「标识符 → 设备 ID」，用于「App 功能」，与身份关联。只有输入官网许可证时，许可证和一个随机设备 ID 会发给 Lemon Squeezy 的授权接口验证。
   - 下面这些不是 Kero 收集的：它们直接从手机发给用户自己选的服务（Google、GitHub、OneDrive、用户自己的 AI 服务商），Kero 没有服务器参与。按 Apple 的定义是否要填，请以 App Store Connect 的说明为准。
     - 日历、邮件
     - 笔记、照片
     - AI 对话的内容
6. **隐私政策网址**：填 `https://mingshanhe.github.io/Kero-app/privacy.html`。隐私政策已加上 iPhone 版和应用内购买（四种语言），PR 合并到 main 后上线。
7. **App 信息**：
   - 类别：生产力 / 教育。
   - 年龄分级：问卷里「无限制的网页访问」选否；「用户生成内容」在隐藏宠物好友后可以选无。
   - 描述、关键词、支持网址、营销网址。描述里不要写价格链接，也不要写「去官网买更便宜」。
8. **截图**：6.9 寸 iPhone（1320 × 2868）必需。可以用模拟器加示例数据截图，ios.yml 的截图步骤可以参考。
9. **出口合规**：
   - Info.plist 里写着 `ITSAppUsesNonExemptEncryption = false`。但 Kero 的宠物好友用了端到端加密（X25519 + XSalsa20，`social.rs`）。
   - App Store 版虽然隐藏了宠物好友，代码还在。
   - 建议在 App Store Connect 的出口合规问题里如实回答「使用标准加密算法」。这种情况一般不用上传文件，但法国要单独申报。
   - 确定答案后，把 `project.yml` 里的这个值改成和回答一致。
10. **Google 应用验证**：Kero 用 Google 的 `calendar` 和 `gmail.modify` 权限，其中 Gmail 是受限权限。
    - 如果 Google Cloud 里的 OAuth 同意屏幕还在「测试中」，审核员用自己的 Google 账号登录会直接被拒（403）。
    - 如果没验证，会显示「Google 尚未验证此应用」。
    - 两个办法：
      - 完成 Google 的应用验证（Gmail 受限权限需要 CASA 安全评估，要几周）；
      - 或者在审核备注里说明：Google 登录是可选的，不登录也能完整使用，并提供示例数据。

## 3. 只能在真机上测的事（沙盒账号）

- 第一次打开：不锁；「我」里有「Kero Pro」，显示「未解锁」，并显示价格（商品在 App Store Connect 里建好、协议签好后才有价格）。
- 价格：按钮显示「免费试用 1 周」（设了试用、且这个沙盒账号没用过试用）或「订阅 Kero Pro · 每月 US$3.99」，下面有续订说明、使用条款和隐私政策。
- 订阅：会弹出 Apple 的付款单。
  - 付款成功：马上变成「已解锁」，显示「本期到」的日期和「管理订阅」，助手可以用。
  - 取消：什么都不变。
  - 家长批准（沙盒里可以模拟 Ask to Buy）：显示等待批准；批准后不用重开 App 也会自动解锁。
- 恢复购买：
  - 删掉 App 重装，点「恢复购买」，恢复成功。
  - 换一台设备，用同一个沙盒账号恢复。
- 续订和到期：沙盒里 1 个月的订阅约 5 分钟续订一次，最多自动续 12 次。「管理订阅」里取消后，等到期再切回 App，会变回「未解锁」（App 回到前台时会重新检查；离线时最多多给 3 天）。
- 退款：沙盒里退款，或者在 Xcode 的 StoreKit 测试里撤销交易。下次打开 App（或者 App 开着时）会回到「未解锁」。
- 断网：已购买的仍然是 Pro（StoreKit 有本地缓存）。
- 输入官网许可证：解锁，并占 Lemon Squeezy 的一个名额；停用后释放名额。
- 保存 AI Key：先弹出同意说明；不同意就不保存。
- 「关于」里只有隐私政策，没有官网链接；宠物页没有「好友」。

## 4. 审核备注（App Review Information → Notes，英文）

可以直接粘贴，按实际情况改：

```
Kero is a personal planner for researchers and students: calendar, tasks, notes, expenses,
a small virtual pet and home-screen widgets. Everything works on the device without any
account.

How to review without signing in:
- On the first screen tap "Try it with sample data" to fill the app with realistic demo data
  (it can be turned off in Me → Sample data). Or tap "Skip" to start with an empty app.
- Google, GitHub and OneDrive sign-in are optional and only used to access the user's own
  calendar/mail and to sync the user's own files; Kero has no accounts of its own.

In-app purchase:
- "Kero Pro" is an auto-renewable monthly subscription in Me → Kero Pro, with the price per
  month, the renewal terms, Restore Purchases, Manage Subscription and links to the Terms of Use
  (Apple's standard EULA) and the privacy policy.
- It unlocks the AI assistant (and AI in mail summaries, the paper radar and pet chat) and sync
  with the desktop app. Users who already bought a Kero Pro license for the desktop app can
  enter that key on the same page (guideline 3.1.3(b)); the app contains no link to buy
  elsewhere.
- The AI features use the user's own API key (e.g. OpenAI, Anthropic). Before a key is saved,
  the app asks for consent to send the related content to that provider. To try the assistant,
  enter any API key you have in Me → Assistant.

Plugins: optional add-ons are HTML/JavaScript that run inside a sandboxed web view (iframe
with a strict Content Security Policy) and can only use the APIs Kero exposes, with
permissions the user grants per plugin. In this version they can only be installed from the
curated Kero plugin directory, or made on the device by the user's own AI.

The virtual pet's egg takes a while to hatch; with the sample data it is already hatched.
```

## 5. 隐私政策要加的一节（草稿，中英文；日文、韩文照着译）

**English**

> **The Kero iPhone app.** The iPhone app works like the desktop app: your data stays in the app's own folder on the iPhone (visible in the Files app) and only goes to services you turn on (Google, GitHub, OneDrive, your own AI provider), directly from the phone. Kero Pro subscriptions are handled by Apple; we receive no payment details from Apple and do not learn your Apple ID. If you enter a Kero license key, the key and a random device identifier are sent to our license provider (Lemon Squeezy) to check it. Before you save an AI API key, the app explains what will be sent to that AI provider and asks for your consent. The app has no analytics, advertising or tracking. Widgets read only a small summary the app writes for them on the phone.

**中文**

> **Kero iPhone 版。** iPhone 版和电脑版一样：你的数据存在 iPhone 上 App 自己的文件夹里（「文件」App 里可以看到），只在你开启相应功能时直接从手机发给对应的服务（Google、GitHub、OneDrive、你自己选的 AI 服务）。Kero Pro 的订阅由 Apple 处理，我们拿不到付款信息，也不知道你的 Apple ID。输入 Kero 许可证时，许可证和一个随机设备标识会发给我们的授权服务商（Lemon Squeezy）验证。保存 AI 的 API Key 之前，App 会说明哪些内容会发给这个 AI 服务，并征求你的同意。App 没有统计分析、广告和追踪。桌面小组件只读取 App 在手机上为它写的一小份摘要。

## 6. 还有审核风险、但第一期没改的地方

- 有几个模块要和电脑版一起用才有内容：
  - 论文雷达的方向；
  - 项目看板（「在电脑上建项目」）；
  - 课程；
  - 文献库的 PDF。
  
  审核员可能觉得这是「需要别的 App 才能用」（4.2.3）。审核备注里说明它是电脑版的配套 App；示例数据能看到这些模块的样子。
- 插件里「用 AI 做插件」也算 4.7 的范围。另外，从电脑同步过来的插件（包括后台的 main 脚本）在手机上也会运行，它们不一定来自插件目录（`src/lib/plugins/host.tsx`）。如果被拒，最快的办法是 App Store 版隐藏插件；或者只运行来自目录和手机上做的插件。
- 示例数据模式里显示的是假的「已激活」许可证（mock）。只影响演示。
