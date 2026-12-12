import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";

import "@fontsource/cormorant-sc/latin-600.css";
import "@fontsource/cormorant-sc/latin-500.css";
import "@fontsource/cormorant-garamond/latin-600.css";
import "@fontsource/cormorant-garamond/latin-500.css";
import "@fontsource/cormorant-garamond/latin-400.css";
import "@fontsource/source-serif-4/latin-400.css";
import "@fontsource/source-serif-4/latin-600.css";
import "@fontsource/source-serif-4/latin-700.css";
import "@fontsource/source-sans-3/latin-400.css";
import "@fontsource/source-sans-3/latin-600.css";
import "@fontsource/source-sans-3/latin-700.css";
import "@fontsource/noto-serif-devanagari/devanagari-400.css";
import "@fontsource/noto-serif-devanagari/devanagari-600.css";
import "@fontsource/noto-serif-devanagari/devanagari-700.css";
import "@fontsource/tiro-devanagari-hindi/devanagari-400.css";

import { APP_VERSION, createUserDataBackup, initializeBetaDataLifecycle } from "@/application/beta-data-lifecycle";
import { initializeBrowserStorage } from "@/data/browser-storage";
import "@/styles/globals.css";
import "@/styles/browser.css";

// Existing repository constructors read storage at module evaluation time.
// Install the bounded/scoped browser adapter before importing that UI graph.
initializeBrowserStorage();
if (!localStorage.getItem("bhashayantra-theme")) localStorage.setItem("bhashayantra-theme", "dark");
const lifecycle = initializeBetaDataLifecycle();
const root = createRoot(document.getElementById("root")!);

if (lifecycle.status === "newer-schema") {
  function exportRecoveryBackup() {
    const backup = createUserDataBackup();
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `BhashaYantra-recovery-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
  root.render(<main className="data-recovery-screen"><section><span>DATA PROTECTION</span><h1>A newer BhashaYantra version is required</h1><p>This device contains data schema {lifecycle.schemaVersion}, but app {APP_VERSION} supports an older schema. Your data has not been changed.</p><button type="button" onClick={exportRecoveryBackup}>Export recovery backup</button><small>Install the latest BhashaYantra build, then reopen the app. Do not reset or uninstall application data.</small></section></main>);
} else {
  void import("@/app/browser-entry").then(({ BrowserEntry }) => {
    root.render(<StrictMode><MotionConfig reducedMotion="user"><BrowserEntry /></MotionConfig></StrictMode>);
  }).catch(() => {
    root.render(<main className="browser-startup-error"><h1>Workstation could not open</h1><p>Your saved local data has not been cleared. Reload the page, or return to the website.</p><a href="/">Back to website</a></main>);
  });
}
