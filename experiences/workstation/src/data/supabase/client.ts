import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";

import { authSessionStorage, setRememberSessionPreference } from "@/data/supabase/auth-session-storage";
import { getRawBrowserStorage } from "@/data/browser-storage";
import { isLocalMigrationPreview } from "@/application/browser-mode";
import { validatePublicSupabaseConfig } from "@/domain/accounts/public-cloud-config";
export { validatePublicSupabaseConfig } from "@/domain/accounts/public-cloud-config";

const publicConfig = isLocalMigrationPreview() ? null : validatePublicSupabaseConfig(
  import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);
export const supabaseUrl = publicConfig?.url;
export const supabasePublishableKey = publicConfig?.publishableKey;
export const isSupabaseConfigured = publicConfig !== null;

// Match the SDK's existing project-scoped key so previously remembered
// sessions still resolve and logout can clear the same namespace.
const workstationStorageKey = publicConfig
  ? `sb-${new URL(publicConfig.url).hostname.split(".")[0]}-auth-token`
  : null;

// Serialize just the synchronous storage commit, never network or CAPTCHA work.
// The shared revision also catches a logout that leaves an already-empty slot.
const revisionKey = "bhashayantra:web:auth:revision:" + workstationStorageKey;
function commit(key: string, write: () => void) {
  if (key !== workstationStorageKey) return write();
  const update = () => {
    write();
    getRawBrowserStorage("local").setItem(revisionKey, crypto.randomUUID());
  };
  if (globalThis.navigator?.locks) return navigator.locks.request(revisionKey, update);
  return update();
}

export function captureSessionRevision() {
  const revision = getRawBrowserStorage("local").getItem(revisionKey);
  const previous = workstationStorageKey && authSessionStorage.getItem(workstationStorageKey);
  return () => revision === getRawBrowserStorage("local").getItem(revisionKey)
    && previous === (workstationStorageKey && authSessionStorage.getItem(workstationStorageKey));
}

export const supabase: SupabaseClient | null = publicConfig && workstationStorageKey
  ? createClient(publicConfig.url, publicConfig.publishableKey, {
      auth: {
        persistSession: true,
        storage: {
          getItem: authSessionStorage.getItem,
          setItem: (key, value) => commit(key, () => authSessionStorage.setItem(key, value)),
          removeItem: key => commit(key, () => authSessionStorage.removeItem(key)),
        },
        storageKey: workstationStorageKey,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        flowType: "pkce",
      },
    })
  : null;

export function clearWorkstationSessionStorage(current: () => boolean) {
  if (!workstationStorageKey) return;
  return commit(workstationStorageKey, () => {
    if (!current()) throw new Error("Session changed during logout");
    for (const suffix of ["", "-code-verifier", "-user"]) {
      authSessionStorage.removeItem(workstationStorageKey + suffix);
    }
  });
}

// The SDK normally clears the shared slot *after* the remote logout. Bind
// both the grant being revoked and the eventual deletion to this snapshot.
export async function signOutCapturedSession(current: () => boolean) {
  if (!publicConfig || !workstationStorageKey || !current()) return;
  const snapshot = authSessionStorage.getItem(workstationStorageKey);
  const scoped = createClient(publicConfig.url, publicConfig.publishableKey, {
    auth: {
      storageKey: workstationStorageKey, persistSession: true, skipAutoInitialize: true,
      autoRefreshToken: false, detectSessionInUrl: false,
      storage: {
        getItem: key => key === workstationStorageKey ? snapshot : null,
        setItem: () => { throw new Error("Cannot replace session during logout"); },
        removeItem: key => key === workstationStorageKey ? clearWorkstationSessionStorage(current) : undefined,
      },
    },
  });
  try {
    return await scoped.auth.signOut({ scope: "local" });
  } finally {
    await scoped.auth.dispose();
  }
}

// setSession awaits /user before saving and may remove storage on error. Give
// this transaction a write-only adapter, so it can never erase another login.
export async function publishVerifiedSession(session: Session, remember: boolean, current: () => boolean) {
  if (!publicConfig || !workstationStorageKey || !current() || !globalThis.navigator?.locks) {
    throw new Error("Secure session publication unavailable");
  }
  const publisher = createClient(publicConfig.url, publicConfig.publishableKey, {
    auth: {
      storageKey: workstationStorageKey, persistSession: true, skipAutoInitialize: true,
      autoRefreshToken: false, detectSessionInUrl: false,
      storage: {
        getItem: () => null,
        removeItem: () => {},
        setItem: (key, value) => commit(key, () => {
          const next = JSON.parse(value);
          if (key !== workstationStorageKey || !current() || next.access_token !== session.access_token
            || next.user?.id !== session.user.id) throw new Error("Session changed before publication");
          setRememberSessionPreference(remember);
          authSessionStorage.setItem(key, value);
        }),
      },
    },
  });
  try {
    return await publisher.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
  } finally {
    await publisher.auth.dispose();
  }
}

/** Each OTP/password transaction owns its credentials until explicit publication. */
export function createOtpAuthClient(): SupabaseClient | null {
  if (!publicConfig) return null;
  return createClient(publicConfig.url, publicConfig.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: `bhashayantra-web-otp-${crypto.randomUUID()}`,
      flowType: "pkce",
    },
  });
}
