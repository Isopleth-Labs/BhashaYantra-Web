import { describe, expect, it } from "vitest";

import {
  createUserDataBackup,
  initializeBetaDataLifecycle,
  restoreUserDataBackup,
} from "@/application/beta-data-lifecycle";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe("beta data lifecycle", () => {
  it("keeps the original install version while recording upgrades", () => {
    const storage = new MemoryStorage();
    expect(initializeBetaDataLifecycle(storage, "0.2.0-beta.1").firstInstalledVersion).toBe("0.2.0-beta.1");
    const upgraded = initializeBetaDataLifecycle(storage, "0.2.0-beta.2");
    expect(upgraded.firstInstalledVersion).toBe("0.2.0-beta.1");
    expect(upgraded.lastSeenVersion).toBe("0.2.0-beta.2");
  });

  it("exports and restores only BhashaYantra user data", () => {
    const storage = new MemoryStorage();
    storage.setItem("bhashayantra-classic-draft", "saved Hindi draft");
    storage.setItem("external-token", "must-not-export");
    initializeBetaDataLifecycle(storage, "0.2.0-beta.1");
    const serialized = JSON.stringify(createUserDataBackup(storage, "0.2.0-beta.1"));
    storage.setItem("bhashayantra-classic-draft", "changed");
    storage.setItem("bhashayantra-theme", "remove-me");
    storage.setItem("bhashayantra-new-setting", "unrecognized data stays untouched");
    expect(restoreUserDataBackup(serialized, storage, "0.2.0-beta.1")).toBe(1);
    expect(storage.getItem("bhashayantra-classic-draft")).toBe("saved Hindi draft");
    expect(storage.getItem("bhashayantra-theme")).toBeNull();
    expect(storage.getItem("bhashayantra-new-setting")).toBe("unrecognized data stays untouched");
    expect(storage.getItem("external-token")).toBe("must-not-export");
  });

  it("rejects backup entries outside the product namespace", () => {
    const storage = new MemoryStorage();
    const backup = createUserDataBackup(storage, "0.2.0-beta.1");
    const unsafe = JSON.stringify({ ...backup, entries: { "supabase.auth.token": "secret" } });
    expect(() => restoreUserDataBackup(unsafe, storage, "0.2.0-beta.1")).toThrow(/unsafe/i);
  });

  it("does not rewrite a manifest created by a newer data schema", () => {
    const storage = new MemoryStorage();
    const newerManifest = JSON.stringify({ schemaVersion: 2, firstInstalledVersion: "0.3.0-beta.1", lastSeenVersion: "0.3.0-beta.1", lastSuccessfulBootAt: new Date().toISOString() });
    storage.setItem("bhashayantra:system:data-manifest:v1", newerManifest);
    expect(initializeBetaDataLifecycle(storage, "0.2.0-beta.1").status).toBe("newer-schema");
    expect(storage.getItem("bhashayantra:system:data-manifest:v1")).toBe(newerManifest);
  });

  it("never exports auth, device identity, arbitrary namespaced data or provider credentials", () => {
    const storage = new MemoryStorage();
    const forbidden = [
      "bhashayantra:installation-id-v1", "bhashayantra:auth:remember-session", "bhashayantra:auth:token",
      "bhashayantra:web:auth:session", "bhashayantra:web:device:installation-id-v1", "sb-fixture-auth-token",
      "bhashayantra.credentials.v1", "bhashayantra.translation-provider.v1", "bhashayantra-new-setting",
    ];
    for (const key of forbidden) storage.setItem(key, "synthetic private fixture");
    storage.setItem("bhashayantra-english-draft", "user-selected draft");
    const backup = createUserDataBackup(storage, "test");
    expect(Object.keys(backup.entries)).toEqual(["bhashayantra-english-draft"]);
    expect(JSON.stringify(backup)).not.toContain("synthetic private fixture");
  });

  it("rejects imported auth/device entries before changing any current user data", () => {
    const storage = new MemoryStorage();
    storage.setItem("bhashayantra-english-draft", "preserve current draft");
    const backup = createUserDataBackup(storage, "test");
    for (const key of ["bhashayantra:installation-id-v1", "bhashayantra:auth:token", "sb-fixture-auth-token", "bhashayantra-new-setting"]) {
      const unsafe = JSON.stringify({ ...backup, entries: { "bhashayantra-english-draft": "overwrite", [key]: "synthetic fixture" } });
      expect(() => restoreUserDataBackup(unsafe, storage, "test")).toThrow(/unsafe/i);
      expect(storage.getItem("bhashayantra-english-draft")).toBe("preserve current draft");
      expect(storage.getItem(key)).toBeNull();
    }
  });

  it("rejects unsupported JSON shapes and versions", () => {
    const storage = new MemoryStorage();
    const backup = createUserDataBackup(storage, "test");
    for (const value of [[], null, { ...backup, entries: [] }, { ...backup, formatVersion: 2 }, { ...backup, dataSchemaVersion: 2 }]) {
      expect(() => restoreUserDataBackup(JSON.stringify(value), storage, "test")).toThrow();
    }
  });

  it("includes only the six supported curriculum position keys", () => {
    const storage = new MemoryStorage();
    storage.setItem("bhashayantra:training:position-v1:english-qwerty-complete-course-v1", "position");
    storage.setItem("bhashayantra:training:position-v1:arbitrary-secret", "excluded");
    expect(Object.keys(createUserDataBackup(storage, "test").entries))
      .toEqual(["bhashayantra:training:position-v1:english-qwerty-complete-course-v1"]);
  });
});
