import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { authSessionStorage } from "@/data/supabase/auth-session-storage";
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

export const supabase: SupabaseClient | null = publicConfig && workstationStorageKey
  ? createClient(publicConfig.url, publicConfig.publishableKey, {
      auth: {
        persistSession: true,
        storage: authSessionStorage,
        storageKey: workstationStorageKey,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        flowType: "pkce",
      },
    })
  : null;

export function clearWorkstationSessionStorage() {
  if (!workstationStorageKey) return;
  for (const suffix of ["", "-code-verifier", "-user"]) {
    authSessionStorage.removeItem(workstationStorageKey + suffix);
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
