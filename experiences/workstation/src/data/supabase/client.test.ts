import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ preview: vi.fn(() => false), createClient: vi.fn((...args: unknown[]) => ({ auth: {}, options: args[2] })) }));
vi.mock("@/application/browser-mode", () => ({ isLocalMigrationPreview: mocks.preview }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

describe("browser public Supabase configuration", () => {
  beforeEach(() => { vi.resetModules(); vi.unstubAllEnvs(); mocks.preview.mockReturnValue(false); mocks.createClient.mockClear(); });

  it("accepts only HTTPS public cloud origins and publishable keys", async () => {
    const { validatePublicSupabaseConfig } = await import("./client");
    const url = "https://abcdefghijklmnopqrst.supabase.co";
    const key = "sb_publishable_synthetic_public_fixture";
    expect(validatePublicSupabaseConfig(url, key)).toEqual({ url, publishableKey: key });
    for (const badUrl of ["", "http://abcdefghijklmnopqrst.supabase.co", `${url}:8443`, `${url}/api`, `${url}?x=1`, `${url}#fragment`, "https://example.test", "https://abcdefghijklmnopqrst.supabase.co.example.test"]) {
      expect(validatePublicSupabaseConfig(badUrl, key)).toBeNull();
    }
    const credentialsURL = new URL(url);
    credentialsURL.username = "fixture";
    expect(validatePublicSupabaseConfig(credentialsURL.toString(), key)).toBeNull();
    for (const badKey of ["", "sb_secret_synthetic_fixture", "legacy.jwt.fixture", "sb_publishable_x", 1, null]) {
      expect(validatePublicSupabaseConfig(url, badKey)).toBeNull();
    }
  });

  it("missing and privileged configuration never constructs a client", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_secret_synthetic_fixture");
    const client = await import("./client");
    expect(client.isSupabaseConfigured).toBe(false);
    expect(client.supabase).toBeNull();
    expect(client.createOtpAuthClient()).toBeNull();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("local inspection mode disables Supabase even when public configuration is present", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_synthetic_public_fixture");
    mocks.preview.mockReturnValue(true);
    const client = await import("./client");
    expect(client.isSupabaseConfigured).toBe(false);
    expect(client.supabase).toBeNull();
    expect(client.createOtpAuthClient()).toBeNull();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("isolates each OTP flow from the persistent client and every other flow", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_synthetic_public_fixture");
    const client = await import("./client");
    const first = client.createOtpAuthClient();
    const second = client.createOtpAuthClient();
    expect(first).not.toBe(client.supabase);
    expect(second).not.toBe(first);
    expect(mocks.createClient).toHaveBeenCalledTimes(3);
    const firstOptions = mocks.createClient.mock.calls[1]?.[2] as unknown as { auth: Record<string, unknown> };
    const secondOptions = mocks.createClient.mock.calls[2]?.[2] as unknown as { auth: Record<string, unknown> };
    expect(firstOptions.auth).toMatchObject({ persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });
    expect(firstOptions.auth).not.toHaveProperty("storage");
    expect(firstOptions.auth.storageKey).not.toBe(secondOptions.auth.storageKey);
  });
});
