import { getRawBrowserStorage } from "../browser-storage";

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

/**
 * Supabase's auth client expects a Storage-compatible adapter. Sessions selected
 * as remembered live in localStorage; session-only sign-ins live in
 * sessionStorage. Passwords and OTPs are never stored by this adapter. Its
 * reserved raw namespace is independent of account-scoped workspace storage.
 */
export const authSessionStorage = {
  hasRememberedSession(key: string) {
    return browserStorage("local").getItem(authKey(key)) !== null;
  },
  getItem(key: string) {
    return browserStorage("local").getItem(authKey(key))
      ?? browserStorage("session").getItem(authKey(key))
      ?? null;
  },
  setItem(key: string, value: string, remember = shouldRememberSession()) {
    const persistent = browserStorage("local");
    const temporary = browserStorage("session");
    if (remember) {
      persistent.setItem(authKey(key), value);
      temporary.removeItem(authKey(key));
      return;
    }
    temporary.setItem(authKey(key), value);
    persistent.removeItem(authKey(key));
  },
  removeItem(key: string) {
    browserStorage("local").removeItem(authKey(key));
    browserStorage("session").removeItem(authKey(key));
  },
};
