import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  states: [] as unknown[],
  stateCursor: 0,
  refs: [] as { current: unknown }[],
  refCursor: 0,
  effectCursor: 0,
  dependencies: [] as unknown[][],
  cleanup: [] as (void | (() => void))[],
  effects: [] as (() => void)[],
  register: vi.fn(),
  signOut: vi.fn(),
  authLoading: false,
  hasIdentity: true,
  userId: "account-a",
  sessionRevision: 1,
}));

// Exercise the actual gate's retry/effect lifecycle with synthetic state and
// server responses, without DOM, cloud requests, device writes or an account.
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = mocks.stateCursor++;
    if (!(index in mocks.states)) mocks.states[index] = typeof initial === "function" ? initial() : initial;
    return [mocks.states[index], (next: unknown) => {
      mocks.states[index] = typeof next === "function" ? next(mocks.states[index]) : next;
    }];
  },
  useRef: (current: unknown) => {
    const index = mocks.refCursor++;
    if (!(index in mocks.refs)) mocks.refs[index] = { current };
    return mocks.refs[index];
  },
  useEffect: (effect: () => void | (() => void), dependencies: unknown[]) => {
    const index = mocks.effectCursor++;
    if (mocks.dependencies[index]?.length === dependencies.length
      && mocks.dependencies[index]?.every((value, position) => Object.is(value, dependencies[position]))) return;
    mocks.dependencies[index] = dependencies;
    mocks.effects.push(() => {
      mocks.cleanup[index]?.();
      mocks.cleanup[index] = effect();
    });
  },
}));
vi.mock("@/data/supabase/device-licensing", () => ({ registerCurrentDevice: mocks.register }));
vi.mock("@/features/settings/useWorkspaceAuth", () => ({
  useWorkspaceAuth: () => ({ identity: mocks.hasIdentity ? { userId: mocks.userId, hasAccess: true, deviceLimit: 1 } : null, sessionRevision: mocks.sessionRevision, loading: mocks.authLoading, signOut: mocks.signOut }),
}));
vi.mock("@/components/ui/button", () => ({ Button: "button" }));
vi.mock("@/components/animate-ui/primitives/effects/effect", () => ({ Effect: "effect" }));
vi.mock("@/components/animate-ui/primitives/effects/fade", () => ({ Fade: "fade" }));
vi.mock("@/features/settings/WorkspaceLoginPanel", () => ({ WorkspaceLoginPanel: "login-panel" }));
vi.mock("@/features/auth/BhashaYantraSplash", () => ({ BhashaYantraSplash: "splash" }));

type ElementNode = { type?: unknown; props?: Record<string, unknown> };
function nodes(value: unknown): ElementNode[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object") return [];
  const node = value as ElementNode;
  if (typeof node.type === "function") return nodes(node.type(node.props));
  return [node, ...nodes(node.props?.children)];
}
async function renderGate() {
  mocks.stateCursor = 0;
  mocks.refCursor = 0;
  mocks.effectCursor = 0;
  const { AppEntryGate } = await import("./AppEntryGate");
  const tree = AppEntryGate({ children: "authorized-workspace" });
  for (const effect of mocks.effects.splice(0)) effect();
  for (let index = 0; index < 8; index++) await Promise.resolve();
  return tree;
}

