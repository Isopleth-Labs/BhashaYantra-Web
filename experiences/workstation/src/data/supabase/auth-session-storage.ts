import { getRawBrowserStorage, isStorageWritePending } from "../browser-storage";

const REMEMBER_SESSION_KEY = "bhashayantra:web:auth:remember-session";
export const authKey = (key: string) => `bhashayantra:web:auth:${key}`;

function browserStorage(kind: "local" | "session") {
  return getRawBrowserStorage(kind);
}

export function shouldRememberSession() {
  const savedPreference = browserStorage("local")?.getItem(REMEMBER_SESSION_KEY);
  return savedPreference !== "false";
}

export function setRememberSessionPreference(remember: boolean) {
  browserStorage("local")?.setItem(REMEMBER_SESSION_KEY, String(remember));
}

// Only a generated grant identifier may enter a retirement marker. Sessions
// from before this format have no ID. Every new sign-in gets a fresh UUID.
export function retirementId(raw: string) {
  try {
    const id: unknown = JSON.parse(raw)?.workstationGrantId;
    if (typeof id === "string" && /^(?:[0-9a-f-]{36}|legacy:[0-9a-f]{64})$/u.test(id)) return id;
  } catch { /* Unreadable credentials cannot supply a trusted identifier. */ }
  return "legacy";
}

// Independent grants must never compete for a shared cancellation marker.
export const retirementKey = (slot: string, id: string) => slot + ":retired:" + id;

function readSlot(kind: "local" | "session", key: string) {
  const store = browserStorage(kind);
  const slot = authKey(key);
  const raw = store.getItem(slot);
  if (!raw) return null;
  const id = retirementId(raw);
  return store.getItem(slot + ":retired") === id || store.getItem(retirementKey(slot, id)) === id ? null : raw;
}

// A failed deletion can leave a valid credential available on reload. An
// independent marker can block reuse, but cannot prove physical erasure.
export function eraseAuthItem(store: ReturnType<typeof getRawBrowserStorage>, key: string) {
  const slot = authKey(key);
  const raw = store.getItem(slot);
  if (!raw || isStorageWritePending(store, slot)) {
    store.removeItem(slot);
    return true;
  }
  if (store.tryRemoveItem(slot) || store.tryPersistItem(slot, "")) {
    store.tryRemoveItem(retirementKey(slot, retirementId(raw)));
    return true;
  }
  store.setItem(slot + ":retired", retirementId(raw));
  return false;
}

/**
 * Supabase's auth client expects a Storage-compatible adapter. Sessions selected
 * as remembered live in localStorage; session-only sign-ins live in
 * sessionStorage. Passwords and OTPs are never stored by this adapter. Its
 * reserved raw namespace is independent of account-scoped workspace storage.
 */
export const authSessionStorage = {
  hasRememberedSession(key: string) {
    return readSlot("local", key) !== null;
  },
  getItem(key: string) {
    return readSlot("local", key) ?? readSlot("session", key);
  },
  setItem(key: string, value: string, remember = shouldRememberSession()) {
    const persistent = browserStorage("local");
    const temporary = browserStorage("session");
    const target = remember ? persistent : temporary;
    const slot = authKey(key);
    target.setItem(slot, value);
    // The loopback QA SDK has no grant IDs. Only a durable replacement can
    // retire its generic marker without uncovering the old value on reload.
    if (!isStorageWritePending(target, slot) && target.getItem(slot + ":retired") === "legacy") {
      target.removeItem(slot + ":retired");
    }
    (remember ? temporary : persistent).removeItem(slot);
  },
  removeItem(key: string) {
    eraseAuthItem(browserStorage("local"), key);
    eraseAuthItem(browserStorage("session"), key);
  },
};
