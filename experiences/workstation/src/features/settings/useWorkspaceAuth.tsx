import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { requestChallenge, type ChallengeIntent } from "@/features/auth/turnstile";

import { captureOtpBaseline, captureSessionRevision, consumeLocalSdkLogout, publishVerifiedSession, SessionPersistenceError, signOutCapturedSession, clearWorkstationSessionStorage, createOtpAuthClient, isStoredSession, isSupabaseConfigured, subscribeWorkstationLogout, supabase, verifyStoredClaims } from "@/data/supabase/client";
import { setAccountStorageScope } from "@/data/browser-storage";
import {
  hasProductAccess,
  isValidUsername,
  normalizeUsername,
  parseAuthTokenClaims,
  trialDaysRemaining,
  type AccountStatus,
  type AuthTokenClaims,
  type PlanTier,
} from "@/domain/accounts/auth-session";
import { isCompleteEmailOtp, normalizeEmailOtp } from "@/domain/accounts/email-verification";
import { otpRequestFailureMessage } from "@/application/auth-service-errors";
import type { AccountWorkspaceRole } from "@/domain/accounts/account-workspaces";

export interface WorkspaceIdentity {
  readonly userId: string;
  readonly email: string;
  readonly username: string;
  readonly displayName: string;
  readonly role: AccountWorkspaceRole;
  readonly status: AccountStatus;
  readonly plan: PlanTier;
  readonly trialEndsAt: string | null;
  readonly trialDaysRemaining: number;
  readonly deviceLimit: number;
  readonly hasAccess: boolean;
}

export interface PendingEmailVerification {
  readonly challengeId: string;
  readonly email: string;
  readonly role: AccountWorkspaceRole;
  readonly codeJustSent: boolean;
  readonly intent: "sign-in" | "create" | "reset";
}

interface WorkspaceCredentials {
  readonly role: AccountWorkspaceRole;
  readonly login: string;
  readonly password?: string;
  readonly email?: string;
  readonly username?: string;
  readonly displayName?: string;
  readonly rememberSession?: boolean;
}

function identityFromClaims(claims: AuthTokenClaims): WorkspaceIdentity {
  return {
    userId: claims.sub,
    email: claims.email,
    username: claims.username,
    displayName: claims.displayName,
    role: claims.role,
    status: claims.status,
    plan: claims.plan,
    trialEndsAt: claims.trialEndsAt,
    trialDaysRemaining: trialDaysRemaining(claims),
    deviceLimit: claims.deviceLimit,
    hasAccess: hasProductAccess(claims),
  };
}

