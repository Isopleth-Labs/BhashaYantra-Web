import { AuthRefreshDiscardedError, AuthRetryableFetchError, createClient, isAuthSessionMissingError, type Session, type SupabaseClient } from "@supabase/supabase-js";

import { authKey, authSessionStorage, eraseAuthItem, retirementId, retirementKey, setRememberSessionPreference } from "@/data/supabase/auth-session-storage";
import { getRawBrowserStorage, isStorageWritePending } from "@/data/browser-storage";
import { isLocalMigrationPreview } from "@/application/browser-mode";
import { validatePublicSupabaseConfig } from "@/domain/accounts/public-cloud-config";
export { validatePublicSupabaseConfig } from "@/domain/accounts/public-cloud-config";

const publicConfig = isLocalMigrationPreview() ? null : validatePublicSupabaseConfig(
  import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);
export const supabaseUrl = publicConfig?.url;
export const supabasePublishableKey = publicConfig?.publishableKey;
export const isSupabaseConfigured = publicConfig !== null;

// Match the SDK's existing project-scoped key so previously remembered
// sessions still resolve and logout can clear the same namespace.
const workstationStorageKey = publicConfig
  ? `sb-${new URL(publicConfig.url).hostname.split(".")[0]}-auth-token`
  : null;

// Serialize just the synchronous storage commit, never network or CAPTCHA work.
// The shared revision also catches a logout that leaves an already-empty slot.
const revisionKey = "bhashayantra:web:auth:revision:" + workstationStorageKey;
const logoutRevisionPrefix = "logout:";
// Per document only. A private sign-in can finish before an earlier shared
// logout event reaches this tab. Other tabs still need that event.
let privatePublication: { revision: string | null; grantId: string } | undefined;
function commit(write: () => "session" | "logout" | false, afterWrite?: () => void) {
  const update = () => {
    const revision = write();
    if (revision) {
      const local = getRawBrowserStorage("local");
      const marker = (revision === "logout" ? logoutRevisionPrefix : "") + crypto.randomUUID();
      // If publication fails, the shared deletion must still notify peers.
      if (!local.tryPersistItem(revisionKey, marker) && revision === "logout") local.removeItem(revisionKey);
      if (revision === "logout" && workstationStorageKey) {
        const slot = authKey(workstationStorageKey);
        const raw = local.getItem(slot);
        if (raw && isStorageWritePending(local, slot + ":retired") && !authSessionStorage.hasRememberedSession(workstationStorageKey)) {
          void signalRetirement(raw);
        }
      }
    }
    afterWrite?.();
  };
  if (globalThis.navigator?.locks) return navigator.locks.request(revisionKey, update);
  return update();
}

export function captureSessionRevision() {
  const revision = getRawBrowserStorage("local").getItem(revisionKey);
  const previous = workstationStorageKey && authSessionStorage.getItem(workstationStorageKey);
  return () => revision === getRawBrowserStorage("local").getItem(revisionKey)
    && previous === (workstationStorageKey && authSessionStorage.getItem(workstationStorageKey));
}

// A peer's private session is independent. Invalidate the SDK operation when
// a remembered session takes over or this tab's private slot changes.
function captureSdkOwnership() {
  const key = workstationStorageKey;
  const stored = key && authSessionStorage.getItem(key);
  if (!key || !stored || authSessionStorage.hasRememberedSession(key)) return captureSessionRevision();
  return () => !authSessionStorage.hasRememberedSession(key) && authSessionStorage.getItem(key) === stored;
}

// A token-bearing SDK event can originate on another tab's channel. It
// cannot select the displayed account independently of this tab's storage.
export function isStoredSession(session: Pick<Session, "access_token">) {
  const raw = workstationStorageKey && authSessionStorage.getItem(workstationStorageKey);
  if (!raw || !session.access_token) return false;
  try {
    return JSON.parse(raw)?.access_token === session.access_token;
  } catch {
    return false;
  }
}

type Ownership = () => boolean;
type SessionRead = { stored: string | null; current: Ownership };
let mainOperation: { current: Ownership; read?: SessionRead } | undefined;
let sdkLogout: Ownership | undefined;

