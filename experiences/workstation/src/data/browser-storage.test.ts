import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAccountStorage, createSafeStorage, isBackupUserDataKey, isPrivateStorageKey } from "./browser-storage";
import { createUserDataBackup, initializeBetaDataLifecycle, restoreUserDataBackup } from "@/application/beta-data-lifecycle";

class MemoryStorage implements Storage {
  readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

describe("browser workspace storage", () => {
  it("backs up the explicitly saved private library only within the selected user-data scope", () => {
    expect(isBackupUserDataKey("bhashayantra:private-passages:v1")).toBe(true);
    expect(isBackupUserDataKey("bhashayantra:private-passages:v1:token")).toBe(false);
    const boundary = createAccountStorage(createSafeStorage(new MemoryStorage()));
    boundary.setScope("a");
    boundary.storage.setItem("bhashayantra:private-passages:v1", "synthetic private passage library");
    const backup = createUserDataBackup(boundary.storage, "test");
    expect(backup.entries["bhashayantra:private-passages:v1"]).toBe("synthetic private passage library");
    boundary.setScope("b");
    expect(createUserDataBackup(boundary.storage, "test").entries).not.toHaveProperty("bhashayantra:private-passages:v1");
  });

  it("isolates guest and two accounts without copying existing raw desktop data", () => {
    const raw = new MemoryStorage();
    raw.setItem("bhashayantra-english-draft", "old unscoped data");
    const boundary = createAccountStorage(createSafeStorage(raw));
    expect(boundary.storage.getItem("bhashayantra-english-draft")).toBeNull();
    boundary.storage.setItem("bhashayantra-english-draft", "guest draft");
    boundary.setScope("user-a");
    expect(boundary.storage.getItem("bhashayantra-english-draft")).toBeNull();
    boundary.storage.setItem("bhashayantra-english-draft", "account A draft");
    boundary.setScope("user-b");
    boundary.storage.setItem("bhashayantra-english-draft", "account B draft");
    boundary.setScope("user-a");
    expect(boundary.storage.getItem("bhashayantra-english-draft")).toBe("account A draft");
    boundary.setScope(null);
    expect(boundary.storage.getItem("bhashayantra-english-draft")).toBe("guest draft");
    expect(raw.getItem("bhashayantra-english-draft")).toBe("old unscoped data");
  });

  it("enumeration, clear, export and restore affect only the selected account", () => {
    const boundary = createAccountStorage(createSafeStorage(new MemoryStorage()));
    boundary.setScope("a");
    boundary.storage.setItem("bhashayantra-english-draft", "account A");
    const backup = JSON.stringify(createUserDataBackup(boundary.storage, "test"));
    boundary.setScope("b");
    boundary.storage.setItem("bhashayantra-classic-draft", "account B");
    expect(boundary.storage.length).toBe(1);
    expect(boundary.storage.key(0)).toBe("bhashayantra-classic-draft");
    expect(boundary.storage.key(-1)).toBeNull();
    boundary.storage.clear();
    expect(boundary.storage.length).toBe(0);
    restoreUserDataBackup(backup, boundary.storage, "test");
    expect(boundary.storage.getItem("bhashayantra-english-draft")).toBe("account A");
    boundary.setScope("a");
    expect(boundary.storage.getItem("bhashayantra-english-draft")).toBe("account A");
  });

  it("keeps device identity stable across accounts but outside enumeration and backups", () => {
    const raw = new MemoryStorage();
    const boundary = createAccountStorage(createSafeStorage(raw));
    boundary.storage.setItem("bhashayantra:installation-id-v1", "synthetic installation");
    boundary.setScope("user-a");
    expect(boundary.storage.getItem("bhashayantra:installation-id-v1")).toBe("synthetic installation");
    expect(boundary.storage.length).toBe(0);
    expect(Object.keys(createUserDataBackup(boundary.storage, "test").entries)).toEqual([]);
    boundary.storage.clear();
    expect(boundary.storage.getItem("bhashayantra:installation-id-v1")).toBe("synthetic installation");
    expect(raw.getItem("bhashayantra:installation-id-v1")).toBeNull();
  });

  it("publishes scope changes once and rejects delimiter/injection scopes", () => {
    const boundary = createAccountStorage(createSafeStorage(new MemoryStorage()));
    const listener = vi.fn();
    const unsubscribe = boundary.subscribe(listener);
    boundary.setScope("a");
    boundary.setScope("a");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(boundary.getScope()).toBe("account:a");
    for (const value of ["", "guest:escape", "../a", "a b", "a".repeat(129)]) {
      expect(() => boundary.setScope(value)).toThrow(/scope/);
    }
    expect(boundary.getScope()).toBe("account:a");
    unsubscribe();
    boundary.setScope(null);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("blocked reads/writes/deletions and quota failures remain usable in memory", () => {
    const backing = new MemoryStorage();
    backing.setItem("draft", "old");
    const safe = createSafeStorage(backing);
    backing.setItem = () => { throw new Error("quota"); };
    safe.setItem("draft", "new");
    expect(safe.getItem("draft")).toBe("new");
    backing.removeItem = () => { throw new Error("blocked"); };
    safe.removeItem("draft");
    expect(safe.getItem("draft")).toBeNull();
    expect(safe.length).toBe(0);
    const blocked = createSafeStorage(null);
    blocked.setItem("draft", "memory");
    expect(blocked.getItem("draft")).toBe("memory");
    expect(blocked.length).toBe(1);
    blocked.clear();
    expect(blocked.getItem("draft")).toBeNull();
    expect(() => initializeBetaDataLifecycle(blocked, "test")).not.toThrow();
  });

  it("successful writes do not shadow cross-tab changes or resurrect deleted sessions", () => {
    const backing = new MemoryStorage();
    const safe = createSafeStorage(backing);
    safe.setItem("session", "first");
    backing.setItem("session", "second");
    expect(safe.getItem("session")).toBe("second");
    backing.removeItem("session");
    expect(safe.getItem("session")).toBeNull();
  });

  it("backup allowlist rejects private namespaces even when shaped like app keys", () => {
    for (const key of ["bhashayantra:auth:token", "bhashayantra:installation-id-v1", "bhashayantra:web:auth:token", "sb-fixture-auth-token"]) {
      expect(isBackupUserDataKey(key)).toBe(false);
      expect(isPrivateStorageKey(key)).toBe(true);
    }
    expect(isBackupUserDataKey("bhashayantra-english-draft")).toBe(true);
    expect(isBackupUserDataKey("bhashayantra-unknown-setting")).toBe(false);
  });
});

describe("global facade and authentication namespace", () => {
  beforeEach(() => { vi.resetModules(); vi.unstubAllGlobals(); });

  it("installs before legacy modules and keeps auth independent of selected account", async () => {
    const localStorage = new MemoryStorage();
    const sessionStorage = new MemoryStorage();
    const fakeWindow = { localStorage, sessionStorage };
    vi.stubGlobal("window", fakeWindow);
    const browser = await import("./browser-storage");
    const auth = await import("./supabase/auth-session-storage");
    browser.initializeBrowserStorage();
    expect(fakeWindow.localStorage).not.toBe(localStorage);
    auth.setRememberSessionPreference(true);
    auth.authSessionStorage.setItem("sb-fixture-auth-token", "synthetic session");
    browser.setAccountStorageScope("user-a");
    expect(auth.authSessionStorage.getItem("sb-fixture-auth-token")).toBe("synthetic session");
    expect(fakeWindow.localStorage.length).toBe(0);
    expect(Object.keys(createUserDataBackup(fakeWindow.localStorage, "test").entries)).toEqual([]);
    auth.setRememberSessionPreference(false);
    auth.authSessionStorage.setItem("sb-fixture-auth-token", "temporary session");
    expect([...localStorage.values.keys()].some(key => key.endsWith("sb-fixture-auth-token"))).toBe(false);
    expect([...sessionStorage.values.keys()].some(key => key.endsWith("sb-fixture-auth-token"))).toBe(true);
    auth.authSessionStorage.removeItem("sb-fixture-auth-token");
    expect(auth.authSessionStorage.getItem("sb-fixture-auth-token")).toBeNull();
  });

  it("recovers when native storage getters themselves are blocked", async () => {
    const fakeWindow = {};
    Object.defineProperty(fakeWindow, "localStorage", { configurable: true, get() { throw new Error("blocked"); } });
    Object.defineProperty(fakeWindow, "sessionStorage", { configurable: true, get() { throw new Error("blocked"); } });
    vi.stubGlobal("window", fakeWindow);
    const browser = await import("./browser-storage");
    const safe = browser.initializeBrowserStorage();
    safe.setItem("bhashayantra-english-draft", "in tab");
    expect(safe.getItem("bhashayantra-english-draft")).toBe("in tab");
    expect(browser.getBrowserStorageWarning()).toMatch(/remain in this tab/);
  });
});
