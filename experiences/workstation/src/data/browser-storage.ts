/** Browser-only storage boundary. Authentication and device identity never join user-data backups. */
const DATA_PREFIX = "bhashayantra:web:data:";
const DEVICE_KEY = "bhashayantra:installation-id-v1";
const DEVICE_STORAGE_KEY = "bhashayantra:web:device:installation-id-v1";
const MANIFEST_KEY = "bhashayantra:system:data-manifest:v1";
export const EXAM_AUTO_SCROLL_KEY = "bhashayantra:exam:auto-scroll-v1";
export const EXAM_CONFIRM_SUBMIT_KEY = "bhashayantra:exam:confirm-submit-v1";

export function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    if (value === "true" || value === "false") return value === "true";
  } catch { /* A browser can disable access to local storage. */ }
  return fallback;
}

const BACKUP_KEYS = new Set([
  "bhashayantra-theme", "bhashayantra-interface-language", "bhashayantra-typing-mode",
  "bhashayantra-typing-language", "bhashayantra-typing-layout", "bhashayantra-display-font", "bhashayantra-output-mode",
  "bhashayantra-smart-draft", "bhashayantra-classic-draft", "bhashayantra-typing-draft", "bhashayantra-inscript-draft",
  "bhashayantra-remington-gail-draft", "bhashayantra-remington-cbi-draft", "bhashayantra-english-draft",
  "bhashayantra-custom-shortcuts", "bhashayantra-custom-mappings", "bhashayantra:user-preferences:v1",
  "bhashayantra:training-attempts:v1", "bhashayantra:stenography-attempts-v2",
  "bhashayantra:private-passages:v1",
  "bhashayantra:account:student-v1", "bhashayantra:account:institute-v1", "bhashayantra:account:role-v1",
  "bhashayantra:training:font-size", "bhashayantra:training:keyboard-v2", "bhashayantra:training:sound-v3",
  EXAM_AUTO_SCROLL_KEY, EXAM_CONFIRM_SUBMIT_KEY, "bhashayantra:exam:sound-v2",
  "bhashayantra:steno:countdown-v1", "bhashayantra:steno:mode-v1", "bhashayantra:steno:voice-v1",
  "bhashayantra:privacy:crash-v1", "bhashayantra:direct:start-v1",
  ...["bhashayantra-smart", "classic-hindi", "inscript", "remington-gail", "remington-cbi", "english-qwerty"]
    .map(layout => `bhashayantra:training:position-v1:${layout}-complete-course-v1`),
]);

export function isBackupUserDataKey(key: string) {
  return BACKUP_KEYS.has(key);
}

export function isPrivateStorageKey(key: string) {
  return key === DEVICE_KEY || key === DEVICE_STORAGE_KEY || /^sb-/u.test(key)
    || /^bhashayantra(?::|[.-])(?:web:)?(?:auth|credentials?|device|installation|session|tokens?)(?::|[.-]|$)/iu.test(key);
}

let warning: string | null = null;
const warningListeners = new Set<() => void>();
function storageUnavailable() {
  if (warning) return;
  warning = "Browser storage is unavailable or full. Changes remain in this tab and may be lost when it closes.";
  for (const listener of warningListeners) listener();
}
export function getBrowserStorageWarning() { return warning; }
export function subscribeStorageWarning(listener: () => void) { warningListeners.add(listener); return () => { warningListeners.delete(listener); }; }

const pendingStorageChanges = new WeakMap<Storage, (key: string) => boolean>();

export function isStorageWritePending(storage: Storage, key: string): boolean {
  return pendingStorageChanges.get(storage)?.(key) ?? false;
}

type SafeStorage = Storage & {
  tryPersistItem(key: string, value: string): boolean;
  tryRemoveItem(key: string): boolean;
};

