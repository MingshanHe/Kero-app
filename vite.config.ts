import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// @ts-expect-error process is provided by Node when Vite loads this file
const host: string | undefined = process.env.TAURI_DEV_HOST;

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: ["es2021", "safari15"],
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      // Main window, the desktop overview window, note windows, the desktop pet and the iPhone app.
      input: { main: "index.html", widget: "widget.html", note: "note.html", mobile: "mobile.html", pet: "pet.html" },
    },
  },
});
