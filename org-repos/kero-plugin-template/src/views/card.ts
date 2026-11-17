export {};

// A small card on the Today page (height set in kero-plugin.json, or kero.ui.setHeight).
const app = document.getElementById("app")!;
kero.tasks
  .list()
  .then((tasks) => {
    const doing = tasks.filter((t) => t.state === "doing").length;
    app.innerHTML = `<b style="font-size:22px">${doing}</b> <span class="muted">tasks in progress</span>`;
  })
  .catch((e) => (app.innerHTML = `<span class="error">${String(e)}</span>`));
