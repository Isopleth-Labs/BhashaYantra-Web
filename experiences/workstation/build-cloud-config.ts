import { createHash } from "node:crypto";
import { validatePublicSupabaseConfig } from "./src/domain/accounts/public-cloud-config.ts";

type Environment = Readonly<Record<string, string | undefined>>;

/** Server/build-only gate, outside src and never imported by the browser. */
export function assertBuildCloudConfig(values: Environment, release: Environment = {}) {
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
  const target = release.BHASHAYANTRA_AUTH_TARGET;
  const expected = release.BHASHAYANTRA_V2_AUTH_SHA256;
  const origin = release.BHASHAYANTRA_WEB_ORIGIN;
  if (!url && !key && !authKey && !otpKey && target === undefined && expected === undefined && origin === undefined) return null;
  const valid = validatePublicSupabaseConfig(url, key);
  if (!valid) throw new Error("Browser cloud configuration must use a valid HTTPS hosted project URL and publishable key only. Values are not printed.");
  if (target !== "v2" || !authKey || !otpKey || !origin || !/^https:\/\/[a-z0-9.-]+$/.test(origin)
    || new URL(origin).origin !== origin) {
    throw new Error("Connected builds require the V2 target, its HTTPS origin and both Turnstile site keys.");
  }
  // The trusted release job supplies this pin independently of Vite's inputs.
  // Bind both widget roles in order so swapping otherwise valid keys fails.
  const digest = createHash("sha256").update(JSON.stringify([target, origin, valid.url, valid.publishableKey, authKey, otpKey])).digest("hex");
  if (digest !== expected) throw new Error("Public authentication configuration does not match the approved V2 release.");
  return valid;
}
