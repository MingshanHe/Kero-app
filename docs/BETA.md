# Kero 内测（自建许可证）

内测版用自己的许可证服务器（`beta-server/`，部署在 Cloudflare Workers 免费版），不经过任何收款平台。

- **下载**：官网 https://mingshanhe.github.io/Kero-app/ 点下载时弹出许可证输入框，验证通过后由许可证服务器发送安装包（安装包不放在官网上）；**第一次打开 Kero 时再输入一次**，没有有效许可证打不开。
- **管理后台**：https://kero-beta.hemingshan1999.workers.dev/admin ——用 `KERO_BETA_ADMIN_TOKEN` 登录
- 服务器自己也有一个下载页（https://kero-beta.hemingshan1999.workers.dev/），作用相同。

## 规则

- 每个许可证第一次激活时绑定那台电脑（硬件 ID 的哈希），在其他电脑上会提示「已在另一台电脑上使用」。
- 内测版没有许可证就打不开（没有试用期）。
- Kero 启动时和之后每 6 小时联网检查；在后台「收回」后，最多约 6 小时内锁定。超过 3 天无法联网也会锁定，联网后重新验证即可。
- 应用内更新：官网提供更新信息，安装包从许可证服务器下载（自动带上本机的许可证）。

## 第一次设置

1. Cloudflare 账号，并打开过一次 Workers & Pages（子域名：`hemingshan1999.workers.dev`）。
2. API Token：My Profile → API Tokens → Create Token → 模板 **Edit Cloudflare Workers**。
3. Account ID：Cloudflare 控制台 → Workers & Pages → 右侧 **Account details** 里的 Account ID（也是控制台网址 `dash.cloudflare.com/` 后面那串 32 位字符）。
4. 在 GitHub 仓库 → Settings → Secrets and variables → Actions → **New repository secret** 添加：
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   - `KERO_BETA_ADMIN_TOKEN`：管理后台密码，自己设，建议 20 位以上随机字符
5. Actions → **Beta license server** → Run workflow，部署服务器。完成后运行摘要里会显示下载页和后台地址。

## 发布内测版

Actions → Build → Run workflow，`release_tag` 填带后缀的版本号，例如 `v0.7.1-beta.1`。

- 所有构建都需要内测许可证（没有试用）；
- 安装包自动上传到许可证服务器，官网的下载框立即提供新版本；已安装的用户会收到更新通知（版本号需要更大，如 beta.1 → beta.2）；
- 不带后缀的正式版（如 `v1.1.0`）在内测期间（`KERO_LICENSE_MODE` 不是 `store`）也会上传到许可证服务器，同时建 GitHub 正式版；官网下载框和应用内更新都从许可证服务器取，所以不上传的话没人能更新；
- 已发布的版本也可以手动上传：Actions → **Beta upload** → 填版本号；
- GitHub 上同时建一个预发布版（私有仓库，仅你可见）。

## 日常管理（后台）

| 操作 | 效果 |
|---|---|
| 新建 | 填名字 / 邮箱 / 备注，可一次生成多个；把许可证和官网地址发给测试者 |
| 收回 | 官网立刻不能用它下载；已安装的 Kero 在下次检查时（≤ 6 小时）锁定 |
| 恢复 | 撤销收回 |
| 解绑电脑 | 测试者换电脑时用，之后可在新电脑激活 |
| 删除 | 彻底删除这个许可证 |

列表里能看到每个许可证绑定的电脑名称、系统、最近使用时间、版本和下载次数。

## 费用

Cloudflare Workers 免费版：每天 10 万次请求、KV 每天 10 万次读取 / 1000 次写入、1 GB 存储，内测完全够用。安装包存 KV（单个文件上限 25 MB）。