// SIGNED_OUT has no token and the SDK also relays peer broadcasts. Only a
// local removal can authorize this path; shared removals have a storage notice.
export function consumeLocalSdkLogout() {
  const current = sdkLogout;
  sdkLogout = undefined;
  return current?.() ? current : undefined;
}

function readMainStorage(key: string) {
  const stored = authSessionStorage.getItem(key);
  if (mainOperation && key === workstationStorageKey) {
    mainOperation.read = { stored, current: captureSdkOwnership() };
  }
  return stored;
}

function mainFetch(input: RequestInfo | URL, init?: RequestInit) {
  // The SDK drains queued calls under one custom lock callback. Each refresh
  // reads its slot before sending the request, even when the lock is reused.
  if (mainOperation && String(input) === supabaseUrl + "/auth/v1/token?grant_type=refresh_token") {
    const read = mainOperation.read;
    const token = typeof init?.body === "string" && JSON.parse(init.body)?.refresh_token;
    if (!read?.stored || !token || JSON.parse(read.stored)?.refresh_token !== token || !read.current()) {
      // The SDK retries thrown fetch errors. Return a terminal response and
      // fence its non-retryable error cleanup away from the replacement.
      mainOperation.current = () => false;
      return Promise.resolve(Response.json({ message: "Refresh superseded by a session change" }, { status: 409 }));
    }
    mainOperation.current = read.current;
  }
  return fetch(input, init);
}
async function mainAuthOperation<R>(_name: string, _timeout: number, run: () => Promise<R>) {
  const operation = { current: captureSdkOwnership() };
  mainOperation = operation;
  try {
    return await run();
  } finally {
    // The SDK can hand its lock to another callback before this one unwinds.
    if (mainOperation === operation) mainOperation = undefined;
  }
}

// Decide under the lock, before removal. An empty slot still needs a
// shared fence against pending sign-ins, but a private grant does not.
function isTabOnly(key: string) {
  return !authSessionStorage.hasRememberedSession(key) && authSessionStorage.getItem(key) !== null;
}

async function writeMainStorage(key: string, write: () => void, saving: boolean) {
  const operation = mainOperation;
  await commit(() => {
    if (!operation?.current()) {
      // The SDK treats a retryable save error as a failed refresh without
      // running its permanent-error cleanup or emitting TOKEN_REFRESHED.
      if (saving) throw new AuthRetryableFetchError("Refresh superseded by a session change", 409);
      throw new AuthRefreshDiscardedError();
    }
    const shared = key === workstationStorageKey && !isTabOnly(key);
    write();
    return shared ? saving ? "session" : "logout" : false;
  }, () => {
    // SDK cleanup removes the session and its metadata in separate steps.
    if (operation) operation.current = captureSdkOwnership();
    if (key === workstationStorageKey && !saving) sdkLogout = captureSessionRevision();
  });
}

// This ID tracks the SDK-verified publication and its guarded refreshes,
// independent of the account ID. Legacy sessions derive an ID from the
// exact stored grant so logout and the first refresh can agree on it.
function readStoredGrantId(stored: string | null) {
  const id = stored && retirementId(stored);
  return id && id !== "legacy" ? id : null;
}

async function grantId(stored: string | null) {
  if (!stored) return null;
  const existing = readStoredGrantId(stored);
  if (existing) return existing;
  if (!crypto.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stored));
  return "legacy:" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Prepare legacy grant identity outside the lock. Both logout slots use the
// same comparison so rotation is never mistaken for a separate sign-in.
async function matchGrant(snapshot: string | null) {
  const id = await grantId(snapshot);
  return (stored: string | null) => stored === snapshot || (id !== null && readStoredGrantId(stored) === id);
}

// getSession can refresh a near-expiry grant while establishing the OTP
// baseline. Only a rotation in the same slot can carry its identity through.
export function captureOtpBaseline() {
  const key = workstationStorageKey;
  const unchanged = captureSessionRevision();
  if (!key) return unchanged;
  const temporary = isTabOnly(key);
  const snapshot = authSessionStorage.getItem(key);
  if (!snapshot) return unchanged;
  return async () => {
    if (unchanged()) return true;
    const matches = await matchGrant(snapshot);
    return temporary === isTabOnly(key) && matches(authSessionStorage.getItem(key));
  };
}

