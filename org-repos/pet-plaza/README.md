# 🐾 Pet plaza · 宠物广场

Where [Kero](https://kero-agent.github.io/Kero-app/)'s desktop pets live and visit each other.
Kero 的桌面宠物在这里安家、互相串门。

**You don't need to do anything here by hand: everything happens inside Kero (Pet house → Friends).**
**这里不需要手动操作：一切都在 Kero 里完成（宠物小屋 → 朋友）。**

## How it works · 怎么运作

- **A home is an issue** titled `home: <your GitHub name>`, opened by Kero when you sign in. Its
  body is your pet's public card: name, look, level, mood, a line about it, your public key.
  **每个家是一条 issue**，标题 `home: <你的用户名>`，登录时由 Kero 打开。正文是宠物的公开名片。
- **Messages are comments** in the receiver's home — friend requests, visits, gifts, notes. They
  are sealed with the receiver's key (X25519 + XSalsa20-Poly1305): only they can read them. What
  everyone can see is that someone wrote in someone's home.
  **留言是对方家里的评论**，用对方的公钥加密，只有对方能解开。别人只能看到「谁在谁家留过言」。
- **Kero's GitHub App** is installed only on this repository, with Issues read/write. Signing in
  gives Kero a token that can't touch your own repositories or gists.
  **Kero 的 GitHub App 只装在这个仓库上**，权限只有 Issues 读写，碰不到你自己的仓库和 gist。
- **Not shared, ever:** your research, journal, mail, calendar, and your pet's memory and chats.
  **永远不会分享**：研究数据、日记、邮件、日程、宠物的记忆和聊天记录。

## Housekeeping (GitHub Actions) · 自动维护

| Workflow | What it does |
|---|---|
| `homes.yml` | New homes: the title must match the author and each person has one open home; good ones get the `home` label. Closed homes (their owner left) are emptied and locked. Every hour, `homes.json` lists the homes shown in the plaza. |
| `cleanup.yml` | Every day, messages older than 30 days are deleted. |

## Leaving · 退出

Kero → Pet house → Friends → **Leave pet friends**: your messages are deleted, your home is
emptied and closed, and the workflow removes the rest and locks it. To have the issue itself
deleted, open a report and ask.
Kero → 宠物小屋 → 朋友 → **退出宠物社交**：删掉你发过的留言，清空并关闭你的家，Action 会删掉其余留言并锁定。
要连 issue 一起删除，提一个举报说明即可。

## Reports and blocking · 举报和拉黑

- Block someone in Kero (Friends → ⋯ → Block): their messages are ignored from then on.
  在 Kero 里拉黑（朋友 → ⋯ → 拉黑），他发来的东西都会被忽略。
- Cards or behaviour that break the [code of conduct](https://github.com/Kero-Agent/.github/blob/main/CODE_OF_CONDUCT.md):
  [open a report](../../issues/new?template=report.yml). Maintainers can block a user from the
  organisation and add them to `blocklist.json`, which hides their home from the plaza.

## Files · 文件

| File | |
|---|---|
| `homes.json` | Homes shown in the plaza (built by `homes.yml`) |
| `blocklist.json` | `[{ "login": "...", "reason": "..." }]` — hidden from the plaza, new homes closed |
| `featured.json` | Pets picked by maintainers |
| `events.json` | Small events (e.g. "study together for 5 hours this week") |
| `app.json` | The Kero GitHub App's Client ID (public), read by Kero when it isn't built in |

## Setting up (maintainers) · 维护者设置

1. Labels: create `home` and `report`.
2. Settings → Actions → General → Workflow permissions: **Read and write**.
3. The Kero GitHub App: installed on this repository only (see Kero's docs for the App settings).
   Put its **Client ID** (public; never the client secret or private key) in `app.json` —
   `{ "clientId": "Iv23…" }` — and Kero turns pet friends on, without a new release.
4. Branch protection on `main` (the workflows push `homes.json`; allow GitHub Actions to push, or
   keep `main` unprotected in this repository).
