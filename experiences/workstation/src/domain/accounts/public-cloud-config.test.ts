import { describe, expect, it } from "vitest";
import { assertBuildCloudConfig } from "../../../build-cloud-config.ts";

const url = "https://abcdefghijklmnopqrst.supabase.co";
const publicKey = ["sb", "publishable", "evaluation-only-0123456789"].join("_");
describe("public cloud build policy", () => {
  it("allows an unconfigured build or documented public pair", () => {
    expect(assertBuildCloudConfig({})).toBeNull();
    expect(assertBuildCloudConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: publicKey })).toEqual({ url, publishableKey: publicKey });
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
