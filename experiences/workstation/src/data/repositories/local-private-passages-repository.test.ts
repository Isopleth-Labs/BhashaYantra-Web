import { describe, expect, it } from "vitest";
import { createAccountStorage, createSafeStorage, getBrowserStorageWarning } from "@/data/browser-storage";
import { MAX_PRIVATE_PASSAGES, PRIVATE_PASSAGES_STORAGE_KEY } from "@/domain/training/private-passage-library";
import { LocalPrivatePassagesRepository } from "./local-private-passages-repository";

class MemoryStorage implements Storage {
  readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}
const draft = { title: "Personal study", text: "A private local passage.", layoutId: "english-qwerty" as const };
const now = () => new Date("2026-11-05T10:00:00.000Z");
const options = { now, storageWarning: () => null };

describe("explicit local passage persistence", () => {
  it("starts empty and stores only an explicit validated create/update/remove", () => {
    const storage = new MemoryStorage();
    const repository = new LocalPrivatePassagesRepository(storage, { ...options, id: () => "first" });
    expect(repository.list().passages).toEqual([]);
    expect(storage.length).toBe(0);
    expect(repository.create(draft)).toMatchObject({ persisted: true, issue: null });
    expect(repository.list().passages[0]).toMatchObject({ id: "first", title: draft.title });
    repository.update("first", { ...draft, title: "Reopened and edited", text: "Updated text." });
    expect(new LocalPrivatePassagesRepository(storage, options).list().passages[0].text).toBe("Updated text.");
    repository.remove("first");
    expect(repository.list().passages).toEqual([]);
    expect([...storage.values.keys()]).toEqual([PRIVATE_PASSAGES_STORAGE_KEY]);
  });

  it("bounds the whole account library and rejects unknown-record mutation", () => {
    let next = 0;
    const repository = new LocalPrivatePassagesRepository(new MemoryStorage(), { ...options, id: () => `p-${next++}` });
    for (let i = 0; i < MAX_PRIVATE_PASSAGES; i++) repository.create(draft);
    expect(() => repository.create(draft)).toThrow(/full/);
    expect(repository.list().passages).toHaveLength(MAX_PRIVATE_PASSAGES);
    expect(() => repository.update("missing", draft)).toThrow();
    expect(() => repository.remove("missing")).toThrow();
  });

  it("keeps malformed existing storage untouched and retains a new draft only in memory", () => {
    const storage = new MemoryStorage();
    storage.setItem(PRIVATE_PASSAGES_STORAGE_KEY, "broken old library");
    const repository = new LocalPrivatePassagesRepository(storage, { ...options, id: () => "in-memory" });
    expect(repository.list()).toMatchObject({ persisted: false, passages: [] });
    const result = repository.create(draft);
    expect(result.persisted).toBe(false);
    expect(result.issue).toMatch(/this tab only/);
    expect(result.passages[0].text).toBe(draft.text);
    expect(storage.getItem(PRIVATE_PASSAGES_STORAGE_KEY)).toBe("broken old library");
    expect(repository.list().passages[0].text).toBe(draft.text);
  });

  it("retains edits on quota failures without announcing durable success", () => {
    const storage = new MemoryStorage();
    storage.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
    const repository = new LocalPrivatePassagesRepository(storage, { ...options, id: () => "memory-only" });
    expect(repository.create(draft).persisted).toBe(false);
    const updated = repository.update("memory-only", { ...draft, text: "Keep this in memory." });
    expect(updated).toMatchObject({ persisted: false });
    expect(repository.list().passages[0].text).toBe("Keep this in memory.");
    expect(storage.getItem(PRIVATE_PASSAGES_STORAGE_KEY)).toBeNull();
  });

  it("recognizes the safe facade warning even when setItem does not throw", () => {
    const backing = new MemoryStorage();
    backing.setItem = () => { throw new Error("blocked"); };
    const safe = createSafeStorage(backing);
    const repository = new LocalPrivatePassagesRepository(safe, { now, id: () => "shadow", storageWarning: getBrowserStorageWarning });
    const result = repository.create(draft);
    expect(result.passages[0].text).toBe(draft.text);
    expect(result.persisted).toBe(false);
    expect(result.issue).toMatch(/this tab only/);
    expect(backing.getItem(PRIVATE_PASSAGES_STORAGE_KEY)).toBeNull();
  });

  it("replaces the volatile cache when storage becomes writable and a save succeeds", () => {
    const storage = new MemoryStorage();
    const persist = storage.setItem.bind(storage);
    let blocked = true;
    storage.setItem = (key, value) => { if (blocked) throw new Error("full"); persist(key, value); };
    const repository = new LocalPrivatePassagesRepository(storage, { ...options, id: () => "recoverable" });
    expect(repository.create(draft).persisted).toBe(false);
    blocked = false;
    expect(repository.update("recoverable", { ...draft, text: "Recovered durable text." }).persisted).toBe(true);
    expect(repository.list()).toMatchObject({ persisted: true, issue: null });
    expect(repository.list().passages[0].text).toBe("Recovered durable text.");
    repository.remove("recoverable");
    expect(repository.list().passages).toEqual([]);
  });

  it("does not overwrite a library when reading storage is blocked", () => {
    const storage = new MemoryStorage();
    let writes = 0;
    storage.getItem = () => { throw new Error("blocked"); };
    storage.setItem = () => { writes++; };
    const repository = new LocalPrivatePassagesRepository(storage, { ...options, id: () => "blocked" });
    expect(repository.create(draft).persisted).toBe(false);
    expect(writes).toBe(0);
  });

  it("isolates records and clears volatile caches when the selected account changes", () => {
    const raw = new MemoryStorage();
    const boundary = createAccountStorage(createSafeStorage(raw));
    let next = 0;
    const repository = new LocalPrivatePassagesRepository(boundary.storage, { ...options, id: () => `p-${next++}`, scope: boundary.getScope });
    repository.create({ ...draft, title: "Guest" });
    boundary.setScope("a");
    expect(repository.list().passages).toEqual([]);
    repository.create({ ...draft, title: "Account A" });
    boundary.setScope("b");
    expect(repository.list().passages).toEqual([]);
    boundary.setScope("a");
    expect(repository.list().passages.map(p => p.title)).toEqual(["Account A"]);
    boundary.setScope(null);
    expect(repository.list().passages.map(p => p.title)).toEqual(["Guest"]);
  });

  it("never carries an unpersisted private cache into another account", () => {
    const raw = new MemoryStorage();
    raw.setItem = () => { throw new Error("full"); };
    const boundary = createAccountStorage(raw);
    const repository = new LocalPrivatePassagesRepository(boundary.storage, { ...options, id: () => "guest-draft", scope: boundary.getScope });
    expect(repository.create(draft).passages).toHaveLength(1);
    boundary.setScope("other");
    expect(repository.list().passages).toEqual([]);
  });
});
