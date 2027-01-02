import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { loadEnv } from "vite";
import { assertBuildCloudConfig } from "./build-cloud-config.ts";

const directory = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ mode }) => {
  const fileValues = loadEnv(mode, directory, ["VITE_SUPABASE_", "VITE_TURNSTILE_"]);
  const processValues = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^VITE_(SUPABASE|TURNSTILE)_/.test(key)));
  // Reject private/partial cloud values before Vite can inject any client bytes.
  const connected = assertBuildCloudConfig({ ...fileValues, ...processValues }, process.env);
  return {
  base: "/workstation/",
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify("0.1.0-web"),
    __TURNSTILE_ORIGINS__: JSON.stringify(connected ? {
      app: process.env.BHASHAYANTRA_WEB_ORIGIN,
      captcha: process.env.BHASHAYANTRA_CAPTCHA_ORIGIN,
    } : null),
  },
  resolve: { alias: { "@": path.resolve(directory, "src") } },
  // Discover these lazy editors and exporters at dev startup so opening a paper
  // or downloading its work cannot trigger an optimizer page reload mid-session.
  optimizeDeps: { include: [
    "docx", "jszip", "prosemirror-commands", "prosemirror-history", "prosemirror-keymap", "prosemirror-model",
    "prosemirror-schema-list", "prosemirror-state", "prosemirror-tables", "prosemirror-view",
  ] },
  build: { sourcemap: false, manifest: true },
  test: {
    include: ["src/**/*.test.ts"],
    // Keep concurrent curriculum and workbook fixtures within their test budgets.
    maxWorkers: 2,
    // Unit tests must never inherit the developer's real connected backend.
    // Tests of the adapter explicitly stub synthetic public configuration.
    env: { VITE_SUPABASE_URL: "", VITE_SUPABASE_PUBLISHABLE_KEY: "" },
  },
  server: {
    host: "127.0.0.1", port: 5174, strictPort: true,
    forwardConsole: false,
    ws: { path: "hmr" },
    watch: { ignored: ["**/dist/**"] },
    headers: {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(self), geolocation=()",
    },
  },
  };
});
