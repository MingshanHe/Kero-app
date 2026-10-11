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
}
