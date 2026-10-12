# Kero 账号（使用 Google 登录）设置指南

从 v0.9 起，内测用户可以用 Google 账号登录 Kero，不再需要许可证码：

- 你在管理页（`https://kero-beta.hemingshan1999.workers.dev/admin` → 「账号」）邀请对方的 Gmail 邮箱。
- 对方在 Kero 或网站下载框里点「使用 Google 登录」，就能使用和下载。
- 每个账号最多 **2 台电脑 + 1 部手机**（在 Worker 的 `MAX_DESKTOPS` / `MAX_MOBILES` 里可以改）。旧设备可以在「设置 → 许可证 → Kero 账号」里自己移除。
- 许可证码继续有效：没有 Google 账号、或者在大陆连不上 Google 的人仍然可以用许可证码；登录后也可以把许可证码兑换到账号上。

账号只保存身份和设备信息，笔记、文献等数据不会上传。

## 一、在 Google Cloud 里创建登录用的 OAuth 客户端（约 10 分钟）

建议**新建一个单独的 Google Cloud 项目**，不要和 Google 日历 / Gmail 用的项目放在一起。登录只需要 `openid email profile` 这几个基本权限，不需要 Gmail 那样的安全审核，也没有「测试用户 100 人、7 天过期」的限制。

1. 打开 <https://console.cloud.google.com/>，新建项目，名字例如 `Kero Sign-in`。
2. **API 和服务 → OAuth 同意屏幕**（新版叫 Google Auth Platform → 品牌塑造 / 目标对象）：
   - 用户类型选「外部」，应用名称填 `Kero`，填写支持邮箱和开发者联系邮箱。
   - 应用首页：`https://mingshanhe.github.io/Kero-app/`；隐私政策：`https://mingshanhe.github.io/Kero-app/privacy.html`。
   - **不要上传应用徽标**：上传徽标后需要 Google 审核，不上传就可以直接使用。
   - 权限（Scopes）只保留默认的 `openid`、`.../auth/userinfo.email`、`.../auth/userinfo.profile`。
   - 在「目标对象」里点**发布应用**（发布到正式版 / In production）。只有基本权限时不需要审核。
3. **凭据 → 创建凭据 → OAuth 客户端 ID**，创建两个：
   - 类型 **桌面应用**（Desktop app），名字 `Kero Desktop`。记下「客户端 ID」和「客户端密钥」。
   - 类型 **Web 应用**，名字 `Kero Website`：
     - 「已获授权的 JavaScript 来源」添加 `https://mingshanhe.github.io`（本地测试可以再加 `http://localhost:4180`）。
     - 重定向 URI 不用填。
     - 记下「客户端 ID」。

## 二、填到 GitHub 仓库设置里

在 GitHub 仓库 → Settings → Secrets and variables → Actions：

| 类型 | 名称 | 值 |
|---|---|---|
| Variables | `KERO_SIGNIN_CLIENT_ID` | 桌面应用的客户端 ID |
| Secrets | `KERO_SIGNIN_CLIENT_SECRET` | 桌面应用的客户端密钥 |
| Variables | `KERO_SIGNIN_WEB_CLIENT_ID` | Web 应用的客户端 ID |
| Variables | `KERO_SIGNIN_CLIENT_IDS` | 两个客户端 ID 用英文逗号连起来：`桌面ID,网页ID`（以后有了 iPhone App 再加上 iOS 的 ID） |

客户端 ID 是公开的，可以放在 Variables 里。桌面应用的「密钥」按 Google 的说明并不是真正的秘密，这里仍然放在 Secrets 里。

## 三、重新部署

1. Actions → **Beta license server** → Run workflow：服务器开始接受 Google 登录。
2. Actions → **Deploy static content to Pages** → Run workflow：网站下载框出现「使用 Google 登录」。
3. 发布下一个内测版本（例如 `v0.9.0-beta.2`）：只有设置好之后编译的 Kero 才会出现登录按钮。

## 四、邀请内测用户

打开管理页 → **账号**：

- 填写对方的 Google 邮箱（可以一次填多个），点「邀请」。
- 对方第一次登录时自动获得资格。已经登录过、但还没有资格的账号，也可以在列表里点「允许使用」。
- 「收回」后，这个账号的所有设备会在下次检查时停止使用（最多约 6 小时；离线最多可以继续用 72 小时）。
- 「设备」可以查看和移除这个账号登录过的电脑和手机。

## 常见问题

- **登录时浏览器显示「此应用未经 Google 验证」**：说明同意屏幕还没有发布，或者上传了徽标。按第一节第 2 步操作。
- **显示 `bad_audience`**：`KERO_SIGNIN_CLIENT_IDS` 里少了对应的客户端 ID（桌面版要有桌面 ID，网站要有网页 ID）。改完后重新运行 Beta license server。
- **大陆用户**：不开 VPN 连不上 Google，请继续发许可证码给他们。