describe("device licence recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T00:00:00Z"));
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    const windowEvents = new EventTarget();
    const documentEvents = new EventTarget();
    vi.stubGlobal("window", { setTimeout, clearTimeout, addEventListener: windowEvents.addEventListener.bind(windowEvents), removeEventListener: windowEvents.removeEventListener.bind(windowEvents), dispatchEvent: windowEvents.dispatchEvent.bind(windowEvents) });
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: documentEvents.addEventListener.bind(documentEvents), removeEventListener: documentEvents.removeEventListener.bind(documentEvents), dispatchEvent: documentEvents.dispatchEvent.bind(documentEvents) });
    mocks.states.length = 0;
    mocks.refs.length = 0;
    mocks.dependencies.length = 0;
    mocks.cleanup.length = 0;
    mocks.effects.length = 0;
    mocks.authLoading = false;
    mocks.hasIdentity = true;
    mocks.userId = "account-a";
    mocks.sessionRevision = 1;
    mocks.register.mockResolvedValue({ allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false });
  });
  afterEach(() => {
    for (const cleanup of mocks.cleanup) cleanup?.();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("requires a fresh successful verification after an explicit transient-error retry", async () => {
    mocks.register.mockRejectedValueOnce(new Error("Synthetic unavailable service"));
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    const errorTree = await renderGate();
    const retry = nodes(errorTree).find(node => node.type === "button" && node.props?.children === "Try again");
    expect(retry).toBeDefined();
    expect(mocks.register).toHaveBeenCalledTimes(1);

    let complete!: (value: unknown) => void;
    mocks.register.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    (retry?.props?.onClick as () => void)();
    expect(await renderGate()).not.toBe("authorized-workspace");
    expect(mocks.register).toHaveBeenCalledTimes(2);
    complete({ allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await Promise.resolve();
    expect(await renderGate()).toBe("authorized-workspace");
  });

  it("does not offer a retry or transfer when the server explicitly denies the device", async () => {
    mocks.register.mockResolvedValueOnce({ allowed: false, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    const deniedTree = await renderGate();
    expect(nodes(deniedTree).some(node => node.type === "button" && node.props?.children === "Try again")).toBe(false);
    expect(deniedTree).not.toBe("authorized-workspace");
    expect(mocks.register).toHaveBeenCalledTimes(1);
  });

  it("keeps the login form mounted while an unauthenticated OTP request is pending", async () => {
    mocks.hasIdentity = false;
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    const loginTree = await renderGate();
    expect(nodes(loginTree).some(node => node.type === "login-panel")).toBe(true);

    mocks.authLoading = true;
    const pendingTree = await renderGate();
    expect((pendingTree as ElementNode).type).toBe((loginTree as ElementNode).type);
    expect(nodes(pendingTree).some(node => node.type === "login-panel")).toBe(true);
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("skips the startup animation with reduced motion and still enforces the device decision", async () => {
    Object.assign(window, { matchMedia: () => ({ matches: false }) });
    mocks.register.mockResolvedValueOnce({ allowed: false, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    expect(await renderGate()).not.toBe("authorized-workspace");
    const deniedTree = await renderGate();
    expect(nodes(deniedTree).some(node => node.type === "h1" && node.props?.children === "This browser's access was not approved")).toBe(true);
    expect(mocks.register).toHaveBeenCalledTimes(1);
  });

  it("rechecks a renewed verified session without unmounting a still-leased workspace", async () => {
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    expect(await renderGate()).toBe("authorized-workspace");
    let complete!: (value: unknown) => void;
    mocks.register.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    mocks.sessionRevision += 1;
    expect(await renderGate()).toBe("authorized-workspace");
    expect(mocks.register).toHaveBeenCalledTimes(2);
    expect(await renderGate()).toBe("authorized-workspace");
    complete({ allowed: false, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await Promise.resolve();
    expect(await renderGate()).not.toBe("authorized-workspace");
  });

  it("throttles return checks and ignores hidden-page focus", async () => {
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    await renderGate();
    window.dispatchEvent(new Event("focus"));
    expect(mocks.register).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(90_000);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    window.dispatchEvent(new Event("focus"));
    expect(mocks.register).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await renderGate();
    expect(mocks.register).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event("focus"));
    expect(mocks.register).toHaveBeenCalledTimes(2);
  });

  it("fails closed when the lease expires after an unsuccessful background refresh", async () => {
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    expect(await renderGate()).toBe("authorized-workspace");
    mocks.register.mockRejectedValueOnce(new Error("Synthetic network failure"));
    await vi.advanceTimersByTimeAsync(240_000 - 4_450);
    expect(mocks.register).toHaveBeenCalledTimes(2);
    expect(await renderGate()).toBe("authorized-workspace");
    await vi.advanceTimersByTimeAsync(60_000);
    const tree = await renderGate();
    expect(tree).not.toBe("authorized-workspace");
    expect(nodes(tree).some(node => node.type === "button" && node.props?.children === "Try again")).toBe(true);
  });

  it("checks lease expiry during render before suspended timers can resume", async () => {
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    expect(await renderGate()).toBe("authorized-workspace");
    // Advancing the clock without firing callbacks models a suspended page
    // rendering again before its delayed interval/focus callbacks run.
    vi.setSystemTime(new Date("2026-11-07T00:05:01Z"));
    expect(await renderGate()).not.toBe("authorized-workspace");
  });

  it("expires a sleeping device even if its monotonic clock pauses", async () => {
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    expect(await renderGate()).toBe("authorized-workspace");
    vi.mocked(performance.now).mockReturnValue(performance.now());
    vi.setSystemTime(new Date("2026-11-07T00:05:01Z"));
    expect(await renderGate()).not.toBe("authorized-workspace");
    window.dispatchEvent(new Event("focus"));
    await renderGate();
    expect(mocks.register).toHaveBeenCalledTimes(2);
  });

  it("does not extend a lease when the wall clock moves backwards", async () => {
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    expect(await renderGate()).toBe("authorized-workspace");
    vi.mocked(performance.now).mockReturnValue(Date.parse("2026-11-07T00:05:01Z"));
    vi.setSystemTime(new Date("2026-11-06T23:00:00Z"));
    expect(await renderGate()).not.toBe("authorized-workspace");
  });

  it("does not renew a valid lease from a timed-out background response", async () => {
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    expect(await renderGate()).toBe("authorized-workspace");
    let complete!: (value: unknown) => void;
    mocks.register.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    await vi.advanceTimersByTimeAsync(240_000 - 4_450);
    expect(mocks.register).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await renderGate()).toBe("authorized-workspace");
    complete({ allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(await renderGate()).not.toBe("authorized-workspace");
  });

  it("ignores an older same-user refresh after a newer session is denied", async () => {
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    expect(await renderGate()).toBe("authorized-workspace");
    let completePrevious!: (value: unknown) => void;
    mocks.register.mockReturnValueOnce(new Promise(resolve => { completePrevious = resolve; }));
    mocks.sessionRevision += 1;
    expect(await renderGate()).toBe("authorized-workspace");
    mocks.sessionRevision += 1;
    mocks.register.mockResolvedValueOnce({ allowed: false, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await renderGate();
    expect(await renderGate()).not.toBe("authorized-workspace");
    completePrevious({ allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await Promise.resolve();
    expect(await renderGate()).not.toBe("authorized-workspace");
  });

  it("times out a stalled first check and ignores its later success", async () => {
    let complete!: (value: unknown) => void;
    mocks.register.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    await renderGate();
    await vi.advanceTimersByTimeAsync(15_000);
    const errorTree = await renderGate();
    expect(nodes(errorTree).some(node => node.type === "button" && node.props?.children === "Try again")).toBe(true);
    complete({ allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await Promise.resolve();
    expect(await renderGate()).not.toBe("authorized-workspace");
  });

  it("rejects a delayed success after sleep before its timeout callback resumes", async () => {
    let complete!: (value: unknown) => void;
    mocks.register.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    await renderGate();
    vi.mocked(performance.now).mockReturnValue(performance.now());
    vi.setSystemTime(new Date("2026-11-07T00:00:16Z"));
    complete({ allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(4_450);
    expect(await renderGate()).not.toBe("authorized-workspace");
  });

  it("never applies a previous account's delayed device grant", async () => {
    let completePrevious!: (value: unknown) => void;
    mocks.register.mockReturnValueOnce(new Promise(resolve => { completePrevious = resolve; }));
    await renderGate();
    mocks.userId = "account-b";
    mocks.sessionRevision += 1;
    mocks.register.mockResolvedValueOnce({ allowed: false, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await renderGate();
    await vi.advanceTimersByTimeAsync(4_450);
    completePrevious({ allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false });
    await Promise.resolve();
    expect(await renderGate()).not.toBe("authorized-workspace");
    expect(mocks.register).toHaveBeenCalledTimes(2);
  });
});
