import { describe, expect, it } from "vitest";
import { assertBuildCloudConfig } from "../../../build-cloud-config.ts";

const url = "https://abcdefghijklmnopqrst.supabase.co";
const publicKey = ["sb", "publishable", "evaluation-only-0123456789"].join("_");
describe("public cloud build policy", () => {
  const auth = "0x" + "A".repeat(22);
  const otp = "0x" + "B".repeat(22);
  const origin = "https://isolated.example.test";
  const captchaOrigin = "https://captcha.example.test";
  const cloud = { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: publicKey };
  const keys = { VITE_TURNSTILE_AUTH_SITE_KEY: auth, VITE_TURNSTILE_OTP_SITE_KEY: otp };
  const fields = { ...cloud, ...keys };
  const release = {
    BHASHAYANTRA_AUTH_TARGET: "v2", BHASHAYANTRA_WEB_ORIGIN: origin,
    BHASHAYANTRA_CAPTCHA_ORIGIN: captchaOrigin,
    BHASHAYANTRA_V2_AUTH_MANIFEST: JSON.stringify({
      target: "v2", origin, captchaOrigin, supabaseOrigin: url, publishableKey: publicKey, authSiteKey: auth, otpSiteKey: otp,
    }),
  };
  it("allows an offline build or the independently pinned V2 configuration", () => {
    expect(assertBuildCloudConfig({})).toBeNull();
    expect(assertBuildCloudConfig(fields, release)).toEqual({ url, publishableKey: publicKey });
    for (const partial of [{}, cloud, keys, { ...fields, VITE_TURNSTILE_AUTH_SITE_KEY: "" }]) {
      expect(() => assertBuildCloudConfig(partial, release)).toThrow();
    }
    expect(() => assertBuildCloudConfig(cloud)).toThrow();
    expect(() => assertBuildCloudConfig(fields)).toThrow();
  });
  it("requires a distinct, pinned HTTPS challenge origin even if a bad manifest matches", () => {
    for (const value of [undefined, origin, url, "http://captcha.test", captchaOrigin + "/", "https://challenges.cloudflare.com"]) {
      const manifest = { ...JSON.parse(release.BHASHAYANTRA_V2_AUTH_MANIFEST), captchaOrigin: value };
      expect(() => assertBuildCloudConfig(fields, { ...release, BHASHAYANTRA_CAPTCHA_ORIGIN: value,
        BHASHAYANTRA_V2_AUTH_MANIFEST: JSON.stringify(manifest) })).toThrow();
    }
    expect(() => assertBuildCloudConfig(fields, { ...release, BHASHAYANTRA_CAPTCHA_ORIGIN: "https://other.test" })).toThrow();
  });
  it("rejects the wrong target, origin, project, public key or widget roles before bundling", () => {
    for (const change of [
      { BHASHAYANTRA_AUTH_TARGET: "v1" }, { BHASHAYANTRA_WEB_ORIGIN: "https://other.example.test" },
      { BHASHAYANTRA_V2_AUTH_MANIFEST: undefined }, { BHASHAYANTRA_V2_AUTH_MANIFEST: "{" },
      { BHASHAYANTRA_V2_AUTH_MANIFEST: "null" }, { BHASHAYANTRA_V2_AUTH_MANIFEST: "{}" },
    ]) expect(() => assertBuildCloudConfig(fields, { ...release, ...change })).toThrow();
    for (const change of [
      { VITE_SUPABASE_URL: "https://zzzzzzzzzzzzzzzzzzzz.supabase.co" },
      { VITE_SUPABASE_PUBLISHABLE_KEY: publicKey + "x" },
      { VITE_TURNSTILE_OTP_SITE_KEY: auth }, { VITE_TURNSTILE_AUTH_SITE_KEY: "bad" },
      { VITE_TURNSTILE_OTP_SITE_KEY: auth, VITE_TURNSTILE_AUTH_SITE_KEY: otp },
      { ["VITE_" + "TURNSTILE_SECRET"]: "private" },
    ]) expect(() => assertBuildCloudConfig({ ...fields, ...change }, release)).toThrow();
  });
  it("rejects a private key before it can be substituted into emitted JavaScript", () => {
    const privateValue = ["sb", "secret", "evaluation-only-0123456789"].join("_");
    expect(() => assertBuildCloudConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: privateValue })).toThrow(/publishable/);
    try { assertBuildCloudConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: privateValue }); }
    catch (error) { expect(String(error)).not.toContain(privateValue); }
  });
  it("rejects partial or extra public cloud configuration", () => {
    expect(() => assertBuildCloudConfig({ VITE_SUPABASE_URL: url })).toThrow();
    expect(() => assertBuildCloudConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: publicKey, VITE_SUPABASE_SERVICE_ROLE_KEY: "test" })).toThrow(/Unreviewed/);
  });
});
