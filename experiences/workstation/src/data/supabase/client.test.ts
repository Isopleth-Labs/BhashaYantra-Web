import type { Session } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ preview: vi.fn(() => false), createClient: vi.fn((...args: unknown[]) => ({ auth: {}, options: args[2] })) }));
vi.mock("@/application/browser-mode", () => ({ isLocalMigrationPreview: mocks.preview }));
vi.mock("@supabase/supabase-js", async importOriginal => ({
  ...await importOriginal<typeof import("@supabase/supabase-js")>(),
  createClient: mocks.createClient,
}));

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

  it("rechecks session ownership inside the publication and logout lock", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_synthetic_public_fixture");
    const client = await import("./client");
    const { authSessionStorage } = await import("./auth-session-storage");
    const key = "sb-abcdefghijklmnopqrst-auth-token";
    const next = { access_token: ["synthetic", "grant"].join("-"), user: { id: "student" } };
    const successor = JSON.stringify({ user: { id: "other" } });
    const dispose = vi.fn();
    const request = vi.fn((_name: string, write: () => void) => {
      authSessionStorage.setItem(key, successor);
      write();
    });
    vi.stubGlobal("navigator", { locks: { request } });
    try {
      for (const operation of ["publish", "logout"]) {
        authSessionStorage.removeItem(key);
        const current = client.captureSessionRevision();
        mocks.createClient.mockImplementationOnce((...args: unknown[]) => {
          const { auth: { storage, storageKey } } = args[2] as { auth: { storage: Storage; storageKey: string } };
          return { options: args[2], auth: {
            dispose,
            setSession: () => storage.setItem(storageKey, JSON.stringify(next)),
            signOut: () => storage.removeItem(key),
          } };
        });
        const stored = vi.fn();
        const pending = operation === "logout" ? client.signOutCapturedSession(current)
          : client.publishVerifiedSession(next as Parameters<typeof client.publishVerifiedSession>[0], false, current, stored);
        if (operation === "logout") await expect(pending).resolves.toBeUndefined();
        else await expect(pending).rejects.toThrow("Session changed");
        expect(stored).not.toHaveBeenCalled();
        expect(authSessionStorage.getItem(key)).toBe(successor);
      }
      expect(request).toHaveBeenCalledTimes(2);
      expect(dispose).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("session changes with the installed Supabase SDK", () => {
  const key = "sb-abcdefghijklmnopqrst-auth-token";
  const user = { id: "original", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "" };
  function session(owner: typeof user, seconds: number, tag: string): Session {
    const expires_at = Math.floor(Date.now() / 1000) + seconds;
    const jwt = ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ exp: expires_at, sub: owner.id, jti: tag })).toString("base64url"), "c2ln"].join(".");
    return { access_token: jwt, refresh_token: ["fixture", tag].join("-"), expires_at,
      expires_in: seconds, token_type: "bearer", user: owner };
  }

  const broadcasts: Array<{ channel: string; event: string }> = [];
  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv("VITE_SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_synthetic_public_fixture");
    const local = new Map<string, string>();
    vi.stubGlobal("window", {
      addEventListener: () => {}, removeEventListener: () => {},
      localStorage: {
        getItem: (name: string) => local.get(name) ?? null,
        setItem: (name: string, value: string) => local.set(name, value),
        removeItem: (name: string) => local.delete(name),
      },
    });
    vi.stubGlobal("document", { visibilityState: "hidden" });
    vi.stubGlobal("BroadcastChannel", class extends EventTarget {
      constructor(private channel: string) { super(); }
      postMessage({ event }: { event: string }) { broadcasts.push({ channel: this.channel, event }); }
      close() {}
    });
    broadcasts.length = 0;
    const sdk = await vi.importActual<typeof import("@supabase/supabase-js")>("@supabase/supabase-js");
    mocks.createClient.mockImplementation((...args: unknown[]) => sdk.createClient(
      ...(args as Parameters<typeof sdk.createClient>),
    ) as unknown as ReturnType<typeof mocks.createClient>);
  });
  afterEach(async () => {
    const { supabase } = await import("./client");
    await supabase?.auth.dispose();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    mocks.createClient.mockImplementation((...args: unknown[]) => ({ auth: {}, options: args[2] }));
  });

  it.each(["revoked", "replacement", "denied"] as const)("guards unlocked SDK claims cleanup (%s)", async outcome => {
    vi.stubGlobal("navigator", { locks: { request: (_name: string, work: () => void) => Promise.resolve().then(work) } });
    const original = session(user, 3600, "original");
    const successor = session(user, 3600, "successor");
    const { authSessionStorage } = await import("./auth-session-storage");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      expect(url).toMatch(/\/auth\/v1\/user$/);
      if (outcome === "replacement") authSessionStorage.setItem(key, JSON.stringify(successor), true);
      return Response.json({ error_code: outcome === "denied" ? "forbidden" : "session_not_found" }, { status: 403 });
    }));
    const client = await import("./client");
    await client.supabase!.auth.getSession();
    authSessionStorage.setItem(key, JSON.stringify(original), true);
    const result = await client.verifyStoredClaims(original.access_token);
    expect(result.error).toBeTruthy();
    expect(fetch).toHaveBeenCalledOnce();
    if (outcome === "revoked") expect(authSessionStorage.getItem(key)).toBeNull();
    else expect(client.isStoredSession(outcome === "replacement" ? successor : original)).toBe(true);
  });

  it("accepts a baseline SDK rotation but fences a new login by the same user", async () => {
    vi.stubGlobal("navigator", { locks: { request: (_name: string, work: () => void) => Promise.resolve().then(work) } });
    const rotated = session(user, 3600, "refreshed");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(rotated)));
    const client = await import("./client");
    const { authSessionStorage } = await import("./auth-session-storage");
    await client.supabase!.auth.getSession();
    await new Promise(resolve => setTimeout(resolve, 0));
    authSessionStorage.setItem(key, JSON.stringify(session(user, 5, "near-expiry")), true);
    const current = client.captureOtpBaseline();
    const baseline = await client.supabase!.auth.getSession();
    expect(baseline.data.session?.access_token).toBe(rotated.access_token);
    expect(await current()).toBe(true);
    authSessionStorage.setItem(key, JSON.stringify(session(user, 3600, "successor")), true);
    expect(await current()).toBe(false);
  });

  it.each([true, false])("publishes a verified session only to the selected store (remember=%s)", async remember => {
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(user)));
    const { supabase, captureSessionRevision, publishVerifiedSession } = await import("./client");
    const { getRawBrowserStorage } = await import("../browser-storage");
    const { setRememberSessionPreference } = await import("./auth-session-storage");
    await supabase!.auth.getSession();
    setRememberSessionPreference(!remember);
    const current = captureSessionRevision();
    const grant = session(user, 3600, "verified");
    await expect(publishVerifiedSession(grant, remember, current)).rejects.toThrow("Secure session publication unavailable");
    expect(current()).toBe(true);
    const request = vi.fn(async (_name: string, write: () => void) => write());
    vi.stubGlobal("navigator", { locks: { request } });
    const result = await publishVerifiedSession(grant, remember, current);
    expect(result.error).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    const slot = "bhashayantra:web:auth:" + key;
    const saved = getRawBrowserStorage(remember ? "local" : "session").getItem(slot);
    expect(JSON.parse(saved!)).toMatchObject({ user, access_token: grant.access_token });
    expect(getRawBrowserStorage(remember ? "session" : "local").getItem(slot)).toBeNull();
    expect(current()).toBe(false);
  });

  it.each([true, false])("preserves a published successor when an in-flight refresh succeeds=%s", async succeeds => {
    const pendingWrites: Array<() => void> = [];
    vi.stubGlobal("navigator", { locks: { request: (_name: string, write: () => void) =>
      new Promise<void>((resolve, reject) => pendingWrites.push(() => {
        try { write(); resolve(); } catch (error) { reject(error); }
      })),
    } });
    const successor = session({ ...user, id: "successor" }, 3600, "successor");
    const rotated = session(user, 3600, "rotated");
    const refreshedSuccessor = session(successor.user, 7200, "successor-rotated");
    let respondToRefresh!: (result: Response) => void;
    const fetch = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith("/user")) return Promise.resolve(Response.json(successor.user));
      if (url.endsWith("/token?grant_type=refresh_token")) {
        if (JSON.parse(String(init?.body)).refresh_token === successor.refresh_token) {
          return Promise.resolve(Response.json(refreshedSuccessor));
        }
        return new Promise<Response>(resolve => { respondToRefresh = resolve; });
      }
      throw new Error("Unexpected auth request");
    });
    vi.stubGlobal("fetch", fetch);
    const { supabase, captureSessionRevision, publishVerifiedSession } = await import("./client");
    const { authSessionStorage } = await import("./auth-session-storage");
    await supabase!.auth.getSession();
    authSessionStorage.setItem(key, JSON.stringify(session(user, -60, "original")));
    const discarded = supabase!.auth.refreshSession();
    const outcome = discarded.catch((error: unknown) => ({ error, data: { session: null } }));
    await vi.waitFor(() => expect(respondToRefresh).toBeTypeOf("function"));
    const stored = vi.fn();
    const publication = publishVerifiedSession(successor, true, captureSessionRevision(), stored);
    await vi.waitFor(() => expect(pendingWrites).toHaveLength(1));
    expect(stored).not.toHaveBeenCalled();
    respondToRefresh(succeeds ? Response.json(rotated)
      : Response.json({ code: "refresh_token_not_found", msg: "Fixture expired" }, { status: 400 }));
    await vi.waitFor(() => expect(pendingWrites).toHaveLength(2));
    const concurrent = supabase!.auth.getSession();
    const queuedRefresh = supabase!.auth.refreshSession();
    pendingWrites.shift()!();
    expect((await publication).error).toBeNull();
    expect(stored).toHaveBeenCalledOnce();
    pendingWrites.shift()!();
    expect((await concurrent).data.session?.user.id).toBe(successor.user.id);
    expect(JSON.parse(authSessionStorage.getItem(key)!)).toMatchObject({ user: successor.user });
    expect(broadcasts.filter(({ event }) => event === "TOKEN_REFRESHED" || event === "SIGNED_OUT")).toEqual([]);
    await vi.waitFor(() => expect(pendingWrites).toHaveLength(1));
    pendingWrites.shift()!();
    const result = await outcome;
    expect(result.error).toMatchObject({ message: expect.stringMatching(/superseded|discarded/i) });
    expect(result.data.session).toBeNull();
    expect((await queuedRefresh).data.session?.access_token).toBe(refreshedSuccessor.access_token);
    expect(JSON.parse(authSessionStorage.getItem(key)!).access_token).toBe(refreshedSuccessor.access_token);
  });

  it("releases a queued session read on the first retry after replacement during backoff", async () => {
    vi.stubGlobal("navigator", { locks: { request: async (_name: string, write: () => void) => write() } });
    const successor = session({ ...user, id: "successor" }, 3600, "successor");
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith("/user")) return Response.json(successor.user);
      if (url.endsWith("/token?grant_type=refresh_token")) return new Response(null, { status: 503 });
      throw new Error("Unexpected auth request");
    });
    vi.stubGlobal("fetch", fetch);
    const { supabase, captureSessionRevision, publishVerifiedSession } = await import("./client");
    const { authSessionStorage } = await import("./auth-session-storage");
    await supabase!.auth.getSession();
    authSessionStorage.setItem(key, JSON.stringify(session(user, -60, "original")));
    vi.useFakeTimers();
    try {
      const refreshResult = vi.fn();
      const readResult = vi.fn();
      const refresh = supabase!.auth.refreshSession().then(refreshResult);
      await vi.advanceTimersByTimeAsync(0);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect((await publishVerifiedSession(successor, true, captureSessionRevision())).error).toBeNull();
      const read = supabase!.auth.getSession().then(readResult);
      await vi.advanceTimersByTimeAsync(199);
      expect(readResult).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(refreshResult).toHaveBeenCalledWith(expect.objectContaining({
        error: expect.objectContaining({ status: 409, message: expect.stringMatching(/superseded/i) }),
      }));
      expect(readResult).toHaveBeenCalledWith(expect.objectContaining({
        data: { session: expect.objectContaining({ access_token: successor.access_token }) },
      }));
      await Promise.all([refresh, read]);
      expect(fetch.mock.calls.filter(([url]) => url.includes("grant_type=refresh_token"))).toHaveLength(1);
      expect(JSON.parse(authSessionStorage.getItem(key)!).access_token).toBe(successor.access_token);
      expect(broadcasts.some(({ event }) => event === "SIGNED_OUT")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([true, false])("retires only the originating grant after multiple SDK rotations (remember=%s)", async remember => {
    vi.stubGlobal("navigator", { locks: { request: (_name: string, work: () => void) => Promise.resolve().then(work) } });
    let sequence = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.endsWith("/user")
      ? user : session(user, 3600, "rotated-" + ++sequence))));
    const client = await import("./client");
    await client.supabase!.auth.getSession();
    const stored = vi.fn<(discard: () => Promise<void>) => void>();
    const publish = (tag: string) => client.publishVerifiedSession(session(user, 3600, tag), remember, client.captureSessionRevision(), stored);
    expect((await publish("otp")).error).toBeNull();
    const discard = stored.mock.calls[0][0];
    expect(discard).toBeTypeOf("function");
    for (let i = 0; i < 3; i++) expect((await client.supabase!.auth.refreshSession()).error).toBeNull();
    expect(sequence).toBe(3);
    const { authSessionStorage } = await import("./auth-session-storage");
    const latest = authSessionStorage.getItem(key);
    expect(latest).toBeTruthy();
    const cleanup = discard();
    // The lock callback has not run. A reload now must already see a
    // retired grant even if the original document never resumes.
    expect(authSessionStorage.getItem(key)).toBeNull();
    if (remember) {
      const slot = "bhashayantra:web:auth:" + key;
      expect(window.localStorage.getItem(slot)).toBe(latest);
      const id = JSON.parse(latest!).workstationGrantId;
      expect(window.localStorage.getItem(slot + ":retired:" + id)).toBe(id);
    }
    await cleanup;
    expect((await client.supabase!.auth.getSession()).data.session).toBeNull();
    const replacement = await publish("password");
    expect(replacement.error).toBeNull();
    const staleCleanup = discard();
    expect(client.isStoredSession(replacement.data.session!)).toBe(true);
    await staleCleanup;
    expect(client.isStoredSession(replacement.data.session!)).toBe(true);
    expect(broadcasts.filter(b => b.event === "SIGNED_OUT")).toHaveLength(0);
  });

  it("keeps a later retirement effective when an older marker write resumes", async () => {
    vi.stubGlobal("navigator", { locks: { request: (_name: string, work: () => void) => Promise.resolve().then(work) } });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(user)));
    const client = await import("./client");
    const { authSessionStorage, authKey } = await import("./auth-session-storage");
    await client.supabase!.auth.getSession();
    const stored = vi.fn<(discard: () => Promise<void>) => void>();
    const publish = (tag: string) => client.publishVerifiedSession(session(user, 3600, tag), true, client.captureSessionRevision(), stored);
    await publish("first");
    const slot = authKey(key);
    const first = window.localStorage.getItem(slot)!;
    await publish("second");
    const second = window.localStorage.getItem(slot)!;
    const write = window.localStorage.setItem.bind(window.localStorage);
    write(slot, first);
    let secondCleanup: Promise<void> | undefined;
    vi.spyOn(window.localStorage, "setItem").mockImplementationOnce((name, value) => {
      // The peer published and cancelled between our ownership read and write.
      write(slot, second);
      secondCleanup = stored.mock.calls[1][0]();
      write(name, value);
    });
    const firstCleanup = stored.mock.calls[0][0]();
    expect(secondCleanup).toBeDefined();
    expect(window.localStorage.getItem(slot)).toBe(second);
    expect(authSessionStorage.getItem(key)).toBeNull();
    await Promise.all([firstCleanup, secondCleanup]);
  });

  it("hides the captured grant before the remote logout can return", async () => {
    vi.stubGlobal("navigator", { locks: { request: (_name: string, work: () => void) => Promise.resolve().then(work) } });
    const client = await import("./client");
    await client.supabase!.auth.getSession();
    const original = session(user, 3600, "interrupted");
    let visible: boolean | undefined;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/user")) return Response.json(user);
      visible = client.isStoredSession(original);
      return new Response(null, { status: 204 });
    }));
    await client.publishVerifiedSession(original, true, client.captureSessionRevision());
    expect(client.isStoredSession(original)).toBe(true);
    await client.signOutCapturedSession(client.captureSessionRevision());
    expect(visible).toBe(false);
  });

  it("retains refresh ownership when the preceding queued SDK read releases its lock", async () => {
    vi.stubGlobal("navigator", { locks: { request: (_name: string, work: () => void) => Promise.resolve().then(work) } });
    const rotated = session(user, 3600, "next");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(rotated)));
    const client = await import("./client");
    const { authSessionStorage } = await import("./auth-session-storage");
    const auth = client.supabase!.auth;
    await auth.getSession();
    authSessionStorage.setItem(key, JSON.stringify(session(user, 3600, "original")), true);
    const pending = auth.getSession();
    await auth.getSession();
    const result = await auth.refreshSession();
    await pending;
    expect(result.error).toBeNull();
    expect(client.isStoredSession(rotated)).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([200, 400])("keeps the winning shared refresh when another tab finishes with HTTP %s", async status => {
    vi.stubGlobal("navigator", { locks: { request: async (_name: string, write: () => void) => write() } });
    const replies: Array<(result: Response) => void> = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      expect(url).toMatch(/\/token\?grant_type=refresh_token$/);
      return new Promise<Response>(resolve => replies.push(resolve));
    }));
    const first = await import("./client");
    await first.supabase!.auth.getSession();
    const { authSessionStorage } = await import("./auth-session-storage");
    authSessionStorage.setItem(key, JSON.stringify(session(user, 3600, "original")), true);
    vi.resetModules();
    const second = await import("./client");
    try {
      await second.supabase!.auth.getSession();
      const late = first.supabase!.auth.refreshSession();
      await vi.waitFor(() => expect(replies).toHaveLength(1));
      const early = second.supabase!.auth.refreshSession();
      await vi.waitFor(() => expect(replies).toHaveLength(2));
      const winner = session(user, 7200, "winner");
      replies[1](Response.json(winner));
      expect((await early).error).toBeNull();
      replies[0](Response.json(status === 200 ? session(user, 7200, "late")
        : { error_code: "refresh_token_not_found" }, { status }));
      expect((await late).error).toBeTruthy();
      expect(first.isStoredSession(winner)).toBe(true);
      expect(second.isStoredSession(winner)).toBe(true);
      expect(broadcasts.filter(event => event.event === "TOKEN_REFRESHED")).toHaveLength(1);
      expect(broadcasts.some(event => event.event === "SIGNED_OUT")).toBe(false);
    } finally { await first.supabase!.auth.dispose(); }
  });

  it.each([false, true])("fences an in-flight tab-only refresh by its own slot (peer remembers: %s)", async remember => {
    vi.stubGlobal("navigator", { locks: { request: async (_name: string, write: () => void) => write() } });
    const shared = new Map<string, string>();
    const localStorage = {
      getItem: (name: string) => shared.get(name) ?? null,
      setItem: (name: string, value: string) => shared.set(name, value),
      removeItem: (name: string) => shared.delete(name),
    };
    vi.stubGlobal("window", { localStorage, addEventListener() {}, removeEventListener() {} });
    const successor = session({ ...user, id: "peer" }, 3600, "peer");
    const rotated = session(user, 7200, "rotated");
    let finish!: (result: Response) => void;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/user")) return Response.json(successor.user);
      if (url.endsWith("/token?grant_type=refresh_token")) return new Promise<Response>(resolve => { finish = resolve; });
      throw new Error("Unexpected auth request");
    }));
    const origin = await import("./client");
    const storage = await import("./auth-session-storage");
    await origin.supabase!.auth.getSession();
    storage.setRememberSessionPreference(false);
    storage.authSessionStorage.setItem(key, JSON.stringify(session(user, 3600, "original")));
    const refreshing = origin.supabase!.auth.refreshSession();
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    vi.resetModules();
    const peer = await import("./client");
    const peerStorage = await import("./auth-session-storage");
    try {
      await peer.supabase!.auth.getSession();
      expect(peerStorage.authSessionStorage.getItem(key)).toBeNull();
      expect((await peer.publishVerifiedSession(successor, remember, peer.captureSessionRevision())).error).toBeNull();
      expect(origin.isStoredSession(successor)).toBe(remember);
      expect(peer.isStoredSession(successor)).toBe(true);
      expect(broadcasts.some(item => item.channel === key && item.event === "SIGNED_IN")).toBe(remember);
      const peerSignIn = peer.captureSessionRevision();
      const localSignIn = origin.captureSessionRevision();
      finish(Response.json(rotated));
      const result = await refreshing;
      if (remember) expect(result.error).toBeTruthy();
      else expect(result.error).toBeNull();
      expect(peerSignIn()).toBe(true);
      expect(localSignIn()).toBe(remember);
      expect(JSON.parse(storage.authSessionStorage.getItem(key)!).refresh_token)
        .toBe(remember ? successor.refresh_token : rotated.refresh_token);
      expect(JSON.parse(peerStorage.authSessionStorage.getItem(key)!).refresh_token).toBe(successor.refresh_token);
      expect((await peer.publishVerifiedSession(successor, remember, peerSignIn)).error).toBeNull();
      expect(peerSignIn()).toBe(false);
    } finally {
      await origin.supabase!.auth.dispose();
    }
  });

  it("revokes an expiring captured grant without broadcasting it or removing the successor", async () => {
    const rotated = session(user, 3600, "rotated");
    const successor = session({ ...user, id: "successor" }, 3600, "successor");
    vi.stubGlobal("navigator", { locks: { request: (_name: string, write: () => void) => Promise.resolve().then(write) } });
    const fetch = vi.fn(async (url: string, options?: RequestInit) => {
      if (url.endsWith("/token?grant_type=refresh_token")) return Response.json(rotated);
      if (url.endsWith("/user")) return Response.json(successor.user);
      if (url.endsWith("/logout?scope=local")) {
        expect(new Headers(options?.headers).get("authorization")).toBe(`Bearer ${rotated.access_token}`);
        expect(authSessionStorage.getItem(key)).toBe(original);
        await publishVerifiedSession(successor, true, captureSessionRevision());
        return new Response(null, { status: 204 });
      }
      throw new Error("Unexpected auth request");
    });
    vi.stubGlobal("fetch", fetch);
    const { supabase, signOutCapturedSession, captureSessionRevision, publishVerifiedSession } = await import("./client");
    const { authSessionStorage } = await import("./auth-session-storage");
    await supabase!.auth.getSession();
    const original = JSON.stringify(session(user, 10, "original"));
    authSessionStorage.setItem(key, original);
    await expect(signOutCapturedSession(captureSessionRevision())).resolves.toEqual({ error: null });
    expect(fetch.mock.calls.filter(([url]) => url.endsWith("/logout?scope=local"))).toHaveLength(1);
    expect(JSON.parse(authSessionStorage.getItem(key)!)).toMatchObject({ user: successor.user });
    expect(broadcasts.filter(({ channel }) => channel === key).map(({ event }) => event)).toEqual(["SIGNED_IN"]);
  });

  it("does not hide a fresh untagged QA login after a failed deletion", async () => {
    const { authSessionStorage } = await import("./auth-session-storage");
    const storage = window.localStorage;
    const slot = "sb-127-auth-token";
    authSessionStorage.setItem(slot, JSON.stringify(session(user, 3600, "previous")), true);
    const remove = vi.spyOn(storage, "removeItem").mockImplementation(() => { throw new Error("blocked"); });
    const write = vi.spyOn(storage, "setItem").mockImplementationOnce(() => { throw new Error("blocked"); });
    authSessionStorage.removeItem(slot);
    expect(authSessionStorage.getItem(slot)).toBeNull();
    remove.mockRestore();
    write.mockRestore();
    const fresh = JSON.stringify(session(user, 3600, "fresh"));
    authSessionStorage.setItem(slot, fresh, true);
    expect(authSessionStorage.getItem(slot)).toBe(fresh);
  });

  it.each(["unchanged", "rotated", "same-user login", "replacement before delivery", "tab-only fallback", "private peer",
    "private logout", "private SDK removal", "empty logout", "revision failure", "early deletion", "removal failure",
    "hidden private logout", "private fallback without revision", "covered private grant",
    "covered private with successor", "covered private replaced", "covered private rotated", "covered private signed in again",
    "failed shared refresh", "failed shared publication", "failed displacement", "delete blocked on reload",
    "credential read-only", "legacy credential read-only", "removal failure replacement", "interrupted discard"] as const)(
    "delivers guarded logout to a peer tab (%s)", async scenario => {
    const peerWindow = new EventTarget();
    const channels = new Set<BroadcastChannel>();
    const delayed: Array<() => void> = [];
    vi.stubGlobal("BroadcastChannel", class extends EventTarget {
      constructor(readonly name: string) { super(); channels.add(this as unknown as BroadcastChannel); }
      postMessage(data: unknown) {
        for (const peer of channels) {
          if (peer !== (this as unknown as BroadcastChannel) && peer.name === this.name) {
            if (this.name.endsWith(":retired")) {
              expect(data).toMatch(/^legacy:[0-9a-f]{64}$/u);
              delayed.push(() => peer.dispatchEvent(new MessageEvent("message", { data })));
            } else peer.dispatchEvent(new MessageEvent("message", { data }));
          }
        }
      }
      close() { channels.delete(this as unknown as BroadcastChannel); }
    });
    const pending: Event[] = [];
    const shared = new Map<string, string>();
    let rejectCredential = false;
    let rejectedWrites = 0;
    const localStorage = {
      getItem: (key: string) => shared.get(key) ?? null,
      setItem(key: string, newValue: string) {
        if (rejectCredential && scenario.startsWith("removal failure")) throw new Error("All writes denied");
        if (rejectCredential && key.startsWith("bhashayantra:web:auth:sb-") && key.endsWith("-auth-token")) {
          rejectedWrites++;
          throw new Error("Storage full");
        }
        if (["revision failure", "early deletion", "private fallback without revision"].includes(scenario)
          && newValue.startsWith("logout:")) throw new Error("Storage full");
        shared.set(key, newValue);
        pending.push(Object.assign(new Event("storage"), { key, newValue }));
      },
      removeItem(key: string) {
        if ((scenario.endsWith("credential read-only") || scenario.startsWith("removal failure") || ["failed displacement", "delete blocked on reload"].includes(scenario))
          && key.endsWith("-auth-token")) throw new Error("Read-only storage");
        const oldValue = shared.get(key);
        if (shared.delete(key)) pending.push(Object.assign(new Event("storage"), { key, oldValue, newValue: null }));
        if (scenario === "early deletion" && key.startsWith("bhashayantra:web:auth:sb-")) {
          for (const event of pending.splice(0)) peerWindow.dispatchEvent(event);
        }
      },
    };
    vi.stubGlobal("window", { localStorage, addEventListener() {}, removeEventListener() {} });
    const original = session(user, 3600, "original");
    const rotated = session(user, 3600, "rotated");
    const successor = session(user, 3600, "next-login");
    let duringLogout = async () => {};
    let verifiedUser = user;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/logout?scope=local")) {
        await duringLogout();
        if (scenario === "hidden private logout") return Response.json({ message: "offline" }, { status: 503 });
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/token?grant_type=refresh_token")) return Response.json(rotated);
      if (url.endsWith("/user")) return Response.json(verifiedUser);
      throw new Error("Unexpected auth request");
    }));
    vi.stubGlobal("navigator", { locks: { request: (_name: string, write: () => void) => Promise.resolve().then(write) } });
    const origin = await import("./client");
    const { authSessionStorage } = await import("./auth-session-storage");
    await origin.supabase!.auth.getSession();
    const privateLogout = scenario === "private logout" || scenario === "private SDK removal";
    if (scenario === "revision failure" || scenario === "early deletion") localStorage.setItem("bhashayantra:web:auth:revision:" + key, "prior-login");
    if (scenario !== "empty logout" && scenario !== "private fallback without revision") {
      authSessionStorage.setItem(key, JSON.stringify(original), !privateLogout && scenario !== "hidden private logout");
    }
    vi.resetModules();
    vi.stubGlobal("window", Object.assign(peerWindow, { localStorage }));
    const peer = await import("./client");
    const surviving = session({ ...user, id: "private-tab" }, 3600, "private-tab");
    if (scenario === "tab-only fallback" || privateLogout) {
      const { getRawBrowserStorage } = await import("../browser-storage");
      getRawBrowserStorage("session").setItem("bhashayantra:web:auth:" + key, JSON.stringify(surviving));
    }
    const notified = vi.fn<(current: () => boolean) => void>();
    const unsubscribe = peer.subscribeWorkstationLogout(notified);
    const privateNotice = vi.fn();
    let unsubscribePrivate: (() => void) | undefined;
    let third: typeof peer | undefined;
    duringLogout = async () => {
      if (scenario === "rotated") expect((await peer.supabase!.auth.refreshSession()).data.session?.access_token).toBe(rotated.access_token);
      if (scenario === "same-user login") expect((await peer.publishVerifiedSession(successor, true, peer.captureSessionRevision())).error).toBeNull();
    };
    try {
      if (scenario === "interrupted discard") {
        const stored = vi.fn<(discard: () => Promise<void>) => void>();
        await origin.publishVerifiedSession(successor, true, origin.captureSessionRevision(), stored);
        expect(peer.isStoredSession(successor)).toBe(true);
        pending.length = 0;
        const cleanup = stored.mock.calls[0][0]();
        for (const event of pending.splice(0)) peerWindow.dispatchEvent(event);
        expect(notified).toHaveBeenCalledOnce();
        expect(notified.mock.calls[0][0]()).toBe(true);
        expect(peer.isStoredSession(successor)).toBe(false);
        await cleanup;
        return;
      }
      if (scenario === "failed displacement") {
        await peer.supabase!.auth.getSession();
        const current = peer.captureSessionRevision();
        const result = await peer.publishVerifiedSession(successor, false, current);
        expect(result.error).toBeInstanceOf(peer.SessionPersistenceError);
        expect(current()).toBe(true);
        expect(origin.isStoredSession(original)).toBe(true);
        expect(peer.isStoredSession(original)).toBe(true);
        const { getRawBrowserStorage } = await import("../browser-storage");
        expect(getRawBrowserStorage("session").getItem("bhashayantra:web:auth:" + key)).toBeNull();
        expect(pending.some(event => (event as StorageEvent).newValue?.startsWith("logout:"))).toBe(false);
        return;
      }
      if (scenario.startsWith("failed shared")) {
        expect((await peer.supabase!.auth.getSession()).data.session?.access_token).toBe(original.access_token);
        await new Promise(resolve => setTimeout(resolve, 0));
        rejectCredential = true;
        const attempt = scenario === "failed shared refresh"
          ? await peer.supabase!.auth.refreshSession()
          : await peer.publishVerifiedSession(successor, true, peer.captureSessionRevision());
        rejectCredential = false;
        expect(rejectedWrites, attempt.error?.message).toBe(1);
        expect(origin.isStoredSession(original)).toBe(true);
        await origin.signOutCapturedSession(origin.captureSessionRevision());
        for (const event of pending) peerWindow.dispatchEvent(event);
        expect(notified).toHaveBeenCalledTimes(1);
        expect(notified).toHaveBeenCalledWith(expect.any(Function), false);
        expect((await peer.supabase!.auth.getSession()).data.session).toBeNull();
        expect(attempt.error).toBeInstanceOf(peer.SessionPersistenceError);
        return;
      }
      if (scenario.startsWith("covered private")) {
        await peer.supabase!.auth.getSession();
        const rawKey = "bhashayantra:web:auth:" + key;
        const { getRawBrowserStorage } = await import("../browser-storage");
        const temporary = getRawBrowserStorage("session");
        temporary.setItem(rawKey, JSON.stringify(scenario === "covered private rotated" || scenario === "covered private signed in again"
          ? session(user, 3600, "temporary-original") : surviving));
        expect(peer.isStoredSession(original)).toBe(true);
        duringLogout = async () => {
          if (scenario === "covered private with successor") {
            expect((await origin.publishVerifiedSession(successor, true, origin.captureSessionRevision())).error).toBeNull();
          }
          if (scenario === "covered private replaced") temporary.setItem(rawKey, JSON.stringify(successor));
          if (scenario === "covered private rotated" || scenario === "covered private signed in again") {
            await origin.clearWorkstationSessionStorage(origin.captureSessionRevision());
            expect((await peer.supabase!.auth.refreshSession()).data.session?.access_token).toBe(rotated.access_token);
            expect(peer.isStoredSession(rotated)).toBe(true);
            if (scenario === "covered private signed in again") {
              expect((await peer.publishVerifiedSession(successor, false, peer.captureSessionRevision())).error).toBeNull();
            }
          }
        };
        expect(await peer.signOutCapturedSession(peer.captureSessionRevision())).toEqual({ error: null });
        const newShared = scenario === "covered private with successor";
        const newPrivate = scenario === "covered private replaced" || scenario === "covered private signed in again";
        expect(shared.has(rawKey)).toBe(newShared);
        expect(temporary.getItem(rawKey) !== null).toBe(newPrivate);
        vi.resetModules();
        vi.stubGlobal("window", Object.assign(peerWindow, { localStorage, sessionStorage: temporary }));
        const reload = await import("./client");
        try {
          const restored = (await reload.supabase!.auth.getSession()).data.session;
          expect(restored?.access_token).toBe(newShared || newPrivate ? successor.access_token : undefined);
        } finally { await reload.supabase!.auth.dispose(); }
        return;
      }
      if (scenario === "hidden private logout") {
        await peer.supabase!.auth.getSession();
        duringLogout = async () => {
          expect((await peer.publishVerifiedSession(successor, true, peer.captureSessionRevision())).error).toBeNull();
        };
        const result = await origin.signOutCapturedSession(origin.captureSessionRevision());
        expect(result?.error).toBeTruthy();
        expect(origin.isStoredSession(successor)).toBe(true);
        expect(peer.isStoredSession(successor)).toBe(true);
        await peer.clearWorkstationSessionStorage(peer.captureSessionRevision());
        expect(authSessionStorage.getItem(key)).toBeNull();
        return;
      }
      if (scenario === "private fallback without revision") {
        await peer.supabase!.auth.getSession();
        verifiedUser = { ...user, id: surviving.user.id };
        expect((await peer.publishVerifiedSession(surviving, false, peer.captureSessionRevision())).error).toBeNull();
        verifiedUser = user;
        expect((await origin.publishVerifiedSession(original, true, origin.captureSessionRevision())).error).toBeNull();
        expect(peer.isStoredSession(original)).toBe(true);
        await origin.clearWorkstationSessionStorage(origin.captureSessionRevision());
        for (const event of pending) peerWindow.dispatchEvent(event);
        expect(notified).toHaveBeenCalledTimes(1);
        expect(notified).toHaveBeenCalledWith(expect.any(Function), true);
        expect(peer.isStoredSession(surviving)).toBe(true);
        return;
      }
      if (privateLogout) {
        expect((await peer.supabase!.auth.getSession()).data.session?.user.id).toBe(surviving.user.id);
        const pendingSignIn = peer.captureSessionRevision();
        const received = vi.fn();
        const accepted = vi.fn();
        const { data: { subscription } } = peer.supabase!.auth.onAuthStateChange(event => {
          if (event !== "SIGNED_OUT") return;
          received();
          if (peer.consumeLocalSdkLogout()) accepted();
        });
        if (scenario === "private SDK removal") expect(await origin.supabase!.auth.signOut({ scope: "local" })).toEqual({ error: null });
        else expect(await origin.signOutCapturedSession(origin.captureSessionRevision())).toEqual({ error: null });
        for (const event of pending) peerWindow.dispatchEvent(event);
        expect(authSessionStorage.getItem(key)).toBeNull();
        expect(peer.isStoredSession(surviving)).toBe(true);
        expect(pendingSignIn()).toBe(true);
        expect(notified).not.toHaveBeenCalled();
        expect(received).toHaveBeenCalledTimes(scenario === "private SDK removal" ? 1 : 0);
        expect(accepted).not.toHaveBeenCalled();
        subscription.unsubscribe();
        return;
      }
      expect((await peer.supabase!.auth.getSession()).data.session?.user.id).toBe(scenario === "empty logout" ? undefined : user.id);
      if (scenario.endsWith("credential read-only")) {
        if (scenario === "credential read-only") {
          expect((await origin.publishVerifiedSession(original, true, origin.captureSessionRevision())).error).toBeNull();
        }
        rejectCredential = true;
        await expect(origin.signOutCapturedSession(origin.captureSessionRevision())).rejects.toMatchObject({ name: "LogoutStorageError" });
        for (const event of pending) peerWindow.dispatchEvent(event);
        expect(notified).toHaveBeenCalledOnce();
        expect(peer.isStoredSession(original)).toBe(false);
        vi.resetModules();
        const reload = await import("./client");
        try {
          expect((await reload.supabase!.auth.getSession()).data.session).toBeNull();
          rejectCredential = false;
          expect((await reload.publishVerifiedSession(successor, true, reload.captureSessionRevision())).error).toBeNull();
          expect(peer.isStoredSession(successor)).toBe(true);
          expect(origin.isStoredSession(successor)).toBe(true);
        } finally { await reload.supabase!.auth.dispose(); }
        return;
      }
      if (scenario.startsWith("removal failure")) {
        rejectCredential = true;
        await expect(origin.signOutCapturedSession(origin.captureSessionRevision())).rejects.toMatchObject({ name: "LogoutStorageError" });
        await vi.waitFor(() => expect(delayed).toHaveLength(1));
        if (scenario === "removal failure") {
          delayed[0]();
          await vi.waitFor(() => expect(notified).toHaveBeenCalledOnce());
          expect(peer.isStoredSession(original)).toBe(false);
          expect(notified.mock.calls[0][0]()).toBe(true);
        } else {
          shared.set("bhashayantra:web:auth:" + key, JSON.stringify({ ...successor, workstationGrantId: crypto.randomUUID() }));
          delayed[0]();
          await Promise.resolve();
          expect(notified).not.toHaveBeenCalled();
          expect(peer.isStoredSession(successor)).toBe(true);
        }
        return;
      }
      if (scenario === "delete blocked on reload") {
        await origin.signOutCapturedSession(origin.captureSessionRevision());
        for (const event of pending) peerWindow.dispatchEvent(event);
        expect(notified).toHaveBeenCalledOnce();
        expect(peer.isStoredSession(original)).toBe(false);
        vi.resetModules();
        const reload = await import("./client");
        try {
          expect((await reload.supabase!.auth.getSession()).data.session).toBeNull();
        } finally { await reload.supabase!.auth.dispose(); }
        return;
      }
      expect(await origin.signOutCapturedSession(origin.captureSessionRevision())).toEqual({ error: null });
      if (scenario === "same-user login") expect(JSON.parse(authSessionStorage.getItem(key)!).access_token).toBe(successor.access_token);
      else expect(authSessionStorage.getItem(key)).toBeNull();
      if (scenario === "replacement before delivery") authSessionStorage.setItem(key, JSON.stringify(successor));
      if (scenario === "private peer") {
        vi.resetModules();
        third = await import("./client");
        unsubscribePrivate = third.subscribeWorkstationLogout(privateNotice);
        await third.supabase!.auth.getSession();
        expect((await third.publishVerifiedSession(successor, false, third.captureSessionRevision())).error).toBeNull();
        expect(third.isStoredSession(successor)).toBe(true);
        expect(peer.isStoredSession(successor)).toBe(false);
      }
      for (const event of pending.splice(0)) peerWindow.dispatchEvent(event);
      expect(privateNotice).not.toHaveBeenCalled();
      if (scenario === "same-user login" || scenario === "replacement before delivery") {
        expect(notified).not.toHaveBeenCalled();
        expect((await peer.supabase!.auth.getSession()).data.session?.access_token).toBe(successor.access_token);
      } else {
        expect(notified).toHaveBeenCalledTimes(1);
        const [current] = notified.mock.calls[0]!;
        expect(current()).toBe(true);
        const remaining = (await peer.supabase!.auth.getSession()).data.session;
        if (scenario === "tab-only fallback") {
          expect(notified).toHaveBeenCalledWith(current, true);
          expect(remaining?.user.id).toBe(surviving.user.id);
        } else expect(remaining).toBeNull();
        if (scenario === "private peer") {
          authSessionStorage.setItem(key, JSON.stringify(successor), false);
          expect(current()).toBe(true);
        }
        authSessionStorage.setItem(key, JSON.stringify(successor), true);
        expect(current()).toBe(false);
        if (third) {
          await origin.clearWorkstationSessionStorage(origin.captureSessionRevision());
          for (const event of pending) peerWindow.dispatchEvent(event);
          expect(privateNotice).toHaveBeenCalledTimes(1);
          expect(privateNotice).toHaveBeenCalledWith(expect.any(Function), true);
        }
      }
    } finally {
      unsubscribePrivate?.();
      await third?.supabase?.auth.dispose();
      unsubscribe();
      await origin.supabase!.auth.dispose();
    }
  });
});