/** Failed writes shadow older persisted values; failed deletion stays deleted for this tab. */
export function createSafeStorage(backing: Storage | null): SafeStorage {
  const changed = new Map<string, string | null>();
  function keys() {
    const result = new Set<string>();
    try {
      if (backing) for (let index = 0; index < backing.length; index += 1) {
        const key = backing.key(index);
        if (key !== null) result.add(key);
      }
    } catch { storageUnavailable(); }
    for (const [key, value] of changed) {
      if (value === null) result.delete(key);
      else result.add(key);
    }
    return [...result];
  }
  const storage: SafeStorage = {
    get length() { return keys().length; },
    key(index) { return Number.isInteger(index) && index >= 0 ? keys()[index] ?? null : null; },
    getItem(key) {
      if (changed.has(key)) return changed.get(key) ?? null;
      try { return backing?.getItem(key) ?? null; } catch { storageUnavailable(); return null; }
    },
    setItem(key, value) {
      changed.set(String(key), String(value));
      storage.tryPersistItem(key, value);
    },
    // Cross-tab state must never acquire a document-only fallback on failure.
    tryPersistItem(key, value) {
      try {
        if (backing) {
          backing.setItem(String(key), String(value));
          changed.delete(String(key));
          return true;
        }
      } catch { /* Quota or access denied. */ }
      storageUnavailable();
      return false;
    },
    removeItem(key) {
      changed.set(String(key), null);
      try { if (backing) { backing.removeItem(String(key)); changed.delete(String(key)); } } catch { storageUnavailable(); }
    },
    tryRemoveItem(key) {
      try {
        if (!backing) return false;
        if (backing.getItem(key) !== null) {
          backing.removeItem(key);
          if (backing.getItem(key) !== null) return false;
        }
        changed.delete(String(key));
        return true;
      } catch { storageUnavailable(); return false; }
    },
    clear() { for (const key of keys()) this.removeItem(key); },
  };
  pendingStorageChanges.set(storage, key => changed.has(key));
  return storage;
}

export function createAccountStorage(backing: Storage) {
  let scope = "guest";
  const listeners = new Set<() => void>();
  const prefix = () => `${DATA_PREFIX}${scope}:`;
  const storageKey = (key: string) => key === DEVICE_KEY ? DEVICE_STORAGE_KEY : `${prefix()}${key}`;
  function userKeys() {
    const keys: string[] = [];
    for (let index = 0; index < backing.length; index += 1) {
      const key = backing.key(index);
      if (key?.startsWith(prefix())) keys.push(key.slice(prefix().length));
    }
    return keys;
  }
  const storage: Storage = {
    get length() { return userKeys().length; },
    key(index) { return Number.isInteger(index) && index >= 0 ? userKeys()[index] ?? null : null; },
    getItem(key) { return backing.getItem(storageKey(String(key))); },
    setItem(key, value) { backing.setItem(storageKey(String(key)), String(value)); },
    removeItem(key) { backing.removeItem(storageKey(String(key))); },
    clear() { for (const key of userKeys()) this.removeItem(key); },
  };
  pendingStorageChanges.set(storage, key => isStorageWritePending(backing, storageKey(key)));
  return {
    storage,
    getScope: () => scope,
    setScope(userId: string | null) {
      if (userId !== null && !/^[a-zA-Z0-9_-]{1,128}$/u.test(userId)) throw new Error("Invalid account storage scope.");
      const next = userId === null ? "guest" : `account:${userId}`;
      if (next === scope) return;
      scope = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

let captured = false;
let local = createSafeStorage(null);
let session = createSafeStorage(null);
let accounts = createAccountStorage(local);
let installed = false;

function captureStorage() {
  if (captured) return;
  captured = true;
  let rawLocal: Storage | null = null;
  let rawSession: Storage | null = null;
  try { if (typeof window !== "undefined") rawLocal = window.localStorage; } catch { storageUnavailable(); }
  try { if (typeof window !== "undefined") rawSession = window.sessionStorage; } catch { storageUnavailable(); }
  local = createSafeStorage(rawLocal);
  session = createSafeStorage(rawSession);
  accounts = createAccountStorage(local);
}

/** Call before dynamically importing the workstation and before its data lifecycle boots. */
export function initializeBrowserStorage() {
  captureStorage();
  if (!installed && typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", { configurable: true, value: accounts.storage });
    installed = true;
  }
  return accounts.storage;
}

export function getRawBrowserStorage(kind: "local" | "session") {
  captureStorage();
  return kind === "local" ? local : session;
}

export function getAccountStorage() { captureStorage(); return accounts.storage; }
export function getAccountStorageScope() { captureStorage(); return accounts.getScope(); }
export function setAccountStorageScope(userId: string | null) { captureStorage(); accounts.setScope(userId); }
export function subscribeStorageScope(listener: () => void) { captureStorage(); return accounts.subscribe(listener); }
export function isManifestStorageKey(key: string) { return key === MANIFEST_KEY; }