const locksUnavailable = "This browser cannot start a secure session. Use an updated browser with Web Locks over HTTPS.";
const canPublishSession = () => typeof globalThis.navigator?.locks?.request === "function";
function storageGuidance(remember: boolean) {
  return remember
    ? "This browser could not save your session. Free up browser storage or turn off Remember me before signing in again."
    : "This browser could not clear the remembered session. Allow browser storage before signing in again.";
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

interface OtpRequestResponse {
  readonly challengeId?: string;
  readonly error?: string;
}

interface OtpVerificationResponse {
  readonly tokenHash?: string;
  readonly type?: "magiclink";
  readonly error?: string;
}

export type AuthMessageTone = "info" | "success" | "warning" | "error";

function authMessageTone(message: string, configured: boolean): AuthMessageTone {
  if (!configured) return "warning";
  const normalized = message.toLowerCase();
  if (
    normalized.startsWith("enter ")
    || normalized.startsWith("security check ")
    || normalized === "complete a fresh security check and try again."
    || normalized.startsWith("your session changed.")
    || normalized.startsWith("the session changed while verification")
    || normalized.includes("incorrect")
    || normalized.includes("invalid")
    || normalized.includes("expired")
    || normalized.includes("could not")
    || normalized.includes("cannot")
    || normalized.includes("missing")
    || normalized.includes("not configured")
    || normalized.includes("too many")
    || normalized.includes("not authorized")
    || normalized.includes("temporarily unavailable")
    || normalized.includes("request a fresh code before")
  ) return "error";
  if (
    normalized.includes("signed in")
    || normalized.includes("successfully")
    || normalized.includes("session is ready")
    || normalized.includes("email verified")
  ) return "success";
  return "info";
}

export function WorkspaceAuthProvider({ children }: { readonly children: ReactNode }) {
  const [identity, setIdentity] = useState<WorkspaceIdentity | null>(null);
  const [pendingEmailVerification, setPendingEmailVerification] = useState<PendingEmailVerification | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [message, setMessage] = useState(isSupabaseConfigured ? "Checking your secure session…" : "Supabase Auth is not configured in this build.");
  const [sessionRevision, setSessionRevision] = useState(0);
  const hydrationGeneration = useRef(0);
  const notificationGeneration = useRef(0);
  const pendingHydration = useRef<{ token: string; promise: Promise<WorkspaceIdentity | null> } | null>(null);
  const verifiedHydration = useRef<{ token: string; claims: AuthTokenClaims } | null>(null);
  const verificationDeadline = useRef<ReturnType<typeof setTimeout> | null>(null);
  const actionGeneration = useRef(0);
  const captcha = useRef<AbortController | null>(null);
  const dispatched = useRef<{ action: number; publishing?: string } | null>(null);
  const getProof = useCallback(async (intent: ChallengeIntent, action: number) => {
    if (!canPublishSession()) {
      setLoading(false);
      setMessage(locksUnavailable);
      return null;
    }
    const controller = new AbortController();
    captcha.current = controller;
    const proof = await requestChallenge(intent, controller.signal).catch(() => null);
    if (captcha.current === controller) captcha.current = null;
    if (action !== actionGeneration.current || controller.signal.aborted) return null;
    if (!proof) {
      setLoading(false);
      setMessage("Security check incomplete. Please try again.");
    }
    if (proof) dispatched.current = { action };
    return proof;
  }, []);
  // SDK SIGNED_IN/USER_UPDATED events may fire before verifyOtp/updateUser
  // resolves. Those notifications cannot authorize an unfinished OTP flow.
  const otpSessionActions = useRef(new Set<number>());
  const automaticSessionSuppressed = useRef(false);
  const rejectedOtpTokens = useRef(new Set<string>());
  const rejectedOtpUsers = useRef(new Set<string>());
  const revokingOtpSession = useRef(false);

  const clearVerificationDeadline = useCallback(() => {
    if (verificationDeadline.current !== null) clearTimeout(verificationDeadline.current);
    verificationDeadline.current = null;
  }, []);

  const closeVerifiedWorkspace = useCallback(() => {
    hydrationGeneration.current += 1;
    notificationGeneration.current += 1;
    pendingHydration.current = null;
    verifiedHydration.current = null;
    clearVerificationDeadline();
    setAccountStorageScope(null);
    setIdentity(null);
  }, [clearVerificationDeadline]);

  const cancelOtpSessionPublication = useCallback(() => {
    captcha.current?.abort();
    if (otpSessionActions.current.size === 0) return;
    automaticSessionSuppressed.current = true;
    closeVerifiedWorkspace();
  }, [closeVerifiedWorkspace]);

  const canHydrateAutomatically = useCallback((session: Session | null) => (
    !automaticSessionSuppressed.current && otpSessionActions.current.size === 0
      && (!session || !rejectedOtpTokens.current.has(session.access_token))
      && (!session?.user?.id || !rejectedOtpUsers.current.has(session.user.id))
  ), []);

  const quarantineStaleOtpSession = useCallback(async (session: Session | null) => {
    if (session) {
      rejectedOtpTokens.current.add(session.access_token);
      rejectedOtpUsers.current.add(session.user.id);
    }
    const trusted = verifiedHydration.current;
    if (!trusted || !supabase) return;
    const action = actionGeneration.current;
    const current = await supabase.auth.getSession().catch(() => null);
    if (action !== actionGeneration.current || verifiedHydration.current !== trusted) return;
    // A late SDK exchange can also replace its persisted credentials. Preserve
    // a newer login only when the SDK still holds that exact verified session;
    // never show one user's local workspace with another user's cloud session.
    if (current?.data.session?.access_token !== trusted.token) {
      automaticSessionSuppressed.current = true;
      closeVerifiedWorkspace();
      setLoading(false);
      setMessage("The session changed while verification was finishing. Sign in again to continue safely.");
    }
  }, [closeVerifiedWorkspace]);

  const scheduleVerificationDeadline = useCallback((claims: AuthTokenClaims) => {
    clearVerificationDeadline();
    const schedule = () => {
      const now = Date.now();
      const trialDeadline = claims.trialEndsAt === null ? null : Date.parse(claims.trialEndsAt);
      const deadline = trialDeadline !== null && trialDeadline > now
        ? Math.min(claims.expiresAt * 1000, trialDeadline)
        : claims.expiresAt * 1000;
      // Browser timers cap at signed 32-bit milliseconds; long-lived tokens
      // must not wrap to a 1ms timeout or accidentally extend their deadline.
      verificationDeadline.current = setTimeout(check, Math.min(Math.max(0, deadline - now), 2_147_483_647));
    };
    const check = () => {
      if (verifiedHydration.current?.claims !== claims) return;
      if (claims.expiresAt * 1000 <= Date.now()) {
        verifiedHydration.current = null;
        verificationDeadline.current = null;
        setAccountStorageScope(null);
        setIdentity(null);
        setLoading(pendingHydration.current !== null);
        setMessage("Your verified session expired. Sign in again or wait for secure session renewal.");
        return;
      }
      setIdentity(identityFromClaims(claims));
      schedule();
    };
    schedule();
  }, [clearVerificationDeadline]);

  const hydrateSession = useCallback(async (session: Session | null, verified?: AuthTokenClaims) => {
    if (session && pendingHydration.current?.token === session.access_token) return pendingHydration.current.promise;
    if (session && verifiedHydration.current?.token === session.access_token
      && verifiedHydration.current.claims.expiresAt * 1000 > Date.now() && isStoredSession(session)) {
      // The SDK re-emits SIGNED_IN on refocus. Recheck time-based trial state,
      // but do not bounce an already verified account through guest storage.
      const currentIdentity = identityFromClaims(verifiedHydration.current.claims);
      setIdentity(currentIdentity);
      setLoading(false);
      return currentIdentity;
    }
    const generation = ++hydrationGeneration.current;
    pendingHydration.current = null;
    const previous = verifiedHydration.current;
    // Retain only the existing, unexpired authorization while the SDK renews
    // that same user's token. The new token never grants access until verified.
    // Account changes and expired sessions still leave the old scope immediately.
    const retainVerifiedWorkspace = session?.user?.id === previous?.claims.sub
      && previous !== null && previous.claims.expiresAt * 1000 > Date.now();
    if (!retainVerifiedWorkspace) {
      verifiedHydration.current = null;
      clearVerificationDeadline();
    }
    if (!supabase || !session) {
      setAccountStorageScope(null);
      setIdentity(null);
      setLoading(false);
      setMessage(isSupabaseConfigured ? "Sign in with your verified email and password, or use email OTP." : "Supabase Auth is not configured in this build.");
      return null;
    }

    if (retainVerifiedWorkspace) {
      setIdentity(identityFromClaims(previous.claims));
      setLoading(false);
    } else {
      setAccountStorageScope(null);
      setIdentity(null);
      setLoading(true);
    }
    const promise = (async () => {
    const { data, error } = verified ? { data: null, error: null } :
      await verifyStoredClaims(session.access_token).catch(() => ({
        data: null, error: { message: "The secure session could not be verified. Sign in again." },
      }));
    if (generation !== hydrationGeneration.current) return null;
    const claims = verified ?? (error ? null : parseAuthTokenClaims(data?.claims));
    // Storage can change before the browser delivers a peer notification.
    // Check ownership at publication, without cancelling a queued successor.
    const ownsSession = isStoredSession(session) && claims?.sub === session.user.id;
    if (!claims || !ownsSession || claims.expiresAt * 1000 <= Date.now()) {
      verifiedHydration.current = null;
      clearVerificationDeadline();
      setAccountStorageScope(null);
      setIdentity(null);
      setLoading(false);
      setMessage(error?.message ?? (claims && !ownsSession
        ? "Your session changed. Check the active account before continuing."
        : "This token is missing the server-issued role or trial claims. Deploy the latest Supabase migration and Auth Hook."));
      return null;
    }

    const nextIdentity = identityFromClaims(claims);
    verifiedHydration.current = { token: session.access_token, claims };
    setSessionRevision((revision) => revision + 1);
    scheduleVerificationDeadline(claims);
    setAccountStorageScope(nextIdentity.userId);
    setIdentity(nextIdentity);
    setLoading(false);
    setMessage(`${nextIdentity.role === "student" ? "Student" : "Institute"} account signed in with a verified JWT.`);
    return nextIdentity;
    })();
    pendingHydration.current = { token: session.access_token, promise };
    try { return await promise; }
    finally { if (pendingHydration.current?.promise === promise) pendingHydration.current = null; }
  }, [clearVerificationDeadline, scheduleVerificationDeadline]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    const trackedOtpActions = otpSessionActions.current;
    const startupNotification = notificationGeneration.current;
    // A startup refresh may report null after a private sign-in, which
    // publishes no SIGNED_IN event on the main SDK channel.
    const staleStartup = (session: Session | null) => !session && verifiedHydration.current !== null
      && isStoredSession({ access_token: verifiedHydration.current.token });
    const applyStartup = (session: Session | null) => {
      if (active && startupNotification === notificationGeneration.current && !staleStartup(session)
        && canHydrateAutomatically(session)) void hydrateSession(session);
    };
    void supabase.auth.getSession().then(({ data }) => applyStartup(data.session), () => applyStartup(null));
    const handleAuthChange = (event: AuthChangeEvent, session: Session | null, current = () => true, hasTabSession = false) => {
      // Private peers can broadcast SDK events on the project channel. A
      // foreign grant must not cancel a challenge or supersede a queued refresh.
      if (!active || !current() || (session && !isStoredSession(session))) return;
      if (event === "INITIAL_SESSION" && staleStartup(session)) return;
      const notification = ++notificationGeneration.current;
      // The provider survives a form remount. A different remembered session
      // or logout supersedes both the frame and a dispatched request.
      // Do not sign out the successor or interrupt same-token refocus.
      const request = dispatched.current;
      const pending = (captcha.current && !captcha.current.signal.aborted) || request?.action === actionGeneration.current;
      if (pending && (event === "SIGNED_OUT" || (session && session.access_token !== verifiedHydration.current?.token
        && session.access_token !== request?.publishing))) {
        actionGeneration.current += 1;
        captcha.current?.abort();
        setPendingEmailVerification(null);
        setLoading(false);
        setMessage("Your session changed. Please check the active account before continuing.");
      }
      if (session && otpSessionActions.current.size > 0) {
        rejectedOtpTokens.current.add(session.access_token);
        if (session.user?.id) rejectedOtpUsers.current.add(session.user.id);
      }
      if (event === "SIGNED_OUT" && otpSessionActions.current.size > 0) {
        actionGeneration.current += 1;
        automaticSessionSuppressed.current = true;
        closeVerifiedWorkspace();
        setLoading(false);
        if (!revokingOtpSession.current) setMessage("Your session ended before verification completed. Sign in again.");
        return;
      }
      if (!canHydrateAutomatically(session)) return;
      const relevant = () => active && current() && notification === notificationGeneration.current;
      window.setTimeout(() => {
        if (!relevant() || !canHydrateAutomatically(session) || (session && !isStoredSession(session))) return;
        if (event === "INITIAL_SESSION" && staleStartup(session)) return;
        void hydrateSession(session);
        // The shared logout clears the old account first. Never restore an
        // uncovered tab-only account without the normal claims verification.
        if (hasTabSession) {
          void supabase?.auth.getSession().then(({ data }) => {
            if (relevant() && data.session && canHydrateAutomatically(data.session)) void hydrateSession(data.session);
          }).catch(() => { /* Remain signed out on a failed session read. */ });
        }
      }, 0);
    };
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        const current = consumeLocalSdkLogout();
        if (current) handleAuthChange(event, session, current);
      } else handleAuthChange(event, session);
    });
    const unsubscribeLogout = subscribeWorkstationLogout((current, hasTabSession) =>
      handleAuthChange("SIGNED_OUT", null, current, hasTabSession));
    return () => {
      active = false;
      captcha.current?.abort();
      if (trackedOtpActions.size > 0) automaticSessionSuppressed.current = true;
      actionGeneration.current += 1;
      hydrationGeneration.current += 1;
      notificationGeneration.current += 1;
      pendingHydration.current = null;
      verifiedHydration.current = null;
      clearVerificationDeadline();
      listener.subscription.unsubscribe();
      unsubscribeLogout();
    };
  }, [canHydrateAutomatically, clearVerificationDeadline, closeVerifiedWorkspace, hydrateSession]);

  const endLocalSession = useCallback(async (message: string) => {
    const action = ++actionGeneration.current;
    captcha.current?.abort();
    automaticSessionSuppressed.current = true;
    closeVerifiedWorkspace();
    setPendingEmailVerification(null);
    setLoading(false);
    setMessage(message);
    const unchanged = captureSessionRevision();
    try {
      // A form edit owns feedback only. It cannot cancel grant revocation.
      const result = await signOutCapturedSession(unchanged);
      if (result?.error) throw result.error;
    } catch (error) {
      if (unchanged()) await Promise.resolve(clearWorkstationSessionStorage(unchanged)).catch(() => undefined);
      if (action !== actionGeneration.current) return;
      if (error instanceof Error && error.name === "LogoutStorageError") {
        setMessage("Browser sign-out could not be confirmed. A session may remain after reload. Keep this profile private until you can restore browser storage and confirm sign-out.");
        return;
      }
      setMessage("Local workspace signed out. Remote session revocation could not be confirmed.");
    }
  }, [closeVerifiedWorkspace]);

  const signIn = useCallback(async ({ role, login, password = "", rememberSession = true }: WorkspaceCredentials) => {
    const action = ++actionGeneration.current;
    cancelOtpSessionPublication();
    setLoading(false);
    if (!supabase) {
      setMessage("Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable secure login.");
      return false;
    }
    const normalizedLogin = login.trim().toLowerCase();
    if (!normalizedLogin.includes("@")) {
      setMessage("Enter your complete email address.");
      return false;
    }
    if (password.length < 8) {
      setMessage("Enter your password (minimum 8 characters). Use email OTP if this account has no password yet.");
      return false;
    }
    setLoading(true);
    setMessage("Signing in securely…");
    const unchanged = captureSessionRevision();
    let isolated: ReturnType<typeof createOtpAuthClient> = null;
    let granted: Session | null = null;
    let published = false;
    try {
      const captchaToken = await getProof("password", action);
      if (!captchaToken || action !== actionGeneration.current) return false;
      if (!unchanged()) throw new Error("Your session changed. Please try again.");
      isolated = createOtpAuthClient();
      if (!isolated) throw new Error("Secure sign-in unavailable.");
      const { data, error } = await isolated.auth.signInWithPassword({ email: normalizedLogin, password, options: { captchaToken } });
      granted = data.session;
      if (action !== actionGeneration.current) return false;
      if (error || !data.session) {
        setLoading(false);
        setMessage(error?.code === "captcha_failed" ? "Security check failed. Please try again."
          : "Email or password is incorrect. Passwordless accounts can use email OTP instead.");
        return false;
      }
      const verified = await isolated.auth.getClaims(data.session.access_token);
      if (action !== actionGeneration.current) return false;
      const claims = verified.error ? null : parseAuthTokenClaims(verified.data?.claims);
      if (!claims || claims.expiresAt * 1000 <= Date.now() || claims.sub !== data.session.user.id
        || claims.email.trim().toLowerCase() !== normalizedLogin) throw new Error("Account token could not be verified.");
      if (claims.role !== role) throw new Error(`This email belongs to a ${claims.role} account. Use the ${claims.role} login.`);
      dispatched.current = { action, publishing: data.session.access_token };
      const saved = await publishVerifiedSession(data.session, rememberSession,
        () => action === actionGeneration.current && unchanged());
      published = !saved.error && saved.data.session?.access_token === data.session.access_token;
      if (action !== actionGeneration.current) return false;
      if (saved.error instanceof SessionPersistenceError) throw new Error(storageGuidance(rememberSession));
      if (!published || !saved.data.session) throw new Error("Secure sign-in could not be completed.");
      const nextIdentity = await hydrateSession(saved.data.session, claims);
      if (action !== actionGeneration.current || !nextIdentity) return false;
      rejectedOtpTokens.current.delete(data.session.access_token);
      if (data.session.user?.id) rejectedOtpUsers.current.delete(data.session.user.id);
      automaticSessionSuppressed.current = false;
      return true;
    } catch (error) {
      if (action !== actionGeneration.current) return false;
      setLoading(false);
      setMessage(error instanceof SessionPersistenceError ? storageGuidance(rememberSession)
        : errorMessage(error, "Secure sign-in could not be completed. Check your connection and try again."));
      return false;
    } finally {
      if (dispatched.current?.action === action) dispatched.current = null;
      if (isolated) {
        if (granted && !published) {
          rejectedOtpTokens.current.add(granted.access_token);
          await isolated.auth.signOut({ scope: "local" }).catch(() => undefined);
        }
        await isolated.auth.dispose().catch(() => undefined);
      }
    }
  }, [cancelOtpSessionPublication, getProof, hydrateSession]);

  const reportOtpRequestFailure = useCallback(async (action: number, error: unknown, data?: unknown) => {
    const failureMessage = await otpRequestFailureMessage(error, data);
    if (action !== actionGeneration.current) return false;
    setLoading(false);
    setMessage(failureMessage);
    return false;
  }, []);

  const signUp = useCallback(async ({ role, email = "", username = "", password = "", displayName }: WorkspaceCredentials) => {
    const action = ++actionGeneration.current;
    cancelOtpSessionPublication();
    setLoading(false);
    if (!supabase) {
      setMessage("Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable account creation.");
      return false;
    }
    const normalizedUsername = normalizeUsername(username);
    if (!isValidUsername(normalizedUsername)) {
      setMessage("Username must be 3–32 lowercase letters, numbers, dots, hyphens, or underscores.");
      return false;
    }
    if (password.length < 8) {
      setMessage("Create a password with at least 8 characters.");
      return false;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail.includes("@")) {
      setMessage("Enter a valid email address.");
      return false;
    }
    setLoading(true);
    setMessage("Sending the code that verifies your new account…");
    try {
      const captchaToken = await getProof("create", action);
      if (!captchaToken || action !== actionGeneration.current) return false;
      const { data, error } = await supabase.functions.invoke<OtpRequestResponse>("request-email-otp", {
        body: { email: normalizedEmail, intent: "create", role, username: normalizedUsername, displayName: displayName?.trim() ?? "", captchaToken },
      });
      if (action !== actionGeneration.current) return false;
      if (error || !data?.challengeId) {
        return reportOtpRequestFailure(action, error, data);
      }
      setPendingEmailVerification({ challengeId: data.challengeId, email: normalizedEmail, role, codeJustSent: true, intent: "create" });
      setLoading(false);
      setMessage(`Enter the 6-digit code sent to ${normalizedEmail} to finish account creation.`);
      return true;
    } catch (error) {
      if (action !== actionGeneration.current) return false;
      return reportOtpRequestFailure(action, error);
    } finally {
      if (dispatched.current?.action === action) dispatched.current = null;
    }
  }, [cancelOtpSessionPublication, getProof, reportOtpRequestFailure]);

  const requestEmailOtp = useCallback(async ({ role, email = "", username = "", displayName = "" }: WorkspaceCredentials) => {
    const action = ++actionGeneration.current;
    cancelOtpSessionPublication();
    setLoading(false);
    if (!supabase) {
      setMessage("Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable email verification.");
      return false;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      setMessage("Enter the email address used to create this account.");
      return false;
    }
    setLoading(true);
    setMessage("Sending a fresh one-time verification code…");
    try {
      const intent = pendingEmailVerification?.intent ?? "sign-in";
      const captchaToken = await getProof(intent, action);
      if (!captchaToken || action !== actionGeneration.current) return false;
      const { data, error } = await supabase.functions.invoke<OtpRequestResponse>("request-email-otp", {
        body: { email: normalizedEmail, intent, role, username, displayName, captchaToken },
      });
      if (action !== actionGeneration.current) return false;
      if (error || !data?.challengeId) {
        return reportOtpRequestFailure(action, error, data);
      }
      setPendingEmailVerification({ challengeId: data.challengeId, email: normalizedEmail, role, codeJustSent: true, intent });
      setLoading(false);
      setMessage(`A fresh 6-digit code was sent to ${normalizedEmail}.`);
      return true;
    } catch (error) {
      if (action !== actionGeneration.current) return false;
      return reportOtpRequestFailure(action, error);
    } finally {
      if (dispatched.current?.action === action) dispatched.current = null;
    }
  }, [cancelOtpSessionPublication, getProof, pendingEmailVerification, reportOtpRequestFailure]);

  const requestPasswordReset = useCallback(async ({ role, email = "" }: WorkspaceCredentials) => {
    const action = ++actionGeneration.current;
    cancelOtpSessionPublication();
    setLoading(false);
    if (!supabase) {
      setMessage("Supabase Auth is not configured in this build.");
      return false;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail.includes("@")) {
      setMessage("Enter the email address used for your account.");
      return false;
    }
    setLoading(true);
    setMessage("Sending your password reset code…");
    try {
      const captchaToken = await getProof("reset", action);
      if (!captchaToken || action !== actionGeneration.current) return false;
      const { data, error } = await supabase.functions.invoke<OtpRequestResponse>("request-email-otp", {
        body: { email: normalizedEmail, intent: "reset", role, username: "", displayName: "", captchaToken },
      });
      if (action !== actionGeneration.current) return false;
      if (error || !data?.challengeId) {
        return reportOtpRequestFailure(action, error, data);
      }
      setPendingEmailVerification({ challengeId: data.challengeId, email: normalizedEmail, role, codeJustSent: true, intent: "reset" });
      setLoading(false);
      setMessage(`Enter the 6-digit password reset code sent to ${normalizedEmail}.`);
      return true;
    } catch (error) {
      if (action !== actionGeneration.current) return false;
      return reportOtpRequestFailure(action, error);
    } finally {
      if (dispatched.current?.action === action) dispatched.current = null;
    }
  }, [cancelOtpSessionPublication, getProof, reportOtpRequestFailure]);

  const verifyEmailOtp = useCallback(async ({ role, email = "", login: token, password = "", rememberSession = true }: WorkspaceCredentials) => {
    const action = ++actionGeneration.current;
    cancelOtpSessionPublication();
    setLoading(false);
    if (!supabase) {
      setMessage("Supabase Auth is not configured in this build.");
      return false;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedToken = normalizeEmailOtp(token);
    if (!canPublishSession()) {
      setMessage(locksUnavailable);
      return false;
    }
    if (!isCompleteEmailOtp(normalizedToken)) {
      setMessage("Enter the complete 6-digit verification code.");
      return false;
    }
    setLoading(true);
    setMessage("Checking your one-time code…");
    let sessionMutationStarted = false;
    let passwordSaved = false;
    let sessionFromOtp: Session | null = null;
    let sessionAccepted = false;
    let publicationStarted = false;
    let credentialsStored = false;
    let otpClient: ReturnType<typeof createOtpAuthClient> = null;
    const browserClient = supabase;
    const sameGrant = captureOtpBaseline();
    const staleResult = async () => {
      // The SDK can still be awaiting its user lookup when a newer login
      // takes over. Only an actual credential write can displace that login.
      if (credentialsStored) await quarantineStaleOtpSession(sessionFromOtp);
      return false;
    };
    const rejectSession = async (failureMessage: string, cause?: unknown) => {
      if (action !== actionGeneration.current) return false;
      automaticSessionSuppressed.current = true;
      closeVerifiedWorkspace();
      setLoading(false);
      const storageFailure = cause instanceof SessionPersistenceError;
      if (passwordSaved || storageFailure) setPendingEmailVerification(null);
      const guidance = storageFailure ? storageGuidance(rememberSession) : failureMessage;
      setMessage(passwordSaved
        ? "Your new password was saved, but sign-in could not finish. " +
          (storageFailure ? guidance + " " : "") + "Sign in with the new password."
        : guidance);
      // Cleanup below is scoped to the isolated OTP session. Never sign out or
      // change the password of an unrelated browser/cross-tab account.
      return false;
    };
    try {
      const challengeId = pendingEmailVerification?.challengeId;
      if (!challengeId) {
        setLoading(false);
        setMessage("Request a fresh code before verification.");
        return false;
      }
      const { data: browserBefore, error: browserBeforeError } = await browserClient.auth.getSession();
      if (action !== actionGeneration.current) return false;
      if (browserBeforeError) return await rejectSession("The secure session could not be checked. Sign in again.");
      const browserSessionBefore = browserBefore.session;
      const unchanged = captureSessionRevision();
      const sessionChangedMessage = "The session changed while verification was finishing. Sign in again to continue safely.";
      const baselineMatches = await sameGrant();
      if (action !== actionGeneration.current) return false;
      if (!baselineMatches || !unchanged() || (browserSessionBefore && !isStoredSession(browserSessionBefore))) {
        return await rejectSession(sessionChangedMessage);
      }
      const browserSessionUnchanged = async () => {
        const current = await browserClient.auth.getSession().catch(() => null);
        if (!current || current.error) return false;
        if (!browserSessionBefore) return current.data.session === null;
        return current.data.session?.access_token === browserSessionBefore.access_token
          && current.data.session.user.id === browserSessionBefore.user.id;
      };
      const { data: verified, error: verificationError } = await supabase.functions.invoke<OtpVerificationResponse>("verify-email-otp", {
        body: { challengeId, email: normalizedEmail, otp: normalizedToken },
      });
      if (action !== actionGeneration.current) return false;
      if (verificationError || !verified?.tokenHash) {
        setLoading(false);
        setMessage(verified?.error ?? "This code is invalid or has expired. Request a fresh code and try again.");
        return false;
      }
      const isolatedClient = createOtpAuthClient();
      if (!isolatedClient) return await rejectSession("Supabase Auth is not configured in this build.");
      otpClient = isolatedClient;
      sessionMutationStarted = true;
      otpSessionActions.current.add(action);
      automaticSessionSuppressed.current = true;
      closeVerifiedWorkspace();
      const { data, error } = await isolatedClient.auth.verifyOtp({
        token_hash: verified.tokenHash,
        type: verified.type ?? "magiclink",
      });
      sessionFromOtp = data.session;
      if (action !== actionGeneration.current) return await staleResult();
      if (error || !data.session) {
        return await rejectSession("Secure session could not be created. Request a fresh code and try again.");
      }
      // Verify the server-issued identity before any password mutation. Do not
      // publish it through hydrateSession until the password flow succeeds.
      const { data: verifiedClaims, error: claimsError } = await isolatedClient.auth.getClaims(data.session.access_token).catch(() => ({ data: null, error: true }));
      if (action !== actionGeneration.current) return await staleResult();
      const sessionClaims = claimsError ? null : parseAuthTokenClaims(verifiedClaims?.claims);
      if (!sessionClaims || sessionClaims.expiresAt * 1000 <= Date.now()
        || sessionClaims.sub !== data.session.user.id || sessionClaims.email.trim().toLowerCase() !== normalizedEmail) {
        return await rejectSession("Account token could not be verified.");
      }
      if (sessionClaims.role !== role) {
        return await rejectSession(`This email belongs to a ${sessionClaims.role} account. Use the ${sessionClaims.role} login.`);
      }
      const verifiedOtpSession = data.session;
      const sessionMatchesBeforeSave = await browserSessionUnchanged();
      if (action !== actionGeneration.current) return await staleResult();
      if (!sessionMatchesBeforeSave || !unchanged()) return await rejectSession(sessionChangedMessage);
      if (pendingEmailVerification?.intent === "create" || pendingEmailVerification?.intent === "reset") {
        if (!canPublishSession()) return await rejectSession(locksUnavailable);
        if (password.length < 8) {
          return await rejectSession("Enter a valid new password with at least 8 characters and try again.");
        }
        const { error: passwordError } = await isolatedClient.auth.updateUser({ password });
        if (action !== actionGeneration.current) return await staleResult();
        if (passwordError) {
          return await rejectSession("The new password could not be saved. Request a fresh code and try again.");
        }
        passwordSaved = true;
      }
      // A long password request may rotate the isolated client's token. Publish
      // its current, verified session, not stale credentials from the exchange.
      const { data: isolatedState, error: isolatedStateError } = await isolatedClient.auth.getSession();
      if (action !== actionGeneration.current) return await staleResult();
      const readySession = isolatedState.session;
      if (isolatedStateError || !readySession || readySession.user.id !== sessionClaims.sub
        || typeof readySession.refresh_token !== "string" || !readySession.refresh_token) {
        return await rejectSession("Account token could not be verified.");
      }
      let readyClaims: AuthTokenClaims | null = sessionClaims;
      if (readySession.access_token !== verifiedOtpSession.access_token) {
        const rotatedClaims = await isolatedClient.auth.getClaims(readySession.access_token);
        readyClaims = rotatedClaims.error ? null : parseAuthTokenClaims(rotatedClaims.data?.claims);
      }
      if (action !== actionGeneration.current) return await staleResult();
      if (!readyClaims || readyClaims.expiresAt * 1000 <= Date.now() || readyClaims.sub !== readySession.user.id
        || readyClaims.email.trim().toLowerCase() !== normalizedEmail || readyClaims.role !== role) {
        return await rejectSession("Account token could not be verified.");
      }
      const sessionMatchesBeforePublication = await browserSessionUnchanged();
      if (action !== actionGeneration.current) return await staleResult();
      if (!sessionMatchesBeforePublication) return await rejectSession(sessionChangedMessage);
      publicationStarted = true;
      sessionFromOtp = readySession;
      const { data: published, error: publicationError } = await publishVerifiedSession(readySession,
        rememberSession, () => action === actionGeneration.current && unchanged(), () => { credentialsStored = true; });
      if (action !== actionGeneration.current) return await staleResult();
      if (publicationError || !published.session || published.session.user.id !== readyClaims.sub) {
        return await rejectSession("Secure session could not be created. Request a fresh code and try again.", publicationError);
      }
      sessionFromOtp = published.session;
      const nextIdentity = await hydrateSession(published.session);
      if (action !== actionGeneration.current) return await staleResult();
      if (!nextIdentity || nextIdentity.role !== role) {
        return await rejectSession(nextIdentity ? `This email belongs to a ${nextIdentity.role} account. Use the ${nextIdentity.role} login.` : "Account token could not be verified.");
      }
      sessionAccepted = true;
      rejectedOtpTokens.current.delete(published.session.access_token);
      rejectedOtpUsers.current.delete(published.session.user.id);
      setPendingEmailVerification(null);
      const successMessage = pendingEmailVerification?.intent === "reset" ? "Password changed successfully. Your secure session is ready." : pendingEmailVerification?.intent === "create" ? "Email verified. Your password and secure session are ready." : "Email verified. Your secure session is ready.";
      setMessage(successMessage);
      return true;
    } catch (error) {
      if (action !== actionGeneration.current) return sessionMutationStarted ? await staleResult() : false;
      if (sessionMutationStarted) return await rejectSession("Secure verification could not be completed. Request a fresh code and try again.", error);
      setLoading(false);
      setMessage(errorMessage(error, "The verification service could not be reached. Check your connection and try again."));
      return false;
    } finally {
      if (sessionMutationStarted) {
        if (!sessionAccepted && publicationStarted && sessionFromOtp) {
          rejectedOtpTokens.current.add(sessionFromOtp.access_token);
          if (credentialsStored) rejectedOtpUsers.current.add(sessionFromOtp.user.id);
        }
        if (!sessionAccepted && sessionFromOtp && otpClient) {
          try { await otpClient.auth.signOut({ scope: "local" }); }
          catch { /* This isolated flow stays unpublished even if cleanup fails. */ }
        }
        if (otpClient) {
          // Remove the transient client's visibility/background listeners without
          // revoking credentials that a successful flow transferred to main auth.
          try { await otpClient.auth.dispose(); }
          catch { /* Cleanup cannot turn a verified result into a new login. */ }
        }
        otpSessionActions.current.delete(action);
        if (sessionAccepted && action === actionGeneration.current) automaticSessionSuppressed.current = false;
      }
    }
  }, [cancelOtpSessionPublication, closeVerifiedWorkspace, hydrateSession, pendingEmailVerification, quarantineStaleOtpSession]);

  const clearEmailVerification = useCallback(() => {
    actionGeneration.current += 1;
    cancelOtpSessionPublication();
    setPendingEmailVerification(null);
    setLoading(false);
    setMessage("Sign in with your verified email and password, or use email OTP.");
  }, [cancelOtpSessionPublication]);

  const clearFeedback = useCallback(() => {
    actionGeneration.current += 1;
    cancelOtpSessionPublication();
    setLoading(false);
    setMessage(isSupabaseConfigured ? "Sign in with your verified email and password, or use email OTP." : "Supabase Auth is not configured in this build.");
  }, [cancelOtpSessionPublication]);

  const signOut = useCallback(() => endLocalSession("Signed out. Choose Student or Institute login to continue."), [endLocalSession]);

  const value = useMemo(() => ({
    configured: isSupabaseConfigured,
    identity,
    sessionRevision,
    pendingEmailVerification,
    loading,
    message,
    messageTone: authMessageTone(message, isSupabaseConfigured),
    clearFeedback,
    clearEmailVerification,
    requestEmailOtp,
    requestPasswordReset,
    signIn,
    signUp,
    signOut,
    verifyEmailOtp,
  }), [clearEmailVerification, clearFeedback, identity, loading, message, pendingEmailVerification, requestEmailOtp, requestPasswordReset, sessionRevision, signIn, signOut, signUp, verifyEmailOtp]);

  return <WorkspaceAuthContext.Provider value={value}>{children}</WorkspaceAuthContext.Provider>;
}