// getClaims(jwt) can initiate unlocked SDK cleanup on session_not_found.
// Keep that side effect private and clear only the exact rejected revision.
export async function verifyStoredClaims(token: string) {
  const current = captureSessionRevision();
  const verifier = createOtpAuthClient();
  if (!verifier) throw new Error("Session verification unavailable");
  try {
    const result = await verifier.auth.getClaims(token);
    if (result.error && isAuthSessionMissingError(result.error) && current() && isStoredSession({ access_token: token })) {
      await clearWorkstationSessionStorage(current);
    }
    return result;
  } finally {
    await verifier.auth.dispose();
  }
}

// Keep the SDK's retryable error classification so it cannot clear the old grant.
export class SessionPersistenceError extends AuthRetryableFetchError {
  constructor() { super("Shared session storage unavailable", 503); }
}

function storeGrant(key: string, value: string, remember: boolean) {
  const local = getRawBrowserStorage("local");
  const temporary = getRawBrowserStorage("session");
  const slot = authKey(key);
  if (!remember) {
    // Never announce displacement or install a private grant if the previous
    // remembered account would still win on reload. Check pending tombstones too.
    if (!local.tryRemoveItem(slot)) throw new SessionPersistenceError();
    temporary.setItem(slot, value);
    return;
  }
  // A tab-only shadow of a shared grant would mask a peer's later logout.
  if (!local.tryPersistItem(slot, value)) throw new SessionPersistenceError();
  eraseAuthItem(temporary, key);
}

async function saveMainStorage(key: string, value: string) {
  const id = key === workstationStorageKey ? await grantId(authSessionStorage.getItem(key)) : null;
  return writeMainStorage(key, () => {
    if (key !== workstationStorageKey) return authSessionStorage.setItem(key, value);
    const grant = id ? JSON.stringify({ ...JSON.parse(value), workstationGrantId: id }) : value;
    storeGrant(key, grant, authSessionStorage.hasRememberedSession(key));
  }, true);
}

export const supabase: SupabaseClient | null = publicConfig && workstationStorageKey
  ? createClient(publicConfig.url, publicConfig.publishableKey, {
      global: { fetch: mainFetch },
      auth: {
        persistSession: true,
        storage: {
          getItem: readMainStorage,
          setItem: saveMainStorage,
          removeItem: key => writeMainStorage(key, () => authSessionStorage.removeItem(key), false),
        },
        lock: mainAuthOperation,
        storageKey: workstationStorageKey,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        flowType: "pkce",
      },
    })
  : null;

class LogoutSupersededError extends Error {
  constructor() { super("Session changed during logout"); }
}

export async function clearWorkstationSessionStorage(
  current: () => boolean,
  capturedStore?: "session" | "local",
  coveredPrivate: string | null = null,
) {
  const key = workstationStorageKey;
  if (!key) return;
  let removalFailed = false;
  let superseded = false;
  const matchesPrivate = coveredPrivate === null ? null : await matchGrant(coveredPrivate);
  const remove = (store: ReturnType<typeof getRawBrowserStorage>) => {
    for (const suffix of ["", "-code-verifier", "-user"]) {
      if (!eraseAuthItem(store, key + suffix)) removalFailed = true;
    }
  };
  await commit(() => {
    superseded = !current();
    const kind = capturedStore ?? (isTabOnly(key) ? "session" : "local");
    // A remembered grant can mask an older private login in this document.
    // Retire that exact fallback even if a peer replaced the remembered grant.
    if (kind === "local" && matchesPrivate) {
      const temporary = getRawBrowserStorage("session");
      if (matchesPrivate(temporary.getItem(authKey(key)))) remove(temporary);
    }
    if (superseded) return false;
    remove(getRawBrowserStorage(kind));
    return kind === "session" ? false : "logout";
  });
  if (removalFailed) throw Object.assign(new Error("Credential removal not persisted"), { name: "LogoutStorageError" });
  if (superseded) throw new LogoutSupersededError();
}

// A profile denying every write cannot deliver storage events. Notify open
// peers only about this grant, never broadcast credentials or a blanket logout.
function retirementChannel() {
  try { return new BroadcastChannel(revisionKey + ":retired"); }
  catch { return null; }
}

async function signalRetirement(raw: string) {
  const channel = retirementChannel();
  if (!channel) return;
  try {
    const id = await grantId(raw);
    if (id) channel.postMessage(id);
  } catch { /* The initiating tab still reports unconfirmed sign-out. */ }
  finally { channel.close(); }
}

