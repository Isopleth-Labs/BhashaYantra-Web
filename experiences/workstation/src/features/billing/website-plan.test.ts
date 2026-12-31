import { afterEach, describe, expect, it, vi } from "vitest";
import { consumeBuyNow, websitePlan } from "./website-plan";

const nonce = "12345678-1234-4123-8123-123456789abc";
const key = "bhashayantra:buy-now";
function embed(hash: string, pathname = "/workspace", stored: string | null = null) {
  const state = { page: 1 };
  const history = { state, replaceState: vi.fn() };
  const sessionStorage = {
    getItem: (name: string) => name === key ? stored : null,
    removeItem: (name: string) => { if (name === key) stored = null; },
  };
  vi.stubGlobal("window", { parent: { location: { pathname, search: "?lang=hi", hash }, history, sessionStorage } });
  return history;
}

afterEach(() => vi.unstubAllGlobals());

describe("public plan handoff", () => {
  it.each([
    ["exam-pass-30", "exam-30"],
    ["exam-pass-90", "exam-90"],
    ["individual-pro", "pro-annual"],
  ])("maps %s only to %s and preserves router state", (slug, code) => {
    const history = embed(`#plan=${slug}`);
    expect(websitePlan()).toBe(code);
    expect(history.replaceState).not.toHaveBeenCalled();
    expect(consumeBuyNow()).toBeUndefined();
    expect(history.replaceState).toHaveBeenCalledWith(history.state, "", "/workspace?lang=hi");
  });

  it.each(["", "#plan=institution", "#plan=exam-pass-30&amount=1", "#plan=exam-pass-90&plan=individual-pro", "#plan=__proto__", "#access_token=example"])("ignores %s without consuming it", hash => {
    const history = embed(hash);
    expect(websitePlan()).toBeUndefined();
    expect(consumeBuyNow()).toBeUndefined();
    expect(history.replaceState).not.toHaveBeenCalled();
  });

  it("consumes a recent click only once, even on remount or history restoration", () => {
    const history = embed(`#plan=exam-pass-30&buy=${nonce}`, "/workspace",
      JSON.stringify({ nonce, plan: "exam-pass-30", created: Date.now() }));
    expect(websitePlan()).toBe("exam-30");
    expect(consumeBuyNow()).toBe("exam-30");
    expect(history.replaceState).toHaveBeenCalledWith(history.state, "", "/workspace?lang=hi#plan=exam-pass-30");
    expect(consumeBuyNow()).toBeUndefined();
  });

  it.each([
    null, "invalid", JSON.stringify({ nonce, plan: "exam-pass-30", created: Date.now() }),
    JSON.stringify({ nonce: "another", plan: "individual-pro", created: Date.now() }),
    JSON.stringify({ nonce, plan: "individual-pro", created: Date.now() - 900_000 }),
    JSON.stringify({ nonce, plan: "individual-pro", created: Date.now() + 900_000 }),
  ])("does not start checkout for a missing, changed or stale intent %#", stored => {
    embed(`#plan=individual-pro&buy=${nonce}`, "/workspace", stored);
    expect(consumeBuyNow()).toBeUndefined();
  });

  it("fails closed if the intent cannot be removed", () => {
    embed(`#plan=individual-pro&buy=${nonce}`, "/workspace",
      JSON.stringify({ nonce, plan: "individual-pro", created: Date.now() }));
    window.parent.sessionStorage.removeItem = () => { throw new Error("blocked"); };
    expect(consumeBuyNow()).toBeUndefined();
  });

  it("ignores unrelated pages, standalone documents and inaccessible frames", () => {
    embed("#plan=exam-pass-30", "/buy");
    expect(websitePlan()).toBeUndefined();
    vi.stubGlobal("window", { get parent() { return this; } });
    expect(websitePlan()).toBeUndefined();
    vi.stubGlobal("window", { get parent() { throw new Error("inaccessible"); } });
    expect(websitePlan()).toBeUndefined();
  });
});
