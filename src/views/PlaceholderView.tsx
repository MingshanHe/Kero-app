import { BookOpen, KanbanSquare, Mail, Send } from "lucide-react";
import type { ViewId } from "../lib/types";

const CONTENT: Partial<Record<ViewId, { title: string; version: string; icon: typeof BookOpen; items: string[] }>> = {
  library: {
    title: "文献库",
    version: "v0.2",
    icon: BookOpen,
    items: [
      "拖入 PDF，按 DOI / arXiv 自动补全标题、作者、期刊",
      "应用内阅读：高亮、批注、框选截图",
      "阅读笔记与高亮双向跳转",
      "文件夹 + 标签 + 智能分组，导出 BibTeX",
      "文献文件与笔记都保存在数据文件夹中，随网盘同步",
    ],
  },
  mail: {
    title: "邮件",
    version: "v0.3",
    icon: Mail,
    items: ["多个 Gmail 账号统一收件箱", "阅读、回复、归档", "邮件一键转为任务，关联项目或投稿", "AI 分类与待办提取（v0.4）"],
  },
  projects: {
    title: "项目 / 实验看板",
    version: "v0.3",
    icon: KanbanSquare,
    items: ["按项目的看板：待办 → 进行中 → 完成", "每个项目汇集相关文献、日报、任务和邮件", "卡片以 Markdown 文件保存，可同步"],
  },
  submissions: {
    title: "论文投稿追踪",
    version: "v0.3",
    icon: Send,
    items: [
      "状态流转：写作 → 投稿 → 审稿中 → 大修/小修 → 接收/拒稿",
      "记录期刊/会议、投稿号、各版本文件",
      "审稿意见逐条回复进度",
      "截止日期自动同步到日历",
    ],
  },
};

export function PlaceholderView({ view }: { view: ViewId }) {
  const c = CONTENT[view];
  if (!c) return null;
  const Icon = c.icon;
  return (
    <div className="placeholder">
      <header className="page-head" data-tauri-drag-region />
      <div className="placeholder-card">
        <div className="placeholder-icon">
          <Icon size={30} />
        </div>
        <h1>
          {c.title} <span className="badge large">{c.version}</span>
        </h1>
        <p className="muted">这个模块正在开发中，计划包含：</p>
        <ul>
          {c.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
