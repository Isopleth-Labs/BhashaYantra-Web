import { describe, expect, it } from "vitest";

import {
  LocalTrainingAttemptsRepository,
  TRAINING_ATTEMPTS_STORAGE_KEY,
} from "@/data/repositories/local-training-attempts-repository";
import type { TrainingAttempt } from "@/domain/training/training-attempt";
import { createAccountStorage, createSafeStorage } from "@/data/browser-storage";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

function attempt(id: string, layoutId: TrainingAttempt["layoutId"]): TrainingAttempt {
  return {
    id,
    kind: "practice",
    layoutId,
    exerciseId: `exercise-${id}`,
    completedAt: `2026-08-03T10:00:0${id}.000Z`,
    elapsedSeconds: 60,
    accuracy: 95,
    wpm: 30,
    kdph: 9000,
    correctCharacters: 20,
    expectedCharacters: 21,
    typedCharacters: 21,
    missingCharacters: 0,
    extraCharacters: 0,
    substitutedCharacters: 1,
    backspaceCount: 2,
    weakKeys: [],
  };
}

describe("local training attempts repository", () => {
  it("reports only the current write outcome while preserving a failed write in its account tab", async () => {
    const backing = new MemoryStorage();
    const put = backing.setItem.bind(backing);
    const accounts = createAccountStorage(createSafeStorage(backing));
    const repository = new LocalTrainingAttemptsRepository(accounts.storage);
    accounts.setScope("account-a");
    backing.setItem = (key, value) => {
      if (key.endsWith(TRAINING_ATTEMPTS_STORAGE_KEY)) throw new Error("quota");
      put(key, value);
    };

    await expect(repository.save(attempt("1", "english-qwerty"))).resolves.toEqual({ persisted: false });
    expect((await repository.list()).map(item => item.id)).toEqual(["1"]);
    const reopened = createAccountStorage(createSafeStorage(backing));
    reopened.setScope("account-a");
    expect(await new LocalTrainingAttemptsRepository(reopened.storage).list()).toEqual([]);

    accounts.setScope("account-b");
    backing.setItem = put;
    await expect(repository.save(attempt("2", "english-qwerty"))).resolves.toEqual({ persisted: true });
    expect((await repository.list()).map(item => item.id)).toEqual(["2"]);
    reopened.setScope("account-b");
    expect((await new LocalTrainingAttemptsRepository(reopened.storage).list()).map(item => item.id)).toEqual(["2"]);
  });

  it("commits save/clear before a later account switch, without crossing scopes", async () => {
    const accounts = createAccountStorage(new MemoryStorage());
    const repository = new LocalTrainingAttemptsRepository(accounts.storage);
    accounts.setScope("account-a");
    const saving = repository.save(attempt("1", "english-qwerty"));
    accounts.setScope("account-b");
    await saving;
    expect(await repository.list()).toEqual([]);
    accounts.setScope("account-a");
    expect((await repository.list()).map(item => item.id)).toEqual(["1"]);
    const clearing = repository.clear("english-qwerty");
    accounts.setScope("account-b");
    await clearing;
    expect(await repository.list()).toEqual([]);
    accounts.setScope("account-a");
    expect(await repository.list()).toEqual([]);
  });
  it("saves newest first and clears only the requested layout", async () => {
    const storage = new MemoryStorage();
    const repository = new LocalTrainingAttemptsRepository(storage);
    await repository.save(attempt("1", "bhashayantra-smart"));
    await repository.save(attempt("2", "english-qwerty"));

    expect((await repository.list()).map((item) => item.id)).toEqual(["2", "1"]);
    expect((await repository.list())[0]?.backspaceCount).toBe(2);
    await repository.clear("bhashayantra-smart");
    expect((await repository.list()).map((item) => item.id)).toEqual(["2"]);
  });

  it("clears one attempt kind without deleting the other kind", async () => {
    const storage = new MemoryStorage();
    const repository = new LocalTrainingAttemptsRepository(storage);
    await repository.save(attempt("1", "bhashayantra-smart"));
    await repository.save({ ...attempt("2", "bhashayantra-smart"), kind: "test" });

    await repository.clear("bhashayantra-smart", "test");
    expect((await repository.list()).map((item) => item.id)).toEqual(["1"]);
  });

  it("ignores malformed stored values", async () => {
    const storage = new MemoryStorage();
    storage.setItem(TRAINING_ATTEMPTS_STORAGE_KEY, JSON.stringify([{ id: "bad" }]));
    const repository = new LocalTrainingAttemptsRepository(storage);
    expect(await repository.list()).toEqual([]);
  });
});