// The revision write is visible to other tabs only after the guarded clear.
// Ignore replacements, but reconcile a private session uncovered by the clear.
export function subscribeWorkstationLogout(onLogout: (current: () => boolean, hasTabSession: boolean) => void) {
  const storageKey = workstationStorageKey;
  if (!storageKey) return () => {};
  const local = getRawBrowserStorage("local");
  let notifiedWithoutMarker = false;
  const listener = ({ key, oldValue, newValue }: StorageEvent) => {
    const slot = authKey(storageKey);
    if (newValue && key === retirementKey(slot, newValue)) {
      // A queued deletion can die with its tab. Only a marker for the
      // still-stored grant may close a peer workspace before deletion.
      const current = captureSessionRevision();
      // A completed failed deletion already has its own revision event.
      const retired = () => current() && local.getItem(key) === newValue && local.getItem(slot + ":retired") !== newValue
        && readStoredGrantId(local.getItem(slot)) === newValue;
      if (retired()) onLogout(retired, authSessionStorage.getItem(storageKey) !== null);
      return;
    }
    const removed = (newValue === null || newValue === "") && oldValue != null;
    if (key === authKey(storageKey)) {
      notifiedWithoutMarker = false;
      // If a prior marker is still visible, its replacement or deletion will
      // follow. For a legacy login there may be no marker to remove.
      if (!removed || local.getItem(revisionKey) !== null) return;
      notifiedWithoutMarker = true;
    } else if (key === revisionKey) {
      if (removed ? notifiedWithoutMarker : !newValue?.startsWith(logoutRevisionPrefix)) return;
    } else return;
    const revision = newValue || null;
    const survivor = authSessionStorage.getItem(storageKey);
    // Only a unique logout marker identifies a preceding logout. A failed
    // write can return the revision to null after an intervening shared grant.
    if (revision && privatePublication?.revision === revision && readStoredGrantId(survivor) === privatePublication.grantId) return;
    const current = () => local.getItem(revisionKey) === revision && !authSessionStorage.hasRememberedSession(storageKey)
      && authSessionStorage.getItem(storageKey) === survivor;
    if (current()) onLogout(current, survivor !== null);
  };
  const channel = retirementChannel();
  let active = true;
  const receive = ({ data }: MessageEvent<unknown>) => {
    const slot = authKey(storageKey);
    const raw = local.getItem(slot);
    if (!raw || typeof data !== "string" || !data) return;
    void grantId(raw).then(id => {
      const latest = local.getItem(slot);
      if (!active || !latest || id !== data || (latest !== raw && readStoredGrantId(latest) !== id)) return;
      local.setItem(slot + ":retired", retirementId(latest));
      const current = captureSessionRevision();
      onLogout(current, authSessionStorage.getItem(storageKey) !== null);
    }).catch(() => { /* A failed identity check must not sign out a replacement. */ });
  };
  channel?.addEventListener("message", receive);
  window.addEventListener("storage", listener);
  return () => {
    active = false;
    channel?.close();
    window.removeEventListener("storage", listener);
  };
}

function retireStoredGrant(kind: "session" | "local", slot: string, id: string | null) {
  // Never use a generic legacy marker here. An untagged replacement
  // could be hidden by it. Keep the locked snapshot comparison for those.
  if (id) getRawBrowserStorage(kind).setItem(retirementKey(slot, id), id);
}

