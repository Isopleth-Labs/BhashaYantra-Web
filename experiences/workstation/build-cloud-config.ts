import { validatePublicSupabaseConfig } from "./src/domain/accounts/public-cloud-config.ts";

type Environment = Readonly<Record<string, string | undefined>>;

function isOrigin(value: string | undefined) {
  return !!value && /^https:\/\/[a-z0-9.-]+$/.test(value) && new URL(value).origin === value;
}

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
  const manifest = release.BHASHAYANTRA_V2_AUTH_MANIFEST;
  const origin = release.BHASHAYANTRA_WEB_ORIGIN;
  const captchaOrigin = release.BHASHAYANTRA_CAPTCHA_ORIGIN;
  if (!url && !key && !authKey && !otpKey && target === undefined && manifest === undefined
    && origin === undefined && captchaOrigin === undefined) return null;
  const valid = validatePublicSupabaseConfig(url, key);
  if (!valid) throw new Error("Browser cloud configuration must use a valid HTTPS hosted project URL and publishable key only. Values are not printed.");
  if (target !== "v2" || !authKey || !otpKey || !isOrigin(origin) || !isOrigin(captchaOrigin)
    || captchaOrigin === origin || captchaOrigin === valid.url || captchaOrigin === "https://challenges.cloudflare.com") {
    throw new Error("Connected builds require V2, separate HTTPS app and CAPTCHA origins and both site keys.");
  }
  // Compare public identifiers with the independently approved V2 inventory.
  // Neither widget secret belongs in this build.
  const actual = { target, origin, captchaOrigin, supabaseOrigin: valid.url, publishableKey: valid.publishableKey,
    authSiteKey: authKey, otpSiteKey: otpKey };
  let approved: Record<string, unknown>;
  try {
    approved = JSON.parse(manifest ?? "");
  } catch {
    throw new Error("Missing or invalid V2 public authentication manifest.");
  }
  if (!approved || typeof approved !== "object" || Object.keys(approved).length !== Object.keys(actual).length
    || Object.entries(actual).some(([name, value]) => !Object.hasOwn(approved, name) || approved[name] !== value)) {
    throw new Error("Public authentication configuration does not match the approved V2 release.");
  }
  return valid;
}
