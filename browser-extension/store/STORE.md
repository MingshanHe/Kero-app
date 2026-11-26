# Kero Connector — Chrome 网上应用店上架材料

上传的包：`site/downloads/Kero-Connector-<版本>.zip`（官网可下载：https://mingshanhe.github.io/Kero-app/downloads/），或用 `scripts/package-extension.sh` 自己打包。图片在本目录：
- 图标 128×128：包里的 `icons/icon128.png`
- 截图 1280×800：`screenshot-zh.png`、`screenshot-en.png`
- 小宣传图 440×280：`promo-440x280.png`

## 上架步骤（约 10 分钟）
1. 打开 https://chrome.google.com/webstore/devconsole ，用你的 Google 账号登录，注册开发者（一次性 5 美元），填联系邮箱并验证。
2. 「新增项」→ 上传 zip。
3. **商品详情**：名称、简介、详细说明、类别、语言、截图、小宣传图，从下面复制。
4. **隐私权**：单一用途、各项权限的理由、数据使用，从下面复制；隐私政策网址填 `https://mingshanhe.github.io/Kero-app/connector-privacy.html`。
5. **分发**：公开；所有地区。
6. 「提交审核」。一般几天通过；通过后把商店链接发给我，我把它放进 Kero 官网和设置页。

## 商品详情

**名称**：Kero Connector（中文界面里显示「Kero 文献助手」）

**简短说明**（≤132 字符）
- 中文：一键把网页上的论文（信息和 PDF 全文）保存到 Kero 文献库。
- English: Save the paper on the page — its details and the PDF — into your Kero library in one click.

**详细说明**（中文）
Kero 是一个给研究者用的桌面应用（日报、日历、文献库、项目、投稿……）。Kero 文献助手把浏览器和 Kero 的文献库连起来：
• 在期刊、会议、arXiv、OpenReview、Google Scholar 打开的论文页，或直接打开的 PDF 上，点工具栏的 Kero 图标；
• 自动识别标题、作者、期刊 / 会议、年份、DOI / arXiv，可以先改一下，再选收藏夹、加标签；
• 点「保存到 Kero」：论文信息和 PDF 全文一起存进文献库。PDF 用浏览器自己的登录状态下载，学校订阅的期刊也能下；
• 文献库里已有的论文会提示，可以只补上 PDF。
插件只和你电脑上运行的 Kero 通信（本机 127.0.0.1），不把任何数据发到其他服务器。需要先安装并打开 Kero 0.18 或更新的版本：https://mingshanhe.github.io/Kero-app/

**Detailed description** (English)
Kero is a desktop app for researchers (journal, calendar, paper library, projects, submissions…). Kero Connector links your browser to Kero's library:
• On a paper's page — a journal, a conference, arXiv, OpenReview, a page opened from Google Scholar, or a PDF itself — click the Kero icon.
• Title, authors, venue, year and DOI / arXiv id are recognised; fix them if needed, pick a collection, add tags.
• Click "Save to Kero": the details and the full-text PDF go into your library. The PDF is downloaded with the browser's own sign-ins, so your institution's subscriptions work.
• Papers already in the library are flagged; you can just add the PDF.
The extension only talks to Kero running on your own computer (127.0.0.1) and sends nothing to any other server. Requires Kero 0.18 or newer: https://mingshanhe.github.io/Kero-app/

**类别**：工作流程与规划 / Workflow & Planning（或「教育」）
**语言**：中文（简体）、English、日本語、한국어

## 隐私权（Privacy practices）

**单一用途（Single purpose）**
把用户正在看的论文（书目信息和 PDF）保存到用户自己电脑上的 Kero 文献库。
Save the paper the user is viewing (its bibliographic details and PDF) into the user's own Kero library on the same computer.

**权限理由（Permission justification）**
- `activeTab`：只在用户点击插件图标时，读取当前标签页里的论文信息（网页 meta 标签），并下载这一页的 PDF。 / Read the paper's details (page metadata) and download its PDF from the current tab, only when the user clicks the extension.
- `scripting`：在用户点击后，往当前标签页注入一段只读的脚本，读取论文的 meta 标签。 / Inject a read-only script into the current tab after the user's click to read the paper's metadata tags.
- `storage`：记住用户上次选的收藏夹和标签，以及 Kero 使用的本机端口。 / Remember the last chosen collection and tags, and the local port Kero uses.
- 主机权限 `http://127.0.0.1/*`：和用户电脑上运行的 Kero 应用通信（只在本机）。 / Talk to the Kero app running on the user's own computer (loopback only).
- 可选主机权限 `https://*/*`、`http://*/*`：只有在 PDF 位于另一个网站（例如出版商的 PDF 服务器）时，才在用户同意后请求那个网站的访问权限，用来下载 PDF。 / Requested only when the PDF is hosted on another site than the page (e.g. a publisher's PDF server), with the user's consent, to download that PDF.
- 远程代码：**不使用**。 / Remote code: **No**.

**数据使用（Data usage）**
- 收集的数据类型：网站内容（用户点击时，当前论文页的书目信息和 PDF）。 / Website content (the bibliographic details and PDF of the current paper page, when the user clicks).
- 这些数据只发送到用户自己电脑上的 Kero（127.0.0.1），不出售、不转让给第三方、不用于与单一用途无关的目的、不用于信用评估。 / Sent only to Kero on the user's own computer; not sold or transferred to third parties, not used for unrelated purposes or creditworthiness.
- 勾选三项声明（不出售 / 不用于无关用途 / 不用于信贷）。

**隐私政策网址**：https://mingshanhe.github.io/Kero-app/connector-privacy.html
