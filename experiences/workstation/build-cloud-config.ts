import { validatePublicSupabaseConfig } from "./src/domain/accounts/public-cloud-config.ts";

/** Server/build-only gate, outside src and never imported by the browser. */
export function assertBuildCloudConfig(values: Readonly<Record<string, string | undefined>>) {
  const authKey = values.VITE_TURNSTILE_AUTH_SITE_KEY;
  const otpKey = values.VITE_TURNSTILE_OTP_SITE_KEY;
  if (Object.keys(values).some(key => key.startsWith("VITE_TURNSTILE_")
    && key !== "VITE_TURNSTILE_AUTH_SITE_KEY" && key !== "VITE_TURNSTILE_OTP_SITE_KEY")) {
    throw new Error("Only public Turnstile site keys belong in browser configuration.");
  }
  if ((authKey || otpKey) && (!authKey || !otpKey || authKey === otpKey
    || ![authKey, otpKey].every(key => /^0x[0-9a-zA-Z_-]{18,26}$/.test(key)))) {
    throw new Error("Provide distinct public Turnstile site keys for Auth and OTP.");
  }
  const permitted = new Set(["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"]);
  if (Object.keys(values).some(key => key.startsWith("VITE_SUPABASE_") && !permitted.has(key))) {
    throw new Error("Unreviewed public cloud variable. Private server configuration must not use the Vite client prefix.");
  }
  const url = values.VITE_SUPABASE_URL;
  const key = values.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url && !key) return null;
  const valid = validatePublicSupabaseConfig(url, key);
  if (!valid) throw new Error("Browser cloud configuration must use a valid HTTPS hosted project URL and publishable key only. Values are not printed.");
  return valid;
}
