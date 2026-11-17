# GitHub activity · GitHub 动态

A plugin for [Kero](https://github.com/MingshanHe/Kero-app): recent commits of the GitHub
repository each project is linked to (a project's **Code** tab), on a page you can put in the
sidebar and as a card on the Today page. Ctrl / ⌘ + K → "Open GitHub activity".

Kero 插件：每个项目绑定的 GitHub 仓库（项目的「代码」标签）最近的提交，显示在一个可以放进侧边栏的
页面和今天页的卡片里。

## Permissions · 权限

- **read:projects** — to know which projects have a repository (name, colour, repository address).
  读取项目：知道哪些项目绑定了仓库。
- **network: api.github.com** — to read the commits. Nothing else is sent anywhere.
  访问 api.github.com：读取提交记录。不往别的地方发任何东西。

A token is optional (for private repositories and a higher rate limit). It is kept in the
system keychain, never in the data folder. token 可选（私有仓库需要），保存在系统钥匙串里。
