import { jwtSubject } from "./security.ts";

const ACCOUNT_REQUEST_TIMEOUT_MS = 10_000;

export interface CurrentAccount {
  readonly userId: string;
  readonly email: string;
  readonly username: string;
  readonly displayName: string;
  readonly accountRole: "student" | "institute";
  readonly accountStatus: "trialing" | "active" | "expired" | "suspended";
  readonly planTier: "free" | "pro" | "institution";
  readonly trialEndsAt: string | null;
  readonly deviceLimit: number;
}

interface AccountEnvironment {
  readonly publishableKey: string;
  readonly authUrl: string;
  readonly restUrl: string;
}

type AccountAuthentication =
  | { readonly status: "authenticated"; readonly account: CurrentAccount; readonly environment: AccountEnvironment }
  | { readonly status: "unauthorized" | "unavailable" };

function currentAccount(value: unknown, userId: string, email: string): CurrentAccount | null {
  if (!value || typeof value !== "object") return null;
  const profile = value as Record<string, unknown>;
  if (profile.user_id !== userId || typeof profile.username !== "string" || !profile.username
    || (profile.account_role !== "student" && profile.account_role !== "institute")
    || typeof profile.account_status !== "string" || !["trialing", "active", "expired", "suspended"].includes(profile.account_status)
    || typeof profile.plan_tier !== "string" || !["free", "pro", "institution"].includes(profile.plan_tier)
    || (profile.trial_ends_at !== null && (typeof profile.trial_ends_at !== "string" || !Number.isFinite(Date.parse(profile.trial_ends_at))))
    || typeof profile.device_limit !== "number" || !Number.isInteger(profile.device_limit)
    || profile.device_limit < 1 || profile.device_limit > 5000) return null;
  return {
    userId, email, username: profile.username,
    displayName: typeof profile.display_name === "string" ? profile.display_name : "",
    accountRole: profile.account_role,
    accountStatus: profile.account_status as CurrentAccount["accountStatus"],
    planTier: profile.plan_tier as CurrentAccount["planTier"],
    trialEndsAt: profile.trial_ends_at as string | null,
    deviceLimit: profile.device_limit,
  };
}

export function hasCurrentProductAccess(account: CurrentAccount, now = Date.now()) {
  if (account.accountStatus === "active" && account.planTier !== "free" && account.trialEndsAt === null) return true;
  return (account.accountStatus === "active" || account.accountStatus === "trialing")
    && account.trialEndsAt !== null && Date.parse(account.trialEndsAt) > now;
}

export async function authenticateCurrentAccount(token: string): Promise<AccountAuthentication> {
  const subject = jwtSubject(token);
  if (!subject) return { status: "unauthorized" };
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY")?.trim() ?? "";
  if (!supabaseUrl || !publishableKey) return { status: "unavailable" };
  const environment = {
    publishableKey,
    authUrl: supabaseUrl === "http://kong:8000" ? "http://auth:9999" : `${supabaseUrl}/auth/v1`,
    restUrl: supabaseUrl === "http://kong:8000" ? "http://rest:3000" : `${supabaseUrl}/rest/v1`,
  };
  try {
    const headers = { apikey: publishableKey, Authorization: `Bearer ${token}` };
    const userResponse = await fetch(`${environment.authUrl}/user`, {
      headers, signal: AbortSignal.timeout(ACCOUNT_REQUEST_TIMEOUT_MS),
    });
    if (!userResponse.ok) return { status: userResponse.status === 401 || userResponse.status === 403 ? "unauthorized" : "unavailable" };
    const user = await userResponse.json() as { id?: unknown; email?: unknown };
    if (user.id !== subject || typeof user.email !== "string" || !user.email) return { status: "unauthorized" };
    const select = "user_id,username,display_name,account_role,account_status,plan_tier,trial_ends_at,device_limit";
    const profileResponse = await fetch(`${environment.restUrl}/profiles?select=${select}&user_id=eq.${encodeURIComponent(subject)}&limit=1`, {
      headers, signal: AbortSignal.timeout(ACCOUNT_REQUEST_TIMEOUT_MS),
    });
    if (!profileResponse.ok) return { status: profileResponse.status === 401 ? "unauthorized" : "unavailable" };
    const profiles: unknown = await profileResponse.json();
    if (!Array.isArray(profiles) || profiles.length !== 1) return { status: "unavailable" };
    const account = currentAccount(profiles[0], subject, user.email);
    return account ? { status: "authenticated", account, environment } : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

export async function hasCurrentDevice(
  token: string, deviceHash: string, authentication: Extract<AccountAuthentication, { status: "authenticated" }>,
): Promise<"allowed" | "denied" | "unavailable"> {
  if (!/^[a-f0-9]{64}$/.test(deviceHash)) return "denied";
  try {
    const { environment, account } = authentication;
    const headers = { apikey: environment.publishableKey, Authorization: `Bearer ${token}` };
    // HEAD/count=exact avoids downloading the owner's complete device list and
    // remains exact when PostgREST caps returned rows below the seat allowance.
    const countResponse = await fetch(`${environment.restUrl}/registered_devices?select=user_id&user_id=eq.${encodeURIComponent(account.userId)}&revoked_at=is.null&limit=1`, {
      method: "HEAD",
      headers: { ...headers, Prefer: "count=exact" },
      signal: AbortSignal.timeout(ACCOUNT_REQUEST_TIMEOUT_MS),
    });
    if (!countResponse.ok) return "unavailable";
    const countMatch = /^(?:\d+-\d+|\*)\/(\d+)$/.exec(countResponse.headers.get("Content-Range") ?? "");
    const activeDevices = countMatch ? Number(countMatch[1]) : Number.NaN;
    if (!Number.isSafeInteger(activeDevices) || activeDevices < 0) return "unavailable";
    if (activeDevices === 0 || activeDevices > account.deviceLimit) return "denied";
    const response = await fetch(`${environment.restUrl}/registered_devices?select=user_id,device_hash,revoked_at&user_id=eq.${encodeURIComponent(account.userId)}&device_hash=eq.${deviceHash}&revoked_at=is.null&limit=1`, {
      headers,
      signal: AbortSignal.timeout(ACCOUNT_REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return "unavailable";
    const devices: unknown = await response.json();
    if (!Array.isArray(devices) || devices.length !== 1) return "denied";
    const device = devices[0] as Record<string, unknown> | null;
    return device?.user_id === account.userId && device.device_hash === deviceHash && device.revoked_at === null ? "allowed" : "denied";
  } catch {
    return "unavailable";
  }
}
