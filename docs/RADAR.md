# 论文雷达的数据（给外部 agent / 脚本）

论文雷达（文献 → 论文雷达）的全部数据都是数据文件夹里的普通 JSON，随 Kero 的同步（GitHub 私有仓库 / OneDrive / Dropbox）在各台电脑之间共享。
所以 Claude Code、Codex 这类 agent 拿到数据文件夹或同步仓库的读写权限后，就能读日报、改方向、请求更新，不需要另外的接口。

Kero 自己的 AI 助理也有三个对应的工具：`radar_today`、`radar_search`、`radar_update`。

## 文件

| 文件 | 内容 | 谁写 |
|---|---|---|
| `feeds/profile.json` | 研究方向 | Kero（「方向」页）；agent 也可以改 |
| `feeds/sources.json` | 来源和设置 | Kero（「设置」页） |
| `feeds/days/YYYY-MM-DD.json` | 那一天进入粗筛的论文、分数、AI 总结、每个方向的日报 | Kero（每次更新）；保留 60 天 |
| `feeds/marks.json` | 你对论文做了什么（👍 / 👎、稍后读、已加入文献库） | Kero |
| `feeds/mine.json` | 「我的论文」（种子） | Kero |
| `feeds/request.json` | 请求立即更新 | agent / 助理 |
| `feeds/radar.json`、`feeds/seen.json`、`feeds/claim.json` | 内部状态（上次抓取的时间、看过的论文、两台电脑的认领） | Kero；不要改 |

## `feeds/profile.json`

```json
{
  "v": 1,
  "about": "我最近在做……（用来生成方向的那段话）",
  "directions": [
    {
      "id": "dir…",
      "name": "VLA / 世界模型",
      "desc": "做什么、关心什么、不关心什么（AI 打分时用）",
      "weight": 1,
      "cats": ["cs.RO", "cs.CV"],
      "must": [],
      "plus": ["vision-language-action", "world model"],
      "exclude": ["medical"],
      "authors": [{ "name": "Jane Doe", "openalex": "A1234567890" }],
      "seeds": { "collections": ["<收藏夹 id>"], "tags": [], "mine": true },
      "off": false
    }
  ]
}
```

- `weight`：0.5–2，主方向调高。
- `must`：至少出现一个，否则不算这个方向；一般留空。
- `authors[].openalex`：可选，用来区分同名的人。

## `feeds/days/YYYY-MM-DD.json`

```json
{
  "v": 1,
  "date": "2026-11-24",
  "fetched": 312,
  "papers": [
    {
      "key": "arxiv:2611.20101",
      "title": "…",
      "authors": ["…"],
      "abstract": "…",
      "url": "https://arxiv.org/abs/2611.20101",
      "arxiv": "2611.20101",
      "doi": "",
      "venue": "arXiv cs.RO",
      "date": "2026-11-24",
      "src": ["arxiv:cs.RO", "s2rec"],
      "d": { "<direction id>": { "l": 0.71, "ai": 8, "f": 8 } },
      "sum": "简短总结（每篇都有；语言和长度见 sources.json 的 sumLang / sumLen）",
      "sl": "zh",
      "why": "为什么和你相关",
      "tags": ["code", "real"],
      "followed": ["Jane Doe"],
      "found": "2026-11-24T01:16:00Z"
    }
  ],
  "reports": { "<direction id>": { "md": "### …", "at": "…", "model": "…", "papers": ["arxiv:…"] } },
  "weekly": { "<direction id>": { "md": "…" } },
  "runs": [{ "at": "…", "by": "MacBook-Pro", "manual": false, "counts": { "arXiv": 312 }, "errors": [], "ai": { "requests": 6, "papers": 60, "input": 0, "output": 0 } }]
}
```

- **`d[方向].l`**：本地粗筛的分数，0–1。
- **`d[方向].ai`**：AI 给的相关度，0–10。
- **`sum` / `sl`**：AI 总结和它的语言。每天打分上限之内的论文在打分时一起写总结；其余进入粗筛的论文（`sources.json` 的 `sumAll` 打开时）用只写总结的一轮补上，不计入打分上限。
- **`d[方向].f`**：最终分 = 相关度 × 方向权重 + 关注作者的加分。8 分以上算「必读」，6–8 分算「值得一看」。
- **日报里的 `[P1]`、`[P2]`**：对应 `reports[…].papers` 里的第 1、2 篇。
- **`tags` 的取值**：
  - `code`：有代码
  - `real`：实物实验
  - `sim`：仿真
  - `dataset`：数据集
  - `benchmark`：基准
  - `survey`：综述
  - `theory`：理论

## 请求更新：`feeds/request.json`

```json
{ "at": "2026-11-24T08:00:00Z", "by": "my-agent" }
```

- Kero 开着时会发现这个文件变了，如果 `at` 比上次更新晚（并且在 24 小时以内），就立刻更新一次：抓取所有来源、打分、写日报。
- Kero 没开时，下次打开后第一次检查时处理（大约一分钟后）。
- 通过同步仓库写这个文件也可以：同步到电脑上之后生效。
