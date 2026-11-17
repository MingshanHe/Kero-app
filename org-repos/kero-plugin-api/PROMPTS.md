# Prompts for Claude Code / Codex · 给 AI 的提示词

Replace the `{…}` parts. Kero's "Make a plugin" helper (Settings → Plugins → Development) fills
them in. 把 `{…}` 换成你的内容；Kero 的「做一个插件」向导会帮你填好。

## A. Code plugin · 代码插件

```
你在开发一个 Kero 插件（Kero 是一个桌面科研工作台）。先完整阅读本仓库的 AGENTS.md、kero.d.ts 和 examples/ 目录，只能使用 kero.d.ts 里定义的接口。

我要做的插件：
- 名字：{名字}
- 它做什么：{一两句话}
- 出现在哪里：{命令 / 侧边栏页面 / 今天页卡片 / 设置项}
- 需要的数据：{例如：读取项目和任务；联网访问 api.github.com；调用 AI}
- 界面：使用 Kero 已加载的样式，支持深色模式，提供中文和英文两套文字

要求：
1. 先给出计划：要新建或修改哪些文件，kero-plugin.json 里的 permissions、network 和 contributes 怎么写。等我确认后再写代码。
2. 插件运行在沙盒里：不能用 fetch、XMLHttpRequest、localStorage、window.open、alert、eval；联网用 kero.net.fetch，存储用 kero.storage，弹窗用 kero.ui.confirm。
3. 每个异步调用都要处理失败（断网、没有授权、没配 AI），给用户看得懂的提示，不能让页面空白。
4. 权限只申请真正用到的；network 里的域名写到最具体，不用通配符。
5. 写完运行 npm run build 和 npm run check，修好所有错误，然后告诉我在 Kero 里怎么测试每个功能。
```

## B. Theme · 主题包

```
你在为 Kero 做一个主题包（内容包，不含代码）。先阅读 AGENTS.md 里「Content packs / Theme」一节和 examples/theme/。

主题名：{名字}
风格：{例如：低饱和的森林绿，适合长时间读论文}

要求：
1. 把 kero-plugin.json 改成 kind: "theme"，删掉 main 和 contributes；在 static/theme.json 里写出浅色和深色两套颜色变量，只用 AGENTS.md 列出的变量名。
2. 正文文字和背景的对比度至少 4.5:1，次要文字至少 3:1；把每一对的对比度算出来列给我。
3. 可选的 static/theme.css 只能改颜色、圆角、阴影，不能用 url()、@import、字体文件。
4. 删掉 src/ 里用不到的脚本，然后运行 npm run build 和 npm run check。
```

## C. Pet pack · 宠物包

```
你在为 Kero 的桌面宠物做一个宠物包（内容包，不含代码）。先阅读 AGENTS.md 里「Pet pack」和「The .keropet pixel format」两节，以及 examples/pets/。

主题：{例如：海洋生物}
数量：{3} 只

要求：
1. 每只宠物都是原创形象，不能是任何已有的动画、游戏、品牌角色或吉祥物，也不能只是换个颜色的已有角色。
2. 每只一个 .keropet 文件（放在 static/pets/），严格遵守格式：32×32 的字符图，调色板 2–6 种颜色，每个部件单独用字母，脚站在第 30 行，第 31 行空着，不画眼睛、嘴和描边。
3. static/pack.json 里给每只写名字（中英文）、一句介绍和 2–3 个性格标签；kero-plugin.json 改成 kind: "pet-pack"。
4. 运行 npm run build 和 npm run check；然后在 Kero 里加载这个文件夹，打开宠物小屋 → 图鉴 → 社区宠物看效果，把不可爱或者看不清的改掉。
```

## D. Before release · 发布前自查

```
按 AGENTS.md 里的「Before every release: checklist」逐条检查这个插件。每一条写「通过」或「不通过 + 原因」。不通过的直接修好，修完再运行 npm run build 和 npm run check，最后列出你改了什么。
```