// The SDK normally clears the shared slot *after* the remote logout. Bind
// both the grant being revoked and the eventual deletion to this snapshot.
export async function signOutCapturedSession(current: () => boolean) {
  if (!publicConfig || !workstationStorageKey || !current()) return;
  // A remembered peer login can hide a temporary grant. Keep ownership and
  // deletion bound to the *original* slot throughout the remote request.
  const kind = isTabOnly(workstationStorageKey) ? "session" : "local";
  const store = getRawBrowserStorage(kind);
  const key = authKey(workstationStorageKey);
  const snapshot = store.getItem(key) || null;
  const coveredPrivate = kind === "local" ? getRawBrowserStorage("session").getItem(key) || null : null;
  retireStoredGrant(kind, key, readStoredGrantId(snapshot));
  retireStoredGrant("session", key, readStoredGrantId(coveredPrivate));
  const storageKey = `bhashayantra-web-logout-${crypto.randomUUID()}`;
  const privateStorage = new Map<string, string>();
  if (snapshot !== null) privateStorage.set(storageKey, snapshot);
  const scoped = createClient(publicConfig.url, publicConfig.publishableKey, {
    auth: {
      storageKey, persistSession: true, skipAutoInitialize: true,
      autoRefreshToken: false, detectSessionInUrl: false,
      storage: {
        getItem: key => privateStorage.get(key) ?? null,
        setItem: (key, value) => { privateStorage.set(key, value); },
        removeItem: key => { privateStorage.delete(key); },
      },
    },
  });
  try {
    let result;
    try {
      result = await scoped.auth.signOut({ scope: "local" });
    } catch (error) {
      // A transport failure cannot cancel local cleanup of the same grant.
      result = { error };
    }
    const matchesOriginal = await matchGrant(snapshot);
    try {
      await clearWorkstationSessionStorage(() => snapshot === null ? current() : matchesOriginal(store.getItem(key)),
        kind, coveredPrivate);
    } catch (error) {
      if (!(error instanceof LogoutSupersededError)) throw error;
    }
    return result;
  } finally {
    await scoped.auth.dispose();
  }
}

// setSession awaits /user before saving and may remove storage on error. Give
// this transaction a write-only adapter, so it can never erase another login.
export async function publishVerifiedSession(session: Session, remember: boolean, current: () => boolean,
  onStored?: (discard: () => Promise<void>) => void) {
  if (!publicConfig || !workstationStorageKey || !current() || typeof globalThis.navigator?.locks?.request !== "function") {
    throw new Error("Secure session publication unavailable");
  }
  // Suppress shared SIGNED_IN broadcasts for tab-only grants. If publication
  // displaces a remembered grant, notify peers of its removal without tokens.
  const slot = workstationStorageKey;
  const channel = remember ? slot : "bhashayantra-web-private-" + crypto.randomUUID();
  const displacesShared = !remember && authSessionStorage.hasRememberedSession(slot);
  const publisher = createClient(publicConfig.url, publicConfig.publishableKey, {
    auth: {
      storageKey: channel, persistSession: true, skipAutoInitialize: true,
      autoRefreshToken: false, detectSessionInUrl: false,
      storage: {
        getItem: () => null,
        removeItem: () => {},
        setItem: (key, value) => commit(() => {
          const next = JSON.parse(value);
          if (key !== channel || !current() || next.access_token !== session.access_token
            || next.user?.id !== session.user.id) throw new Error("Session changed before publication");
          const id = crypto.randomUUID();
          const publication = remember || displacesShared ? undefined
            : { revision: getRawBrowserStorage("local").getItem(revisionKey), grantId: id };
          storeGrant(slot, JSON.stringify({ ...next, workstationGrantId: id }), remember);
          // A cancelled operation can retire only its own write. Recheck the
          // original slot under the storage lock, even after a token rotation.
          onStored?.(async () => {
            const kind = remember ? "local" : "session";
            const store = getRawBrowserStorage(kind);
            const ownsGrant = () => readStoredGrantId(store.getItem(authKey(slot))) === id;
            if (!ownsGrant()) return;
            // Reload can destroy the queued lock request. Fence reads of this
            // grant immediately. Only the locked recheck below may erase it.
            retireStoredGrant(kind, authKey(slot), id);
            try {
              await clearWorkstationSessionStorage(ownsGrant, kind);
            } catch (error) {
              if (!(error instanceof LogoutSupersededError)) throw error;
            }
          });
          setRememberSessionPreference(remember);
          privatePublication = publication;
          return displacesShared ? "logout" : remember ? "session" : false;
        }),
      },
    },
  });
  try {
    return await publisher.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
  } finally {
    await publisher.auth.dispose();
  }
}

/** Each OTP/password transaction owns its credentials until explicit publication. */
export function createOtpAuthClient(): SupabaseClient | null {
  if (!publicConfig) return null;
  return createClient(publicConfig.url, publicConfig.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: `bhashayantra-web-otp-${crypto.randomUUID()}`,
      flowType: "pkce",
    },
  });
}
