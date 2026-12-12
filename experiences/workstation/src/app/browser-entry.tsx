import { lazy, Suspense, useState, useSyncExternalStore } from "react";
import { isLocalMigrationPreview } from "@/application/browser-mode";
import { createUserDataBackup, initializeBetaDataLifecycle } from "@/application/beta-data-lifecycle";
import { downloadBrowserBlob } from "@/application/browser-files";
import { WorkspaceToolBoundary } from "@/components/WorkspaceToolBoundary";
import { getAccountStorageScope, getBrowserStorageWarning, subscribeStorageScope, subscribeStorageWarning } from "@/data/browser-storage";
import { I18nProvider } from "@/i18n/I18nProvider";
import { AppEntryGate } from "@/features/auth/AppEntryGate";
import { WorkspaceAuthProvider } from "@/features/settings/useWorkspaceAuth";

const App = lazy(() => import("@/app/App"));

function Workstation() {
  return (
    <WorkspaceToolBoundary>
      <Suspense fallback={<p role="status">Opening workstation…</p>}>
        <App />
      </Suspense>
    </WorkspaceToolBoundary>
  );
}

function AccountWorkspace() {
  const [lifecycle] = useState(() => initializeBetaDataLifecycle());
  const storageWarning = useSyncExternalStore(subscribeStorageWarning, getBrowserStorageWarning);
  const preview = isLocalMigrationPreview();
  if (lifecycle.status === "newer-schema") {
    return <main className="browser-startup-error"><h1>A newer workstation is required</h1><p>This account has newer local data. Nothing has been reset or downgraded.</p><button type="button" onClick={() => downloadBrowserBlob(new Blob([JSON.stringify(createUserDataBackup(), null, 2)], { type: "application/json" }), "BhashaYantra-recovery.json")}>Export recovery backup</button><a href="/" target="_top">Back to website</a></main>;
  }
  return (
    <I18nProvider>
      {storageWarning && <aside className="migration-preview-bar" role="status">{storageWarning}</aside>}
      {preview ? <>
        <aside className="migration-preview-bar" aria-label="Local migration preview">
          <span>Local browser preview <small>· No account or paid licence activated · Cloud disconnected</small></span>
          <a href="/" target="_top">Website ↗</a>
        </aside>
        <Workstation />
      </> : <AppEntryGate><Workstation /></AppEntryGate>}
    </I18nProvider>
  );
}

function ScopedWorkspace() {
  const scope = useSyncExternalStore(subscribeStorageScope, getAccountStorageScope);
  return <AccountWorkspace key={scope} />;
}

export function BrowserEntry() {
  return <WorkspaceAuthProvider><ScopedWorkspace /></WorkspaceAuthProvider>;
}
