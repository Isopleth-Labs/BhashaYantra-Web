import { describe, expect, it, vi } from "vitest";
import { createAccountStorage, createSafeStorage } from "@/data/browser-storage";
import { readOfficeProgress, saveOfficeProgress } from "./office-progress";

const entry = {
  taskId: "word-01-office-notice", policyVersion: "office-academy/1", attemptId: "721201be-48c2-4b6b-a1f9-186df38587c6",
  points: 3, maximumPoints: 4, elapsedMs: 42_000,
};

describe("Office progress storage", () => {
  it("blocks promotion of a completed attempt into another account", () => {
    const account = createAccountStorage(createSafeStorage(null));
    account.setScope("one");
    const first = account.getScope();
    expect(saveOfficeProgress(entry, first, account.storage, first)).toBe("session");
    expect(readOfficeProgress(entry.taskId, entry.policyVersion, account.storage)).toEqual(entry);
    account.setScope("two");
    expect(saveOfficeProgress(entry, first, account.storage, account.getScope())).toBe("stale");
    expect(readOfficeProgress(entry.taskId, entry.policyVersion, account.storage)).toBeNull();
    account.setScope("one");
    expect(readOfficeProgress(entry.taskId, "office-academy/2", account.storage)).toBeNull();
  });

  it("returns a visible session status after an unavailable storage write", () => {
    const storage = { getItem: vi.fn(() => null), setItem: vi.fn(() => { throw new Error("quota"); }) };
    expect(saveOfficeProgress(entry, "account:one", storage, "account:one")).toBe("session");
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });
});
