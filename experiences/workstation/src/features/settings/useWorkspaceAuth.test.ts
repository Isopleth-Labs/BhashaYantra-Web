import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceAuthController } from "./useWorkspaceAuth";

const mocks = vi.hoisted(() => ({
  challenge: vi.fn(),
  beforeSave: vi.fn<() => Promise<void> | undefined>(),
  discard: vi.fn(async () => {}),
  sameGrant: vi.fn(() => true),
  states: [] as unknown[],
  stateCursor: 0,
  refs: [] as { current: unknown }[],
  refCursor: 0,
  effects: [] as (() => void | (() => void))[],
  cleanup: [] as (() => void)[],
  listener: null as null | ((event: string, session: unknown) => void),
  peerLogout: null as null | ((current: () => boolean, hasTabSession?: boolean) => void),
  isStoredSession: vi.fn(() => true),
  consumeLocalSdkLogout: vi.fn<() => (() => boolean) | undefined>(),
  currentSession: null as null | { access_token: string; user: { id: string } },
  otpCurrentSession: null as null | { access_token: string; refresh_token: string; user: { id: string } },
  scope: "guest" as string,
  getSession: vi.fn(),
  getClaims: vi.fn(),
  signInWithPassword: vi.fn(),
  otpVerifyOtp: vi.fn(),
  otpUpdateUser: vi.fn(),
  otpGetClaims: vi.fn(),
  otpGetSession: vi.fn(),
  otpSignOut: vi.fn(),
  otpDispose: vi.fn(),
  globalVerifyOtp: vi.fn(),
  globalUpdateUser: vi.fn(),
  setSession: vi.fn(),
  invokeFunction: vi.fn(),
  signOut: vi.fn(),
  cleanupAllowed: vi.fn(),
  clearWorkstationSessionStorage: vi.fn(),
  setRememberSessionPreference: vi.fn(),
  setAccountStorageScope: vi.fn((userId: string | null) => { mocks.scope = userId ?? "guest"; }),
}));

