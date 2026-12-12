import { getAccountStorage, getAccountStorageScope, getBrowserStorageWarning } from "@/data/browser-storage";
import { createPrivatePassage, MAX_PRIVATE_PASSAGES, parsePrivatePassageLibrary, PRIVATE_PASSAGES_STORAGE_KEY, serializePrivatePassageLibrary, updatePrivatePassage, type PrivatePassage, type PrivatePassageDraft } from "@/domain/training/private-passage-library";

export interface PrivatePassageCollection {
  readonly passages: readonly PrivatePassage[];
  readonly persisted: boolean;
  readonly issue: string | null;
}

interface RepositoryOptions {
  readonly now?: () => Date;
  readonly id?: () => string;
  readonly storageWarning?: () => string | null;
  readonly scope?: () => string;
}

/** Sync mutations keep a scoped facade's read/write in the same account turn. */
export class LocalPrivatePassagesRepository {
  private volatile: PrivatePassageCollection | undefined;
  private lastKnown: readonly PrivatePassage[] = Object.freeze([]);
  private storageReadable = true;
  private readonly now: () => Date;
  private readonly id: () => string;
  private readonly storageWarning: () => string | null;
  private readonly scope: () => string;
  private currentScope: string;

  constructor(private readonly storage: Storage = getAccountStorage(), options: RepositoryOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.id = options.id ?? (() => globalThis.crypto?.randomUUID?.() ?? `passage-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    this.storageWarning = options.storageWarning ?? getBrowserStorageWarning;
    this.scope = options.scope ?? getAccountStorageScope;
    this.currentScope = this.scope();
  }

  list(): PrivatePassageCollection {
    if (this.currentScope !== this.scope()) {
      this.currentScope = this.scope(); this.volatile = undefined;
      this.lastKnown = Object.freeze([]); this.storageReadable = true;
    }
    if (this.volatile) return this.volatile;
    try {
      this.lastKnown = parsePrivatePassageLibrary(this.storage.getItem(PRIVATE_PASSAGES_STORAGE_KEY));
      this.storageReadable = true;
      const issue = this.storageWarning();
      return Object.freeze({ passages: this.lastKnown, persisted: issue === null, issue });
    } catch {
      this.storageReadable = false;
      return Object.freeze({ passages: this.lastKnown, persisted: false, issue: "The saved library could not be read. Existing storage is unchanged; keep a recovery backup before repairing it." });
    }
  }

  private write(passages: readonly PrivatePassage[], readable: boolean): PrivatePassageCollection {
    const serialized = serializePrivatePassageLibrary(passages);
    const next = parsePrivatePassageLibrary(serialized);
    if (readable) {
      try {
        this.storage.setItem(PRIVATE_PASSAGES_STORAGE_KEY, serialized);
        if (this.storage.getItem(PRIVATE_PASSAGES_STORAGE_KEY) !== serialized) throw new Error("Storage did not retain the library.");
        const warning = this.storageWarning();
        this.lastKnown = next;
        if (!warning) {
          this.volatile = undefined;
          return Object.freeze({ passages: next, persisted: true, issue: null });
        }
      } catch { /* Keep the explicit save in memory when storage cannot retain it. */ }
    }
    this.volatile = Object.freeze({ passages: next, persisted: false, issue: "Library changes are in this tab only. Browser storage is blocked, full or unreadable; do not close this tab before keeping your text elsewhere." });
    return this.volatile;
  }

  private current() {
    const state = this.list();
    // A malformed/native read failure must not be overwritten by a later save.
    return { state, readable: this.storageReadable };
  }

  create(draft: PrivatePassageDraft): PrivatePassageCollection {
    const { state, readable } = this.current();
    if (state.passages.length >= MAX_PRIVATE_PASSAGES) throw new Error(`Your library is full. Remove a passage before saving more than ${MAX_PRIVATE_PASSAGES}.`);
    const passage = createPrivatePassage(draft, this.id(), this.now());
    if (state.passages.some(item => item.id === passage.id)) throw new Error("A passage with this identity already exists. Try saving again.");
    return this.write([passage, ...state.passages], readable);
  }

  update(id: string, draft: PrivatePassageDraft): PrivatePassageCollection {
    const { state, readable } = this.current();
    const current = state.passages.find(item => item.id === id);
    if (!current) throw new Error("This passage is no longer in your library.");
    const passage = updatePrivatePassage(current, draft, this.now());
    return this.write(state.passages.map(item => item.id === id ? passage : item), readable);
  }

  remove(id: string): PrivatePassageCollection {
    const { state, readable } = this.current();
    if (!state.passages.some(item => item.id === id)) throw new Error("This passage is no longer in your library.");
    return this.write(state.passages.filter(item => item.id !== id), readable);
  }
}
