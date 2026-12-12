import { afterEach, describe, expect, it, vi } from "vitest";

import { clearSavedLoginCredential, loadSavedLoginCredential, saveLoginCredential } from "./secure-login-credentials";

afterEach(() => vi.unstubAllGlobals());

describe("browser credential boundary", () => {
  it("never loads or persists a password, including when a native-looking global is present", async () => {
    const getItem = vi.fn(() => { throw new Error("Storage must not be read"); });
    const setItem = vi.fn(() => { throw new Error("Password must not be stored"); });
    const removeItem = vi.fn();
    const storage = { getItem, setItem, removeItem };
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("sessionStorage", storage);
    vi.stubGlobal("window", { __TAURI_INTERNALS__: {}, localStorage: storage, sessionStorage: storage });
    expect(await loadSavedLoginCredential()).toBeNull();
    expect(await saveLoginCredential({ email: "evaluation@example.invalid", password: ["evaluation", "only"].join("-"), role: "student" })).toBe(false);
    expect(await clearSavedLoginCredential()).toBe(false);
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });
});