const WorkspaceAuthContext = createContext<WorkspaceAuthController | null>(null);

export function useWorkspaceAuth() {
  const auth = useContext(WorkspaceAuthContext);
  if (!auth) throw new Error("useWorkspaceAuth must be used inside WorkspaceAuthProvider.");
  return auth;
}

export type WorkspaceAuthController = {
  readonly configured: boolean;
  readonly identity: WorkspaceIdentity | null;
  /** Monotonic, non-secret signal that a new current token passed verification. */
  readonly sessionRevision: number;
  readonly pendingEmailVerification: PendingEmailVerification | null;
  readonly loading: boolean;
  readonly message: string;
  readonly messageTone: AuthMessageTone;
  readonly clearFeedback: () => void;
  readonly clearEmailVerification: () => void;
  readonly requestEmailOtp: (credentials: WorkspaceCredentials) => Promise<boolean>;
  readonly requestPasswordReset: (credentials: WorkspaceCredentials) => Promise<boolean>;
  readonly signIn: (credentials: WorkspaceCredentials) => Promise<boolean>;
  readonly signUp: (credentials: WorkspaceCredentials) => Promise<boolean>;
  readonly signOut: () => Promise<void>;
  readonly verifyEmailOtp: (credentials: WorkspaceCredentials) => Promise<boolean>;
};
