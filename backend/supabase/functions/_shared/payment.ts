export const PURCHASE_PLANS = {
  "exam-30": { name: "30-day Exam Pass", amountPaise: 14_900, durationDays: 30 },
  "exam-90": { name: "90-day Exam Pass", amountPaise: 34_900, durationDays: 90 },
  "pro-annual": { name: "Individual Pro", amountPaise: 79_900, durationDays: 365 },
} as const;

export type PurchasePlanId = keyof typeof PURCHASE_PLANS;

export function isPurchasePlanId(value: unknown): value is PurchasePlanId {
  return typeof value === "string" && Object.hasOwn(PURCHASE_PLANS, value);
}

export function serviceEnvironment() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY")?.trim() ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
  if (!supabaseUrl || !publishableKey || !serviceRoleKey) throw new Error("Missing Supabase service configuration");
  return {
    publishableKey,
    serviceRoleKey,
    authUrl: supabaseUrl === "http://kong:8000" ? "http://auth:9999" : `${supabaseUrl}/auth/v1`,
    restUrl: supabaseUrl === "http://kong:8000" ? "http://rest:3000" : `${supabaseUrl}/rest/v1`,
  };
}

export function serviceHeaders(serviceRoleKey: string, prefer?: string) {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
    ...(prefer ? { Prefer: prefer } : {}),
  };
}

export async function authenticatePaymentUser(token: string) {
  if (!token) return null;
  const environment = serviceEnvironment();
  const response = await fetch(`${environment.authUrl}/user`, {
    signal: AbortSignal.timeout(10_000),
    headers: { apikey: environment.publishableKey, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null) as null | { id?: unknown; email?: unknown };
  if (typeof user?.id !== "string" || !user.id) return null;
  return { id: user.id, email: typeof user.email === "string" ? user.email : "" };
}

export async function sha256Hex(value: string | Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hmacSha256Hex(secret: string, value: string | Uint8Array) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}