// This harness exercises the real controller without a DOM, storage, network,
// cloud configuration, or a second authentication implementation.
vi.mock("@/features/auth/turnstile", () => ({ requestChallenge: mocks.challenge }));
vi.mock("react", () => ({
  createContext: () => ({ Provider: {} }),
  createElement: (_type: unknown, props: unknown) => ({ props }),
  useCallback: (callback: unknown) => callback,
  useContext: () => null,
  useEffect: (effect: () => void | (() => void)) => { mocks.effects.push(effect); },
  useMemo: (factory: () => unknown) => factory(),
  useRef: (current: unknown) => {
    const index = mocks.refCursor++;
    if (!(index in mocks.refs)) mocks.refs[index] = { current };
    return mocks.refs[index];
  },
  useState: (initial: unknown) => {
    const index = mocks.stateCursor++;
    if (!(index in mocks.states)) mocks.states[index] = initial;
    return [mocks.states[index], (next: unknown) => {
      mocks.states[index] = typeof next === "function" ? next(mocks.states[index]) : next;
    }];
  },
}));
vi.mock("react/jsx-runtime", () => ({ jsx: (_type: unknown, props: unknown) => ({ props }) }));
vi.mock("@/data/supabase/client", () => ({
  isSupabaseConfigured: true,
  verifyStoredClaims: mocks.getClaims,
  captureOtpBaseline: () => mocks.sameGrant,
  SessionPersistenceError: class extends Error {},
  subscribeWorkstationLogout: (listener: NonNullable<typeof mocks.peerLogout>) => {
    mocks.peerLogout = listener;
    return () => { mocks.peerLogout = null; };
  },
  isStoredSession: mocks.isStoredSession,
  consumeLocalSdkLogout: mocks.consumeLocalSdkLogout,
  clearWorkstationSessionStorage: mocks.clearWorkstationSessionStorage,
  signOutCapturedSession: async (current: () => boolean) => {
    const result = await mocks.signOut({ scope: "local" });
    mocks.cleanupAllowed(current());
    return result;
  },
  captureSessionRevision: () => {
    const original = mocks.currentSession;
    return () => original === mocks.currentSession;
  },
  publishVerifiedSession: async (next: typeof session, remember: boolean, current: () => boolean, committed?: (discard: () => Promise<void>) => void) => {
    const wait = mocks.beforeSave();
    if (wait) await wait;
    if (!current()) throw new Error("Session changed");
    mocks.setRememberSessionPreference(remember);
    const result = await mocks.setSession({ access_token: next.access_token, refresh_token: next.refresh_token });
    if (result.data.session) committed?.(mocks.discard);
    return result;
  },
  createOtpAuthClient: () => {
    let password = false;
    return { auth: {
      signInWithPassword: (...args: unknown[]) => { password = true; return mocks.signInWithPassword(...args); },
      verifyOtp: mocks.otpVerifyOtp, updateUser: mocks.otpUpdateUser,
      getClaims: (...args: unknown[]) => (password ? mocks.getClaims : mocks.otpGetClaims)(...args),
      getSession: mocks.otpGetSession, signOut: mocks.otpSignOut, dispose: mocks.otpDispose,
    } };
  },
  supabase: {
    functions: { invoke: mocks.invokeFunction },
    auth: {
      getSession: mocks.getSession,
      getClaims: mocks.getClaims,
      signInWithPassword: () => { throw new Error("Unexpected persistent grant"); },
      verifyOtp: mocks.globalVerifyOtp,
      updateUser: mocks.globalUpdateUser,
      setSession: mocks.setSession,
      signOut: mocks.signOut,
      onAuthStateChange: (listener: typeof mocks.listener) => {
        mocks.listener = listener;
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
  },
}));
vi.mock("@/data/browser-storage", () => ({ setAccountStorageScope: mocks.setAccountStorageScope }));
vi.mock("@/data/supabase/auth-session-storage", () => ({ setRememberSessionPreference: mocks.setRememberSessionPreference }));

const session = { access_token: ["synthetic", "session"].join("-"), refresh_token: ["synthetic", "refresh"].join("-"), user: { id: "account-a" } };
const claims = {
  sub: "account-a",
  email: "evaluation@example.invalid",
  username: "evaluation",
  display_name: "Evaluation",
  account_role: "student",
  account_status: "active",
  plan_tier: "pro",
  trial_ends_at: null,
  device_limit: 1,
  exp: 4_000_000_000,
};
const credentials = { role: "student" as const, login: claims.email, password: ["evaluation", "only"].join("-") };

function syntheticToken(label: string) { return ["synthetic", label].join("-"); }

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

async function flushMicrotasks() {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

async function renderController() {
  mocks.stateCursor = 0;
  mocks.refCursor = 0;
  mocks.effects.length = 0;
  const { WorkspaceAuthProvider } = await import("./useWorkspaceAuth");
  const rendered = WorkspaceAuthProvider({ children: null }) as unknown as {
    props: { value: WorkspaceAuthController };
  };
  return rendered.props.value;
}

async function mountController() {
  const auth = await renderController();
  for (const effect of mocks.effects.splice(0)) {
    const cleanup = effect();
    if (cleanup) mocks.cleanup.push(cleanup);
  }
  await flushMicrotasks();
  return auth;
}

const otpFields = { ...credentials, email: claims.email, username: claims.username };
async function startChallenge(intent: "sign-in" | "create" | "reset") {
  const auth = await mountController();
  mocks.invokeFunction.mockResolvedValueOnce({ data: { challengeId: "synthetic-challenge" }, error: null });
  const result = intent === "create" ? await auth.signUp(otpFields)
    : intent === "reset" ? await auth.requestPasswordReset(otpFields) : await auth.requestEmailOtp(otpFields);
  expect(result).toBe(true);
  return renderController();
}

describe("browser authentication lifecycle", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.challenge.mockReset().mockResolvedValue("synthetic-proof");
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout: globalThis.setTimeout });
    vi.stubGlobal("navigator", { locks: { request: vi.fn() } });
    mocks.states.length = 0;
    mocks.stateCursor = 0;
    mocks.refs.length = 0;
    mocks.refCursor = 0;
    mocks.effects.length = 0;
    mocks.cleanup.length = 0;
    mocks.listener = null;
    mocks.peerLogout = null;
    mocks.consumeLocalSdkLogout.mockReset().mockReturnValue(() => true);
    mocks.currentSession = null;
    mocks.otpCurrentSession = null;
    mocks.scope = "guest";
    mocks.getSession.mockImplementation(async () => ({ data: { session: mocks.currentSession } }));
    mocks.getClaims.mockResolvedValue({ data: { claims }, error: null });
    mocks.otpGetClaims.mockResolvedValue({ data: { claims }, error: null });
    mocks.otpGetSession.mockImplementation(async () => ({ data: { session: mocks.otpCurrentSession }, error: null }));
    mocks.otpSignOut.mockResolvedValue({ error: null });
    mocks.otpDispose.mockResolvedValue(undefined);
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.otpVerifyOtp.mockImplementation(async () => {
      mocks.otpCurrentSession = session;
      return { data: { session }, error: null };
    });
    mocks.otpUpdateUser.mockResolvedValue({ data: {}, error: null });
    mocks.setSession.mockImplementation(async (tokens: { access_token: string; refresh_token: string }) => {
      const published = { ...session, ...tokens,
        user: { id: ["synthetic-newer-session", "synthetic-second"].includes(tokens.access_token) ? "account-b" : session.user.id } };
      mocks.currentSession = published;
      mocks.listener?.("SIGNED_IN", published);
      return { data: { session: published }, error: null };
    });
    mocks.signInWithPassword.mockImplementation(async () => {
      return { data: { session }, error: null };
    });
  });

  afterEach(() => {
    for (const cleanup of mocks.cleanup.splice(0)) cleanup();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("requires Web Locks before asking for a challenge or sending an email", async () => {
    const auth = await mountController();
    vi.stubGlobal("navigator", {});
    expect(await auth.signIn(credentials)).toBe(false);
    expect(await auth.requestPasswordReset(otpFields)).toBe(false);
    expect(mocks.challenge).not.toHaveBeenCalled();
    expect(mocks.invokeFunction).not.toHaveBeenCalled();
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
    expect((await renderController()).message).toContain("Web Locks");
  });

  it.each(["sign-in", "create", "reset"] as const)("requires Web Locks before consuming a %s code", async intent => {
    const auth = await startChallenge(intent);
    mocks.invokeFunction.mockClear();
    vi.stubGlobal("navigator", { locks: {} });
    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(false);
    expect(mocks.invokeFunction).not.toHaveBeenCalled();
    expect(mocks.otpUpdateUser).not.toHaveBeenCalled();
    expect((await renderController()).message).toContain("Web Locks");
  });

  it("rechecks Web Locks before a password mutation after code exchange", async () => {
    const auth = await startChallenge("reset");
    mocks.invokeFunction.mockImplementationOnce(async () => {
      vi.stubGlobal("navigator", {});
      return { data: { tokenHash: "synthetic-reference" } };
    });
    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(false);
    expect(mocks.otpVerifyOtp).toHaveBeenCalledOnce();
    expect(mocks.otpUpdateUser).not.toHaveBeenCalled();
    expect(mocks.otpSignOut).toHaveBeenCalledWith({ scope: "local" });
    expect((await renderController()).message).toContain("Web Locks");
  });

  it.each(["password", "sign-in", "create", "reset"] as const)("explains failed remembered storage for %s", async intent => {
    const auth = intent === "password" ? await mountController() : await startChallenge(intent);
    const { SessionPersistenceError } = await import("@/data/supabase/client");
    mocks.setSession.mockResolvedValueOnce({ data: { session: null }, error: new SessionPersistenceError() });
    if (intent !== "password") mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-reference" } });
    expect(await (intent === "password" ? auth.signIn(credentials)
      : auth.verifyEmailOtp({ ...otpFields, login: "123456" }))).toBe(false);
    const result = await renderController();
    expect(result.message).toContain("turn off Remember me");
    expect(result.message.includes("new password was saved")).toBe(intent === "create" || intent === "reset");
    expect(result.message).not.toContain("fresh code");
    expect(result.pendingEmailVerification).toBeNull();
    expect(result.identity).toBeNull();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.otpSignOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("reports a committed password change even when the following session request fails", async () => {
    const auth = await startChallenge("reset");
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-reference" } });
    mocks.setSession.mockRejectedValueOnce(new Error("offline"));
    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(false);
    expect((await renderController()).message).toContain("Sign in with the new password");
    expect(mocks.otpUpdateUser).toHaveBeenCalledOnce();
  });

  it("passes the fresh password proof to Supabase Auth", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    expect(mocks.challenge).toHaveBeenCalledWith("password", expect.any(AbortSignal));
    expect(mocks.signInWithPassword).toHaveBeenCalledWith(expect.objectContaining({
      options: { captchaToken: "synthetic-proof" },
    }));
  });

  it.each(["sign-in", "create", "reset"] as const)("sends a fresh %s proof on both request and resend", async intent => {
    mocks.challenge.mockResolvedValueOnce("first-proof").mockResolvedValueOnce("second-proof");
    const auth = await startChallenge(intent);
    mocks.invokeFunction.mockResolvedValueOnce({ data: { challengeId: "second" }, error: null });
    expect(await auth.requestEmailOtp(otpFields)).toBe(true);
    expect(mocks.challenge.mock.calls.map(([action]) => action)).toEqual([intent, intent]);
    expect(mocks.invokeFunction.mock.calls.map(([, request]) => request.body.captchaToken))
      .toEqual(["first-proof", "second-proof"]);
  });

  it("does not contact Auth or request email if verification fails", async () => {
    const auth = await mountController();
    mocks.challenge.mockResolvedValue(null);
    expect(await auth.signIn(credentials)).toBe(false);
    expect(await auth.requestEmailOtp(otpFields)).toBe(false);
    expect(await auth.signUp(otpFields)).toBe(false);
    expect(await auth.requestPasswordReset(otpFields)).toBe(false);
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
    expect(mocks.invokeFunction).not.toHaveBeenCalled();
    expect(mocks.states[2]).toBe(false);
  });

  it("discards a late proof after the user leaves the challenge", async () => {
    const auth = await mountController();
    const proof = deferred<string>();
    mocks.challenge.mockReturnValueOnce(proof.promise);
    const attempt = auth.requestEmailOtp(otpFields);
    auth.clearEmailVerification();
    expect(mocks.challenge.mock.calls[0][1].aborted).toBe(true);
    proof.resolve("late-proof");
    expect(await attempt).toBe(false);
    expect(mocks.invokeFunction).not.toHaveBeenCalled();
  });

  it("shares verification between a sign-in result and the same-session auth event", async () => {
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.getClaims.mockReturnValue(verification.promise);
    const auth = await mountController();
    const signingIn = auth.signIn(credentials);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    verification.resolve({ data: { claims }, error: null });

    expect(await signingIn).toBe(true);
    expect(mocks.getClaims).toHaveBeenCalledTimes(1);
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("account-a");
  });

  it("does not revoke any session when the password grant itself is rejected", async () => {
    const auth = await mountController();
    mocks.signInWithPassword.mockResolvedValueOnce({ data: { session: null }, error: new Error("Rejected") });

    expect(await auth.signIn(credentials)).toBe(false);
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");
  });

  it.each(["unverified identity", "role mismatch"] as const)(
    "ends only the rejected password session and ignores delayed sign-in events for %s",
    async reason => {
      const auth = await mountController();
      if (reason === "unverified identity") {
        mocks.getClaims.mockResolvedValueOnce({ data: null, error: new Error("Invalid claims") });
      } else {
        mocks.getClaims.mockResolvedValueOnce({ data: { claims: { ...claims, account_role: "institute" } }, error: null });
      }
      expect(await auth.signIn(credentials)).toBe(false);
      mocks.listener?.("SIGNED_IN", session);
      await vi.advanceTimersByTimeAsync(0);

      expect(mocks.scope).toBe("guest");
      expect((await renderController()).identity).toBeNull();
      expect(mocks.signOut).not.toHaveBeenCalled();
      expect(mocks.otpSignOut.mock.calls).toEqual([[{ scope: "local" }]]);
      expect(mocks.setSession).not.toHaveBeenCalled();
    },
  );

  it("disposes only the transient client when rejected password cleanup fails", async () => {
    const auth = await mountController();
    mocks.getClaims.mockRejectedValueOnce(new Error("Verification failed"));
    mocks.otpSignOut.mockResolvedValueOnce({ error: new Error("Offline") });

    expect(await auth.signIn(credentials)).toBe(false);
    expect(mocks.clearWorkstationSessionStorage).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.otpDispose).toHaveBeenCalledOnce();
    expect(mocks.otpSignOut.mock.calls).toEqual([[{ scope: "local" }]]);
    expect(mocks.scope).toBe("guest");
  });

  it.each(["sign-in", "create", "reset"])("reports a real email-service failure for %s without raw backend text", async intent => {
    mocks.invokeFunction.mockResolvedValueOnce({ data: null, error: {
      context: new Response(JSON.stringify({ error: "Verification email could not be sent" }), { status: 503 }),
    } });
    const auth = await mountController();
    const fields = { ...credentials, email: claims.email, username: claims.username };
    const result = intent === "create" ? await auth.signUp(fields)
      : intent === "reset" ? await auth.requestPasswordReset(fields) : await auth.requestEmailOtp(fields);
    expect(result).toBe(false);
    expect(mocks.states[3]).toContain("email service could not send");
    expect(mocks.states[1]).toBeNull();
    expect(mocks.states[2]).toBe(false);
  });

  it.each(["sign-in", "create", "reset"] as const)("does not reopen a cancelled %s challenge when its request finishes late", async intent => {
    const request = deferred<{ data: { challengeId: string }; error: null }>();
    mocks.invokeFunction.mockReturnValueOnce(request.promise);
    const auth = await mountController();
    const requesting = intent === "create" ? auth.signUp(otpFields)
      : intent === "reset" ? auth.requestPasswordReset(otpFields) : auth.requestEmailOtp(otpFields);
    await flushMicrotasks();
    expect(mocks.invokeFunction).toHaveBeenCalledTimes(1);
    expect(mocks.states[2]).toBe(true);
    auth.clearEmailVerification();
    const cancelledMessage = mocks.states[3];
    request.resolve({ data: { challengeId: "synthetic-cancelled" }, error: null });

    expect(await requesting).toBe(false);
    expect(mocks.states[1]).toBeNull();
    expect(mocks.states[2]).toBe(false);
    expect(mocks.states[3]).toBe(cancelledMessage);
  });

  it("does not restore a cancelled challenge after a late resend", async () => {
    const auth = await startChallenge("reset");
    const request = deferred<{ data: { challengeId: string }; error: null }>();
    mocks.invokeFunction.mockReturnValueOnce(request.promise);
    const resending = auth.requestEmailOtp(otpFields);
    await flushMicrotasks();
    expect(mocks.invokeFunction).toHaveBeenCalledTimes(2);
    auth.clearEmailVerification();
    request.resolve({ data: { challengeId: "synthetic-resend" }, error: null });

    expect(await resending).toBe(false);
    expect(mocks.states[1]).toBeNull();
    expect(mocks.states[2]).toBe(false);
  });

  it("keeps the newest requested challenge when an earlier request completes afterwards", async () => {
    const earlier = deferred<{ data: { challengeId: string }; error: null }>();
    const auth = await mountController();
    mocks.invokeFunction.mockReturnValueOnce(earlier.promise);
    const previous = auth.requestEmailOtp(otpFields);
    await flushMicrotasks();
    expect(mocks.invokeFunction).toHaveBeenCalledTimes(1);
    mocks.invokeFunction.mockResolvedValueOnce({ data: { challengeId: "synthetic-newest" }, error: null });
    expect(await auth.requestEmailOtp({ ...otpFields, email: "newer@example.invalid" })).toBe(true);
    const newestMessage = mocks.states[3];
    earlier.resolve({ data: { challengeId: "synthetic-previous" }, error: null });

    expect(await previous).toBe(false);
    expect(mocks.states[1]).toMatchObject({ challengeId: "synthetic-newest", email: "newer@example.invalid" });
    expect(mocks.states[3]).toBe(newestMessage);
  });

  it("shows an actionable error after a rejected security check", async () => {
    const message = "Complete a fresh security check and try again.";
    mocks.invokeFunction.mockResolvedValueOnce({ data: null, error: { context: Response.json({ error: message }, { status: 403 }) } });
    const auth = await mountController();
    expect(await auth.requestEmailOtp(otpFields)).toBe(false);
    expect(await renderController()).toMatchObject({ message, messageTone: "error" });
  });

  it("does not overwrite feedback if cancellation happens while a bounded service error is being read", async () => {
    let errorBody!: ReadableStreamDefaultController<Uint8Array>;
    const response = new Response(new ReadableStream<Uint8Array>({ start(controller) { errorBody = controller; } }), { status: 503 });
    mocks.invokeFunction.mockResolvedValueOnce({ data: null, error: { context: response } });
    const auth = await mountController();
    const requesting = auth.requestEmailOtp(otpFields);
    await flushMicrotasks();
    auth.clearEmailVerification();
    const cancelledMessage = mocks.states[3];
    errorBody.enqueue(new TextEncoder().encode(JSON.stringify({ error: "Verification email could not be sent" })));
    errorBody.close();

    expect(await requesting).toBe(false);
    expect(mocks.states[3]).toBe(cancelledMessage);
    expect(mocks.states[2]).toBe(false);
  });

  it("invalidates outstanding code requests on provider unmount", async () => {
    const request = deferred<{ data: { challengeId: string }; error: null }>();
    mocks.invokeFunction.mockReturnValueOnce(request.promise);
    const auth = await mountController();
    const requesting = auth.requestEmailOtp(otpFields);
    await flushMicrotasks();
    expect(mocks.invokeFunction).toHaveBeenCalledTimes(1);
    for (const cleanup of mocks.cleanup.splice(0)) cleanup();
    const unmountedState = [...mocks.states];
    request.resolve({ data: { challengeId: "synthetic-unmounted" }, error: null });

    expect(await requesting).toBe(false);
    expect(mocks.states).toEqual(unmountedState);
  });

  it.each(["create", "reset"] as const)("checks the verified role before changing the password for %s", async intent => {
    const auth = await startChallenge(intent);
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference", type: "magiclink" }, error: null });
    mocks.otpGetClaims.mockResolvedValueOnce({ data: { claims: { ...claims, account_role: "institute" } }, error: null });

    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(false);
    expect(mocks.otpUpdateUser).not.toHaveBeenCalled();
    expect(mocks.otpSignOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    expect(mocks.states[3]).toContain("institute account");
  });

  it.each(["invalid", "expired", "other-user", "other-email"])("does not mutate a reset password for an %s verified identity", async reason => {
    const auth = await startChallenge("reset");
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    const invalidClaims = reason === "invalid" ? { ...claims, account_role: "unknown" }
      : reason === "expired" ? { ...claims, exp: 1 }
        : reason === "other-user" ? { ...claims, sub: "account-b" } : { ...claims, email: "another@example.invalid" };
    mocks.otpGetClaims.mockResolvedValueOnce({ data: { claims: invalidClaims }, error: null });

    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(false);
    expect(mocks.otpUpdateUser).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");
    expect(mocks.states[3]).toBe("Account token could not be verified.");
  });

  it("waits for verified claims and a successful password save before publishing the new session", async () => {
    const auth = await startChallenge("reset");
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    const passwordSave = deferred<{ data: object; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpGetClaims.mockReturnValueOnce(verification.promise);
    mocks.otpUpdateUser.mockReturnValueOnce(passwordSave.promise);
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    expect(mocks.otpUpdateUser).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");

    verification.resolve({ data: { claims }, error: null });
    await flushMicrotasks();
    expect(mocks.otpUpdateUser).toHaveBeenCalledWith({ password: credentials.password });
    expect(mocks.globalUpdateUser).not.toHaveBeenCalled();
    expect(mocks.globalVerifyOtp).not.toHaveBeenCalled();
    expect(mocks.setSession).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");
    passwordSave.resolve({ data: {}, error: null });
    expect(await verifying).toBe(true);
    expect(mocks.scope).toBe("account-a");
    expect(mocks.states[1]).toBeNull();
    expect(mocks.states[0]).toMatchObject({ status: "active", plan: "pro", hasAccess: true });
    expect(mocks.setSession).toHaveBeenCalledWith({ access_token: session.access_token, refresh_token: session.refresh_token });
    // The refresh token now belongs to the main client. Signing the isolated
    // client out here would revoke that newly published server session.
    expect(mocks.otpSignOut).not.toHaveBeenCalled();
    expect(mocks.otpDispose).toHaveBeenCalledTimes(1);
  });

  it("does not change a password if the user leaves during claims verification", async () => {
    const auth = await startChallenge("reset");
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpGetClaims.mockReturnValueOnce(verification.promise);
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    auth.clearEmailVerification();
    verification.resolve({ data: { claims }, error: null });

    expect(await verifying).toBe(false);
    expect(mocks.otpUpdateUser).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");
  });

  it.each(["create", "reset"] as const)("holds SDK notifications until %s claims and password save both succeed", async intent => {
    const auth = await startChallenge(intent);
    const exchange = deferred<{ data: { session: typeof session }; error: null }>();
    const passwordSave = deferred<{ data: object; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpVerifyOtp.mockImplementationOnce(() => {
      mocks.otpCurrentSession = session;
      return exchange.promise;
    });
    mocks.otpUpdateUser.mockImplementationOnce(() => {
      return passwordSave.promise;
    });
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.otpGetClaims).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    exchange.resolve({ data: { session }, error: null });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.otpUpdateUser).toHaveBeenCalledTimes(1);
    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();

    passwordSave.resolve({ data: {}, error: null });
    expect(await verifying).toBe(true);
    expect(mocks.scope).toBe("account-a");
  });

  it("never opens a workspace when an early SDK notification is followed by a failed password save", async () => {
    const auth = await startChallenge("reset");
    const passwordSave = deferred<{ data: null; error: { message: string } }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpUpdateUser.mockReturnValueOnce(passwordSave.promise);
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.scope).toBe("guest");
    passwordSave.resolve({ data: null, error: { message: "Synthetic save failure" } });

    expect(await verifying).toBe(false);
    mocks.listener?.("SIGNED_IN", session);
    mocks.listener?.("TOKEN_REFRESHED", { ...session, access_token: syntheticToken("rejected-renewal") });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    expect(mocks.states[2]).toBe(false);
  });

  it("cannot publish a cancelled OTP exchange even when its SDK session arrives after Back", async () => {
    const auth = await startChallenge("reset");
    const exchange = deferred<{ data: { session: typeof session }; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpVerifyOtp.mockReturnValueOnce(exchange.promise);
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    auth.clearEmailVerification();
    mocks.otpCurrentSession = session;
    exchange.resolve({ data: { session }, error: null });
    expect(await verifying).toBe(false);
    mocks.listener?.("SIGNED_IN", session);
    mocks.listener?.("TOKEN_REFRESHED", { ...session, access_token: syntheticToken("stale-other-account-renewal") });
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    expect(mocks.otpGetClaims).not.toHaveBeenCalled();
    expect(mocks.otpUpdateUser).not.toHaveBeenCalled();
  });

  it("allows same-account renewal after cancellation before the guarded OTP write", async () => {
    const auth = await startChallenge("sign-in");
    const save = deferred<void>();
    const entered = deferred<void>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.beforeSave.mockImplementationOnce(() => { entered.resolve(); return save.promise; });
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await entered.promise;
    auth.clearEmailVerification();
    const newer = { ...session, access_token: syntheticToken("replaced-by-password") };
    mocks.signInWithPassword.mockResolvedValueOnce({ data: { session: newer }, error: null });
    expect(await auth.signIn(credentials)).toBe(true);
    save.resolve();
    expect(await verifying).toBe(false);
    expect(mocks.setSession).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ access_token: newer.access_token }));
    const checks = mocks.getClaims.mock.calls.length;
    mocks.listener?.("TOKEN_REFRESHED", { ...newer, access_token: syntheticToken("renewed-password") });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.getClaims).toHaveBeenCalledTimes(checks + 1);
    expect(mocks.scope).toBe("account-a");
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it.each(["before cleanup", "after cleanup", "during cleanup", "different account"])(
    "keeps the winning grant renewable across delayed publisher events (%s)", async ordering => {
      const auth = await startChallenge("sign-in");
      const save = deferred<void>();
      const entered = deferred<void>();
      mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "fixture" }, error: null });
      mocks.beforeSave.mockImplementationOnce(() => { entered.resolve(); return save.promise; });
      const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
      await entered.promise;
      auth.clearEmailVerification();
      const sub = ordering === "different account" ? "account-b" : claims.sub;
      const newer = { ...session, user: { id: sub }, access_token: syntheticToken(sub === claims.sub ? "password" : "second"),
        refresh_token: syntheticToken("password-refresh") };
      mocks.signInWithPassword.mockResolvedValueOnce({ data: { session: newer }, error: null });
      mocks.getClaims.mockResolvedValue({ data: { claims: { ...claims, sub } }, error: null });
      expect(await auth.signIn(credentials)).toBe(true);
      if (ordering !== "after cleanup") mocks.listener?.("SIGNED_IN", newer);
      if (ordering !== "during cleanup") {
        save.resolve();
        expect(await verifying).toBe(false);
      }
      if (ordering === "after cleanup") mocks.listener?.("SIGNED_IN", newer);
      await vi.advanceTimersByTimeAsync(0);
      const checks = mocks.getClaims.mock.calls.length;
      for (let i = 1; i <= 3; i++) {
        const rotated = { ...newer, access_token: syntheticToken("renew-" + i), refresh_token: syntheticToken("refresh-" + i) };
        mocks.currentSession = rotated;
        mocks.listener?.("TOKEN_REFRESHED", rotated);
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.getClaims).toHaveBeenCalledTimes(checks + i);
        expect(mocks.getClaims).toHaveBeenLastCalledWith(rotated.access_token);
        expect(mocks.scope).toBe(sub);
        if (i === 1 && ordering === "during cleanup") {
          save.resolve();
          expect(await verifying).toBe(false);
        }
      }
      expect(mocks.signOut).not.toHaveBeenCalled();
      expect(mocks.setSession).toHaveBeenCalledOnce();
      expect(mocks.otpSignOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    });

  it("retires a committed OTP on Back while claims wait and leaves the same user's replacement renewable", async () => {
    const auth = await startChallenge("sign-in");
    const waiting = deferred<void>();
    const lookup = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "fixture" }, error: null });
    mocks.getClaims.mockImplementationOnce(() => { waiting.resolve(); return lookup.promise; });
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await waiting.promise;
    auth.clearEmailVerification();
    expect(mocks.discard).toHaveBeenCalledOnce();
    const newer = { ...session, access_token: syntheticToken("new-password") };
    mocks.signInWithPassword.mockResolvedValueOnce({ data: { session: newer }, error: null });
    expect(await auth.signIn(credentials)).toBe(true);
    lookup.resolve({ data: { claims }, error: null });
    expect(await verifying).toBe(false);
    const rotated = { ...newer, access_token: syntheticToken("password-rotation") };
    mocks.listener?.("TOKEN_REFRESHED", rotated);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.getClaims).toHaveBeenLastCalledWith(rotated.access_token);
    expect(mocks.scope).toBe(claims.sub);
    expect(mocks.discard).toHaveBeenCalledOnce();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("allows a fresh controlled login and normal refresh after a cancelled OTP flow", async () => {
    const auth = await startChallenge("reset");
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpGetClaims.mockReturnValueOnce(verification.promise);
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    auth.clearEmailVerification();
    verification.resolve({ data: { claims }, error: null });
    expect(await verifying).toBe(false);
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    const getClaimsCount = mocks.getClaims.mock.calls.length;
    mocks.listener?.("TOKEN_REFRESHED", { ...session, access_token: syntheticToken("controlled-renewal") });
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.scope).toBe("account-a");
    expect(mocks.getClaims).toHaveBeenCalledTimes(getClaimsCount + 1);
  });

  it("does not mutate a reset password after a different SDK session replaces the verified OTP", async () => {
    const auth = await startChallenge("reset");
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpGetClaims.mockReturnValueOnce(verification.promise);
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    mocks.currentSession = { access_token: syntheticToken("another-tab-session"), user: { id: "account-b" } };
    mocks.listener?.("SIGNED_IN", mocks.currentSession);
    verification.resolve({ data: { claims }, error: null });

    expect(await verifying).toBe(false);
    expect(mocks.otpUpdateUser).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");
    expect((await renderController()).message).toContain("session changed");
    expect((await renderController()).messageTone).toBe("error");
  });

  it("cannot publish an OTP result if SDK credentials change during password saving", async () => {
    const auth = await startChallenge("reset");
    const passwordSave = deferred<{ data: object; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    let passwordOwner: string | undefined;
    mocks.otpUpdateUser.mockImplementationOnce(() => {
      passwordOwner = mocks.otpCurrentSession?.user.id;
      return passwordSave.promise;
    });
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    mocks.currentSession = { access_token: syntheticToken("another-tab-session"), user: { id: "account-b" } };
    mocks.listener?.("SIGNED_IN", mocks.currentSession);
    passwordSave.resolve({ data: {}, error: null });

    expect(await verifying).toBe(false);
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.globalUpdateUser).not.toHaveBeenCalled();
    expect(passwordOwner).toBe("account-a");
    expect(mocks.currentSession?.user.id).toBe("account-b");
    expect(mocks.setSession).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");
    expect((await renderController()).identity).toBeNull();
  });

  it("does not discard a newer verified login when an old OTP claims response finishes", async () => {
    const auth = await startChallenge("reset");
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpGetClaims.mockReturnValueOnce(verification.promise);
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    auth.clearEmailVerification();
    const sessionB = { ...session, access_token: syntheticToken("newer-session"), user: { id: "account-b" } };
    mocks.signInWithPassword.mockImplementationOnce(async () => {
      return { data: { session: sessionB }, error: null };
    });
    mocks.getClaims.mockResolvedValueOnce({ data: { claims: { ...claims, sub: "account-b" } }, error: null });
    expect(await auth.signIn(credentials)).toBe(true);
    verification.resolve({ data: { claims }, error: null });
    expect(await verifying).toBe(false);
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.scope).toBe("account-b");
    expect(mocks.states[0]).toMatchObject({ userId: "account-b" });
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.setSession).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ access_token: sessionB.access_token }));
    expect(mocks.globalVerifyOtp).not.toHaveBeenCalled();
  });

  it("keeps a cancelled password save isolated and cleans up only that OTP session", async () => {
    const auth = await startChallenge("reset");
    const passwordSave = deferred<{ data: object; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpUpdateUser.mockReturnValueOnce(passwordSave.promise);
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    expect(mocks.otpUpdateUser).toHaveBeenCalledTimes(1);
    auth.clearEmailVerification();
    passwordSave.resolve({ data: {}, error: null });

    expect(await verifying).toBe(false);
    expect(mocks.setSession).not.toHaveBeenCalled();
    expect(mocks.globalUpdateUser).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.otpSignOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mocks.otpDispose).toHaveBeenCalledTimes(1);
    expect(mocks.scope).toBe("guest");
  });

  it("publishes rotated isolated credentials only after verifying their new token", async () => {
    const auth = await startChallenge("reset");
    const rotated = { ...session, access_token: syntheticToken("isolated-rotation"), refresh_token: syntheticToken("isolated-refresh") };
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpUpdateUser.mockImplementationOnce(async () => {
      mocks.otpCurrentSession = rotated;
      return { data: {}, error: null };
    });

    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(true);
    expect(mocks.otpGetClaims).toHaveBeenNthCalledWith(1, session.access_token);
    expect(mocks.otpGetClaims).toHaveBeenNthCalledWith(2, rotated.access_token);
    expect(mocks.setSession).toHaveBeenCalledWith({ access_token: rotated.access_token, refresh_token: rotated.refresh_token });
    expect(mocks.globalUpdateUser).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("account-a");
  });

  it("rejects an isolated token rotation when verification returns an error", async () => {
    const auth = await startChallenge("reset");
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpUpdateUser.mockImplementationOnce(async () => {
      mocks.otpCurrentSession = { ...session, access_token: syntheticToken("rejected-isolated-rotation") };
      return { data: {}, error: null };
    });
    mocks.otpGetClaims.mockResolvedValueOnce({ data: { claims }, error: null });
    mocks.otpGetClaims.mockResolvedValueOnce({ data: { claims }, error: new Error("Synthetic rejected rotation") });

    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(false);
    expect(mocks.setSession).not.toHaveBeenCalled();
    expect(mocks.otpSignOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mocks.scope).toBe("guest");
  });

  it("does not publish a session without current isolated refresh credentials", async () => {
    const auth = await startChallenge("sign-in");
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpGetSession.mockResolvedValueOnce({ data: { session: { ...session, refresh_token: "" } }, error: null });

    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(false);
    expect(mocks.setSession).not.toHaveBeenCalled();
    expect(mocks.globalUpdateUser).not.toHaveBeenCalled();
    expect(mocks.otpSignOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mocks.scope).toBe("guest");
  });

  it.each([true, false])("consumes a code after a baseline rotation only for the same grant (%s)", async same => {
    const auth = await startChallenge("sign-in");
    mocks.currentSession = session;
    mocks.sameGrant.mockReturnValueOnce(same);
    mocks.getSession.mockImplementationOnce(async () => {
      mocks.currentSession = { ...session, access_token: syntheticToken("rotated") };
      return { data: { session: mocks.currentSession } };
    });
    mocks.invokeFunction.mockClear();
    if (same) mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-reference" } });
    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(same);
    expect(mocks.invokeFunction).toHaveBeenCalledTimes(same ? 1 : 0);
    expect(mocks.setSession).toHaveBeenCalledTimes(same ? 1 : 0);
  });

  it("keeps the workspace closed when final session publication fails", async () => {
    const auth = await startChallenge("sign-in");
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.setSession.mockResolvedValueOnce({ data: { session: null }, error: new Error("Synthetic publication failure") });

    expect(await auth.verifyEmailOtp({ ...otpFields, login: "123456" })).toBe(false);
    expect(mocks.getClaims).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.otpSignOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mocks.scope).toBe("guest");
  });

  it("an older unpublished OTP cannot poison a newer same-account login or renewal", async () => {
    const auth = await startChallenge("reset");
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.invokeFunction.mockResolvedValueOnce({ data: { tokenHash: "synthetic-token-reference" }, error: null });
    mocks.otpGetClaims.mockReturnValueOnce(verification.promise);
    const verifying = auth.verifyEmailOtp({ ...otpFields, login: "123456" });
    await flushMicrotasks();
    auth.clearEmailVerification();
    const newer = { ...session, access_token: syntheticToken("newer-same-account") };
    mocks.signInWithPassword.mockImplementationOnce(async () => {
      return { data: { session: newer }, error: null };
    });
    expect(await auth.signIn(credentials)).toBe(true);
    verification.resolve({ data: { claims }, error: null });
    expect(await verifying).toBe(false);
    const claimChecks = mocks.getClaims.mock.calls.length;
    mocks.listener?.("TOKEN_REFRESHED", { ...newer, access_token: syntheticToken("renewed-same-account") });
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.getClaims).toHaveBeenCalledTimes(claimChecks + 1);
    expect(mocks.scope).toBe("account-a");
    expect(mocks.setSession).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ access_token: newer.access_token }));
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it.each(["getSession", "INITIAL_SESSION", "queued INITIAL_SESSION"])(
    "ignores late null from %s while a verified private sign-in is stored", async source => {
      const startup = deferred<{ data: { session: null } }>();
      if (source === "getSession") mocks.getSession.mockReturnValueOnce(startup.promise);
      const auth = await mountController();
      if (source === "queued INITIAL_SESSION") mocks.listener?.("INITIAL_SESSION", null);
      // Private publication does not broadcast SIGNED_IN to the main client.
      mocks.setSession.mockImplementationOnce(async () => {
        mocks.currentSession = session;
        return { data: { session }, error: null };
      });
      expect(await auth.signIn({ ...credentials, rememberSession: false })).toBe(true);
      if (source === "getSession") startup.resolve({ data: { session: null } });
      if (source === "INITIAL_SESSION") mocks.listener?.("INITIAL_SESSION", null);
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.isStoredSession).toHaveBeenCalledWith({ access_token: session.access_token });
      expect((await renderController()).identity?.userId).toBe("account-a");
      expect(mocks.scope).toBe("account-a");
      mocks.listener?.("SIGNED_OUT", null);
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.scope).toBe("guest");
    },
  );

  it("never republishes a rotation verified after local logout", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    const lookup = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.getClaims.mockReturnValueOnce(lookup.promise);
    const rotation = { ...session, access_token: syntheticToken("pending-renewal") };
    mocks.currentSession = rotation;
    mocks.listener?.("TOKEN_REFRESHED", rotation);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.getClaims).toHaveBeenLastCalledWith(rotation.access_token);
    await auth.signOut();
    mocks.setAccountStorageScope.mockClear();
    lookup.resolve({ data: { claims }, error: null });
    mocks.listener?.("SIGNED_IN", rotation);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.scope).toBe("guest");
    expect(mocks.setAccountStorageScope).not.toHaveBeenCalledWith(claims.sub);
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it("does not restore a stale startup session after a newer auth notification", async () => {
    const startup = deferred<{ data: { session: typeof session | null } }>();
    mocks.getSession.mockReturnValueOnce(startup.promise);
    await mountController();
    mocks.listener?.("SIGNED_OUT", null);
    await vi.advanceTimersByTimeAsync(0);

    startup.resolve({ data: { session } });
    await flushMicrotasks();

    expect(mocks.getClaims).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
  });

  it.each(["logout", "login", "rotation"])("rejects late claims before a delayed peer %s notification", async change => {
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.currentSession = session;
    mocks.getClaims.mockReturnValueOnce(verification.promise);
    mocks.isStoredSession.mockImplementation(() => mocks.currentSession === session);
    try {
      await mountController();
      expect(mocks.getClaims).toHaveBeenCalledWith(session.access_token);
      mocks.currentSession = change === "logout" ? null : {
        access_token: syntheticToken(change), user: { id: change === "rotation" ? claims.sub : "account-b" },
      };
      verification.resolve({ data: { claims }, error: null });
      await flushMicrotasks();
      expect(mocks.setAccountStorageScope).not.toHaveBeenCalledWith(claims.sub);
      expect(mocks.scope).toBe("guest");
      const state = await renderController();
      expect(state.identity).toBeNull();
      expect(state.loading).toBe(false);
      expect(state.sessionRevision).toBe(0);
      expect(mocks.signOut).not.toHaveBeenCalled();
      if (mocks.currentSession) {
        const replacement = mocks.currentSession;
        mocks.isStoredSession.mockImplementation(() => mocks.currentSession === replacement);
        mocks.getClaims.mockResolvedValueOnce({ data: { claims: { ...claims, sub: replacement.user.id } }, error: null });
        mocks.listener?.(change === "rotation" ? "TOKEN_REFRESHED" : "SIGNED_IN", replacement);
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.scope).toBe(replacement.user.id);
      }
    } finally { mocks.isStoredSession.mockReturnValue(true); }
  });

  it("rejects verified claims whose subject differs from the session user", async () => {
    mocks.currentSession = session;
    mocks.getClaims.mockResolvedValueOnce({ data: { claims: { ...claims, sub: "account-b" } }, error: null });
    await mountController();
    expect(mocks.scope).toBe("guest");
    expect((await renderController()).identity).toBeNull();
  });

  it("cannot commit an older verification after local sign-out", async () => {
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.getClaims.mockReturnValue(verification.promise);
    const auth = await mountController();
    const signingIn = auth.signIn(credentials);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await auth.signOut();
    mocks.setAccountStorageScope.mockClear();
    verification.resolve({ data: { claims }, error: null });
    await signingIn;
    await flushMicrotasks();

    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    expect(mocks.setAccountStorageScope).not.toHaveBeenCalledWith("account-a");
  });

  it.each(["SIGNED_OUT", "SIGNED_IN", "TOKEN_REFRESHED"])("invalidates an open password frame on a shared %s", async event => {
    const auth = await mountController();
    const proof = deferred<string>();
    mocks.challenge.mockReturnValueOnce(proof.promise);
    const attempt = auth.signIn(credentials);
    const successor = event === "SIGNED_OUT" ? null
      : { access_token: syntheticToken("other-tab"), user: { id: "account-b" } };
    mocks.currentSession = successor;
    mocks.getClaims.mockResolvedValue({ data: { claims: { ...claims, sub: "account-b" } }, error: null });
    mocks.listener?.(event, successor);
    await vi.advanceTimersByTimeAsync(0);
    await renderController();
    proof.resolve("late-proof");
    expect(await attempt).toBe(false);
    expect(mocks.challenge.mock.calls[0][1].aborted).toBe(true);
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
    expect(mocks.setRememberSessionPreference).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.scope).toBe(successor ? "account-b" : "guest");
    expect(mocks.currentSession).toBe(successor);
  });

  it.each(["SIGNED_OUT", "SIGNED_IN", "TOKEN_REFRESHED"])("drops a dispatched password grant after %s", async event => {
    const auth = await mountController();
    const grant = deferred<{ data: { session: typeof session }; error: null }>();
    mocks.signInWithPassword.mockReturnValueOnce(grant.promise);
    const attempt = auth.signIn(credentials);
    await flushMicrotasks();
    expect(mocks.signInWithPassword).toHaveBeenCalledOnce();
    const successor = event === "SIGNED_OUT" ? null : { access_token: syntheticToken("other"), user: { id: "account-b" } };
    mocks.currentSession = successor;
    mocks.getClaims.mockResolvedValue({ data: { claims: { ...claims, sub: "account-b" } }, error: null });
    mocks.listener?.(event, successor);
    await vi.advanceTimersByTimeAsync(0);
    grant.resolve({ data: { session }, error: null });
    expect(await attempt).toBe(false);
    expect(mocks.currentSession).toBe(successor);
    expect(mocks.scope).toBe(successor ? "account-b" : "guest");
    expect(mocks.setSession).not.toHaveBeenCalled();
    expect(mocks.setRememberSessionPreference).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.otpSignOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it.each([true, false])("cancels an issued OTP request only for shared logout (shared=%s)", async shared => {
    const auth = await mountController();
    const response = deferred<unknown>();
    mocks.invokeFunction.mockReturnValueOnce(response.promise);
    const attempt = auth.requestEmailOtp(otpFields);
    await flushMicrotasks();
    expect(mocks.invokeFunction).toHaveBeenCalledOnce();
    mocks.consumeLocalSdkLogout.mockReturnValue(undefined);
    mocks.listener?.("SIGNED_OUT", null);
    if (shared) mocks.peerLogout?.(() => true);
    response.resolve({ data: { challengeId: "old-challenge" }, error: null });
    expect(await attempt).toBe(!shared);
    expect(Boolean((await renderController()).pendingEmailVerification)).toBe(!shared);
  });

  it.each([false, true])("closes the peer workspace only if its logout is still current (superseded: %s)", async superseded => {
    mocks.currentSession = session;
    await mountController();
    expect((await renderController()).identity?.userId).toBe(session.user.id);
    let current = true;
    expect(mocks.peerLogout).toBeTypeOf("function");
    mocks.peerLogout!(() => current);
    if (superseded) current = false;
    await vi.advanceTimersByTimeAsync(0);
    expect((await renderController()).identity?.userId).toBe(superseded ? session.user.id : undefined);
    expect(mocks.scope).toBe(superseded ? session.user.id : "guest");
  });

  it("drops the shared workspace before verifying the surviving tab-only session", async () => {
    mocks.currentSession = session;
    await mountController();
    expect((await renderController()).identity?.userId).toBe("account-a");
    const remaining = { access_token: syntheticToken("private-tab"), user: { id: "account-b" } };
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.currentSession = remaining;
    mocks.getClaims.mockReturnValueOnce(verification.promise);
    mocks.peerLogout!(() => true, true);
    await vi.advanceTimersByTimeAsync(0);
    expect((await renderController()).identity).toBeNull();
    expect(mocks.scope).toBe("guest");
    verification.resolve({ data: { claims: { ...claims, sub: "account-b" } }, error: null });
    await flushMicrotasks();
    expect((await renderController()).identity?.userId).toBe("account-b");
    expect(mocks.scope).toBe("account-b");
    expect(mocks.currentSession).toBe(remaining);
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("keeps a queued local refresh when another private tab broadcasts a different session", async () => {
    mocks.currentSession = session;
    await mountController();
    const local = { ...session, access_token: syntheticToken("local-rotation") };
    const foreign = { access_token: syntheticToken("peer-rotation"), user: { id: "account-b" } };
    mocks.isStoredSession.mockReturnValueOnce(true).mockReturnValueOnce(false);
    mocks.listener?.("TOKEN_REFRESHED", local);
    mocks.listener?.("TOKEN_REFRESHED", foreign);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.getClaims).toHaveBeenLastCalledWith(local.access_token);
    expect((await renderController()).identity?.userId).toBe(session.user.id);
  });

  it("ignores a private peer refresh during an open security check", async () => {
    const auth = await mountController();
    const proof = deferred<string>();
    mocks.challenge.mockReturnValueOnce(proof.promise);
    const attempt = auth.signIn(credentials);
    mocks.isStoredSession.mockReturnValueOnce(false);
    mocks.listener?.("TOKEN_REFRESHED", { access_token: syntheticToken("private-peer"), user: { id: "account-b" } });
    expect(mocks.challenge.mock.calls[0][1].aborted).toBe(false);
    proof.resolve("current-proof");
    expect(await attempt).toBe(true);
  });

  it("preserves the challenge across a same-session refocus and accepts its own grant event", async () => {
    mocks.currentSession = session;
    const auth = await mountController();
    const proof = deferred<string>();
    mocks.challenge.mockReturnValueOnce(proof.promise);
    const attempt = auth.signIn(credentials);
    mocks.listener?.("SIGNED_IN", session);
    expect(mocks.challenge.mock.calls[0][1].aborted).toBe(false);
    proof.resolve("current-proof");
    expect(await attempt).toBe(true);
    expect(mocks.signInWithPassword).toHaveBeenCalledTimes(1);
  });

  it("aborts an outstanding password challenge on local logout and ignores late proof", async () => {
    const auth = await mountController();
    const proof = deferred<string>();
    mocks.challenge.mockReturnValueOnce(proof.promise);
    const attempt = auth.signIn(credentials);
    await auth.signOut();

    expect(mocks.challenge.mock.calls[0][1].aborted).toBe(true);
    proof.resolve("late-proof");
    expect(await attempt).toBe(false);
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
    expect(mocks.signOut.mock.calls).toEqual([[{ scope: "local" }]]);
    expect(mocks.scope).toBe("guest");
  });

  it("requests only current-session revocation for ordinary workstation logout", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    await auth.signOut();
    expect(mocks.signOut.mock.calls).toEqual([[{ scope: "local" }]]);
    expect(mocks.scope).toBe("guest");
    expect((await renderController()).identity).toBeNull();
  });

  it("does not let a form edit cancel cleanup of the captured grant", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    const remote = deferred<{ error: null }>();
    mocks.signOut.mockReturnValueOnce(remote.promise);
    const pending = auth.signOut();
    auth.clearEmailVerification();
    remote.resolve({ error: null });
    await pending;
    expect(mocks.cleanupAllowed).toHaveBeenCalledWith(true);
    expect(mocks.scope).toBe("guest");
  });

  it("clears local identity and account scope when remote sign-out rejects", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.scope).toBe("account-a");
    mocks.signOut.mockRejectedValueOnce(new Error("Synthetic network failure"));

    await auth.signOut().catch(() => undefined);

    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    expect(mocks.states[2]).toBe(false);
    expect(mocks.clearWorkstationSessionStorage).toHaveBeenCalledOnce();
  });

  it("clears persisted credentials and reports an unconfirmed remote logout on a returned SDK error", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    mocks.signOut.mockResolvedValueOnce({ error: new Error("Synthetic remote revocation failure") });

    await auth.signOut();

    expect(mocks.clearWorkstationSessionStorage).toHaveBeenCalledOnce();
    expect(mocks.scope).toBe("guest");
    expect((await renderController()).message).toContain("Remote session revocation could not be confirmed");
  });

  it("does not clear newer sign-in storage when an older logout fails", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    const remote = deferred<{ error: Error }>();
    mocks.signOut.mockReturnValueOnce(remote.promise);
    const signingOut = auth.signOut();

    expect(await auth.signIn(credentials)).toBe(true);
    remote.resolve({ error: new Error("Synthetic remote revocation failure") });
    await signingOut;

    expect(mocks.cleanupAllowed).toHaveBeenCalledWith(false);
    expect(mocks.clearWorkstationSessionStorage).not.toHaveBeenCalled();
    expect(mocks.scope).toBe("account-a");
  });

  it("restores a stored session after a StrictMode-style effect cleanup and setup", async () => {
    const startup = deferred<{ data: { session: typeof session | null } }>();
    mocks.getSession.mockReturnValueOnce(startup.promise);
    await mountController();
    for (const cleanup of mocks.cleanup.splice(0)) cleanup();
    mocks.currentSession = session;
    await mountController();
    expect(mocks.scope).toBe("account-a");
    expect((await renderController()).identity?.userId).toBe("account-a");
    startup.resolve({ data: { session: null } });
    await flushMicrotasks();
    expect(mocks.scope).toBe("account-a");
  });

  it("advances the non-secret session revision only after a new token verifies", async () => {
    const auth = await mountController();
    expect((await renderController()).sessionRevision).toBe(0);
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect((await renderController()).sessionRevision).toBe(1);
    mocks.listener?.("SIGNED_IN", session);
    await vi.advanceTimersByTimeAsync(0);
    expect((await renderController()).sessionRevision).toBe(1);

    const refresh = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.getClaims.mockReturnValueOnce(refresh.promise);
    mocks.listener?.("TOKEN_REFRESHED", { ...session, access_token: syntheticToken("verified-revision") });
    await vi.advanceTimersByTimeAsync(0);
    expect((await renderController()).sessionRevision).toBe(1);
    refresh.resolve({ data: { claims }, error: null });
    await flushMicrotasks();
    expect((await renderController()).sessionRevision).toBe(2);

    mocks.getClaims.mockResolvedValueOnce({ data: null, error: { message: "Synthetic rejected refresh" } });
    mocks.listener?.("TOKEN_REFRESHED", { ...session, access_token: syntheticToken("rejected-revision") });
    await vi.advanceTimersByTimeAsync(0);
    expect((await renderController()).sessionRevision).toBe(2);
    expect(mocks.scope).toBe("guest");
  });

  it("keeps the current workspace mounted when a verified session is confirmed again", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    mocks.setAccountStorageScope.mockClear();

    mocks.listener?.("SIGNED_IN", session);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();

    expect(mocks.scope).toBe("account-a");
    expect(mocks.setAccountStorageScope).not.toHaveBeenCalledWith(null);
  });

  it("keeps a verified account and its active run mounted while a rotated token is verified", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.getClaims.mockReturnValueOnce(verification.promise);
    mocks.setAccountStorageScope.mockClear();

    mocks.listener?.("TOKEN_REFRESHED", { ...session, access_token: ["synthetic", "refreshed"].join("-") });
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.scope).toBe("account-a");
    expect(mocks.states[0]).toMatchObject({ userId: "account-a", hasAccess: true });
    expect(mocks.states[2]).toBe(false);
    expect(mocks.setAccountStorageScope).not.toHaveBeenCalledWith(null);

    verification.resolve({ data: { claims }, error: null });
    await flushMicrotasks();
    expect(mocks.scope).toBe("account-a");
    expect(mocks.setAccountStorageScope).not.toHaveBeenCalledWith(null);
  });

  it("closes the old workspace immediately when a session belongs to another account", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.getClaims.mockReturnValueOnce(verification.promise);

    mocks.listener?.("SIGNED_IN", { access_token: ["synthetic", "other-account"].join("-"), user: { id: "account-b" } });
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    expect(mocks.states[2]).toBe(true);

    verification.resolve({ data: { claims: { ...claims, sub: "account-b" } }, error: null });
    await flushMicrotasks();
    expect(mocks.scope).toBe("account-b");
  });

  it("fails closed if verification of a same-account rotated token fails", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    mocks.getClaims.mockResolvedValueOnce({ data: null, error: { message: "Synthetic invalid refresh" } });

    mocks.listener?.("TOKEN_REFRESHED", { ...session, access_token: ["synthetic", "invalid-refresh"].join("-") });
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    expect(mocks.states[2]).toBe(false);
  });

  it("does not extend an old verified token beyond expiry while refresh verification is pending", async () => {
    const oldClaims = { ...claims, exp: Math.floor(Date.now() / 1000) + 2 };
    mocks.getClaims.mockResolvedValueOnce({ data: { claims: oldClaims }, error: null });
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.getClaims.mockReturnValueOnce(verification.promise);
    mocks.listener?.("TOKEN_REFRESHED", { ...session, access_token: ["synthetic", "delayed-refresh"].join("-") });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.scope).toBe("account-a");

    await vi.advanceTimersByTimeAsync(2_000);
    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    expect(mocks.states[2]).toBe(true);

    verification.resolve({ data: { claims }, error: null });
    await flushMicrotasks();
    expect(mocks.scope).toBe("account-a");
  });

  it("ends trial access at its verified deadline even during delayed refresh", async () => {
    const oldClaims = { ...claims, plan_tier: "free", account_status: "trialing", trial_ends_at: new Date(Date.now() + 1_000).toISOString() };
    mocks.getClaims.mockResolvedValueOnce({ data: { claims: oldClaims }, error: null });
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    const verification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.getClaims.mockReturnValueOnce(verification.promise);
    mocks.listener?.("TOKEN_REFRESHED", { ...session, access_token: ["synthetic", "trial-refresh"].join("-") });
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(mocks.scope).toBe("account-a");
    expect(mocks.states[0]).toMatchObject({ hasAccess: false });

    verification.resolve({ data: { claims }, error: null });
    await flushMicrotasks();
  });

  it("does not sign out a newer account when an older login verification is cancelled", async () => {
    const auth = await mountController();
    const oldVerification = deferred<{ data: { claims: typeof claims }; error: null }>();
    mocks.getClaims.mockReturnValueOnce(oldVerification.promise);
    const signingInA = auth.signIn(credentials);
    await flushMicrotasks();
    await auth.signOut();
    const sessionB = { ...session, user: { id: "account-b" }, access_token: ["synthetic", "second"].join("-") };
    mocks.signInWithPassword.mockImplementationOnce(async () => {
      return { data: { session: sessionB }, error: null };
    });
    mocks.getClaims.mockResolvedValueOnce({ data: { claims: { ...claims, sub: "account-b" } }, error: null });
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    const signOutCalls = mocks.signOut.mock.calls.length;
    oldVerification.resolve({ data: { claims }, error: null });
    expect(await signingInA).toBe(false);
    await flushMicrotasks();
    expect(mocks.scope).toBe("account-b");
    expect(mocks.signOut).toHaveBeenCalledTimes(signOutCalls);
  });

  it("rejects an expired cached JWT instead of keeping permanent paid access open", async () => {
    const auth = await mountController();
    expect(await auth.signIn(credentials)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    mocks.getClaims.mockClear();

    vi.setSystemTime(new Date(claims.exp * 1_000 + 1_000));
    mocks.listener?.("SIGNED_IN", session);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();

    expect(mocks.getClaims).toHaveBeenCalledTimes(1);
    expect(mocks.scope).toBe("guest");
    expect(mocks.states[0]).toBeNull();
    expect(mocks.states[2]).toBe(false);
  });
});
