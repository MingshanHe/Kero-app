import { api } from "./api";

/** Send uncaught JS errors to Kero's log file (Settings → About → Diagnostics). */
export function installErrorLogging(where: string) {
  const send = (message: string) => void api.diagLog("error", `[${where}] ${message}`).catch(() => {});
  window.addEventListener("error", (e) => {
    const loc = e.filename ? ` (${e.filename.split("/").pop()}:${e.lineno}:${e.colno})` : "";
    send(`${e.message}${loc}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason;
    send(`unhandled promise rejection: ${r instanceof Error ? `${r.message} ${(r.stack || "").split("\n").slice(1, 4).join(" | ")}` : String(r)}`);
  });
  // The main window loading long after Kero started means its page was reloaded: by hand, or
  // because the system ended the page's process (e.g. out of memory). Worth a line in the log.
  if (where === "main")
    void api
      .diagUptime()
      .then((ms) => {
        if (ms > 20_000) void api.diagLog("warn", `[main] page loaded ${Math.round(ms / 1000)} s after start-up (reloaded; the web view process may have been ended)`).catch(() => {});
      })
      .catch(() => {});
}
