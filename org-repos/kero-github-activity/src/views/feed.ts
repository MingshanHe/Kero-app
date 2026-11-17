import { ago, esc, load, tr, type RepoCommits } from "../github";

const app = document.getElementById("app")!;
const zh = kero.env.lang === "zh";

function draw(list: RepoCommits[]) {
  if (!list.length) {
    app.innerHTML = `<h1>GitHub</h1><p class="muted">${esc(tr("noRepo"))}</p>`;
    return;
  }
  app.innerHTML =
    `<div class="row" style="justify-content:space-between"><h1>GitHub</h1><button id="refresh">${zh ? "刷新" : "Refresh"}</button></div>` +
    list
      .map(
        (r) => `<div class="card"><div class="row"><span style="width:10px;height:10px;border-radius:50%;background:${esc(r.color)}"></span><b>${esc(r.project)}</b><span class="muted small">${esc(r.repo)}</span></div>
        ${r.error ? `<p class="error small">${esc(r.error)}</p>` : ""}
        <div class="list">${r.commits
          .map((c) => `<div><code class="tag">${esc(c.sha)}</code> ${esc(c.message)} <span class="muted small">· ${esc(c.author)} · ${esc(ago(c.date))}</span></div>`)
          .join("")}</div></div>`,
      )
      .join("");
  document.getElementById("refresh")!.onclick = () => void run(true);
}

async function run(force: boolean) {
  try {
    draw(await load(force));
  } catch (e) {
    app.innerHTML = `<h1>GitHub</h1><p class="error">${esc(String((e as Error).message ?? e))}</p>`;
  }
}

app.innerHTML = `<p class="muted">${zh ? "读取中…" : "Loading…"}</p>`;
void run(false);
