import { esc, load } from "../github";

const app = document.getElementById("app")!;
const zh = kero.env.lang === "zh";
const today = new Date().toDateString();

load(false)
  .then((list) => {
    const commits = list.flatMap((r) => r.commits.filter((c) => new Date(c.date).toDateString() === today).map((c) => ({ ...c, project: r.project })));
    app.innerHTML = list.length
      ? `<b style="font-size:22px">${commits.length}</b> <span class="muted">${zh ? "个提交" : commits.length === 1 ? "commit" : "commits"}</span>` +
        (commits[0] ? `<div class="small muted">${esc(commits[0].project)}: ${esc(commits[0].message)}</div>` : "")
      : `<span class="muted small">${zh ? "还没有项目绑定 GitHub 仓库。" : "No project has a GitHub repository yet."}</span>`;
  })
  .catch((e) => (app.innerHTML = `<span class="error small">${esc(String((e as Error).message ?? e))}</span>`));
