export {};

// The background script: registers commands and listens to events. It has no page of its own.
kero.commands.register("hello", async () => {
  const greeting = (await kero.settings.get<string>("greeting")) || "Hello";
  const projects = await kero.projects.list();
  await kero.ui.toast(`${greeting}! ${projects.length} projects.`);
});

kero.on("task.done", (t: { title: string }) => {
  console.log("task done:", t.title);
});
