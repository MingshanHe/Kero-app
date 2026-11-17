export {};

// A page in the sidebar. Kero's styles (buttons, .card, .muted, tables) are already loaded.
const app = document.getElementById("app")!;

async function draw() {
  try {
    const [projects, tasks] = await Promise.all([kero.projects.list(), kero.tasks.list()]);
    app.innerHTML = `<h1>My plugin</h1><div class="card"><table><tr><th>Project</th><th>Tasks</th></tr>${projects
      .map((p) => `<tr><td>${escape(p.name)}</td><td>${tasks.filter((t) => t.projectId === p.id).length}</td></tr>`)
      .join("")}</table></div>`;
  } catch (e) {
    app.innerHTML = `<p class="error">${escape(String(e))}</p>`;
  }
}

function escape(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

void draw();
