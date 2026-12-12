import { consumeRateLimit } from "./rate-limit.ts";
import { brevoStatus } from "./brevo-transport.ts";

export const OTP_TTL_SECONDS = 300;
const RESEND_TTL_SECONDS = 60;
const MAX_ATTEMPTS = 5;

export class OtpCacheUnavailableError extends Error {
  constructor() { super("OTP cache is unavailable"); }
}

function requiredSecret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing server configuration: ${name}`);
  return value;
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmac(value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(requiredSecret("OTP_HMAC_SECRET")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return bytesToHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}

async function redis(command: readonly (string | number)[]): Promise<unknown> {
  try {
    const response = await fetch(requiredSecret("UPSTASH_REDIS_REST_URL"), {
      signal: AbortSignal.timeout(10_000),
      method: "POST",
      headers: {
        Authorization: `Bearer ${requiredSecret("UPSTASH_REDIS_REST_TOKEN")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
    });
    if (!response.ok) throw new OtpCacheUnavailableError();
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)
      || "error" in payload || !("result" in payload)) throw new OtpCacheUnavailableError();
    return payload.result;
  } catch {
    throw new OtpCacheUnavailableError();
  }
}

function randomOtp() {
  const range = 1 << 24;
  const limit = range - (range % 1_000_000);
  const bytes = new Uint8Array(3);
  let value = limit;
  while (value >= limit) {
    crypto.getRandomValues(bytes);
    value = (bytes[0] << 16) | (bytes[1] << 8) | bytes[2];
  }
  return String(value % 1_000_000).padStart(6, "0");
}

export interface OtpChallengeMetadata {
  readonly email: string;
  readonly intent: "sign-in" | "create" | "reset";
  readonly role: "student" | "institute";
  readonly username: string;
  readonly displayName: string;
}

export async function createOtpChallenge(metadata: OtpChallengeMetadata) {
  const challengeId = crypto.randomUUID();
  const globalLimit = await consumeRateLimit({ namespace: "otp-request-global", identity: "all", limit: 120, windowSeconds: 60 });
  if (!globalLimit.allowed) return { status: "limited" as const, retryAfterSeconds: globalLimit.retryAfterSeconds };
  const emailKey = await hmac(`email:${metadata.email}`);
  const hourlyLimit = await consumeRateLimit({ namespace: "otp-request-hour", identity: emailKey, limit: 5, windowSeconds: 3_600 });
  if (!hourlyLimit.allowed) return { status: "limited" as const, retryAfterSeconds: hourlyLimit.retryAfterSeconds };
  const cooldown = await redis(["SET", `otp:cooldown:${emailKey}`, "1", "NX", "EX", RESEND_TTL_SECONDS]);
  if (cooldown === null) return { status: "cooldown" as const };
  if (cooldown !== "OK") throw new OtpCacheUnavailableError();

  // Bound this application's send attempts across recipients. This is a
  // first-use 24-hour window, not the provider's calendar-day quota. Failed
  // delivery attempts are not refunded; reserve capacity before creating a code.
  const dailyLimit = await consumeRateLimit({ namespace: "otp-request-day", identity: "all", limit: 250, windowSeconds: 86_400 });
  if (!dailyLimit.allowed) return { status: "limited" as const, retryAfterSeconds: dailyLimit.retryAfterSeconds };

  const otp = randomOtp();
  const digest = await hmac(`otp:${challengeId}:${metadata.email}:${otp}`);
  const stored = await redis(["SET", `otp:challenge:${challengeId}`, JSON.stringify({ digest, ...metadata }), "EX", OTP_TTL_SECONDS]);
  if (stored !== "OK") throw new OtpCacheUnavailableError();
  return { status: "created" as const, challengeId, otp };
}

const VERIFY_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if not value then return {'expired'} end
local attempts = tonumber(redis.call('GET', KEYS[2]) or '0')
if attempts >= tonumber(ARGV[2]) then redis.call('DEL', KEYS[1]); return {'locked'} end
local payload = cjson.decode(value)
if payload.digest ~= ARGV[1] then
  attempts = redis.call('INCR', KEYS[2])
  redis.call('EXPIRE', KEYS[2], tonumber(ARGV[3]))
  if attempts >= tonumber(ARGV[2]) then redis.call('DEL', KEYS[1]); return {'locked'} end
  return {'invalid', tostring(attempts)}
end
redis.call('DEL', KEYS[1]); redis.call('DEL', KEYS[2])
return {'verified', value}
`;

export async function verifyOtpChallenge(challengeId: string, email: string, otp: string) {
  const digest = await hmac(`otp:${challengeId}:${email}:${otp}`);
  const result = await redis([
    "EVAL", VERIFY_SCRIPT, 2,
    `otp:challenge:${challengeId}`,
    `otp:attempts:${challengeId}`,
    digest,
    MAX_ATTEMPTS,
    OTP_TTL_SECONDS,
  ]);
  if (!Array.isArray(result)) throw new OtpCacheUnavailableError();
  const status: unknown = result[0];
  const value: unknown = result[1];
  if (status === "expired" || status === "locked" || status === "invalid") return { status } as const;
  if (status !== "verified" || typeof value !== "string") throw new OtpCacheUnavailableError();
  let metadata: unknown;
  try { metadata = JSON.parse(value); } catch { throw new OtpCacheUnavailableError(); }
  if (!metadata || typeof metadata !== "object"
    || !("email" in metadata) || metadata.email !== email
    || !("digest" in metadata) || metadata.digest !== digest
    || !("intent" in metadata) || (metadata.intent !== "sign-in" && metadata.intent !== "create" && metadata.intent !== "reset")
    || !("role" in metadata) || (metadata.role !== "student" && metadata.role !== "institute")
    || !("username" in metadata) || typeof metadata.username !== "string"
    || !("displayName" in metadata) || typeof metadata.displayName !== "string") throw new OtpCacheUnavailableError();
  return { status: "verified" as const, metadata: {
    email, intent: metadata.intent, role: metadata.role, username: metadata.username, displayName: metadata.displayName,
  } };
}

export async function revokeOtpChallenge(challengeId: string) {
  await redis(["DEL", `otp:challenge:${challengeId}`, `otp:attempts:${challengeId}`]);
}

export async function sendOtpEmail(email: string, otp: string, purpose = "verification") {
  const status = await brevoStatus("otp", {
    sender: {
      email: requiredSecret("BREVO_SENDER_EMAIL"),
      name: Deno.env.get("BREVO_SENDER_NAME")?.trim() || "BhashaYantra",
    },
    to: [{ email }],
    subject: `${otp} is your BhashaYantra ${purpose} code`,
    textContent: `Your BhashaYantra ${purpose} code is ${otp}. It expires in 5 minutes and can be used only once.`,
    htmlContent: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:28px"><h2>BhashaYantra ${purpose} code</h2><p>Enter this code in the BhashaYantra app:</p><p style="font-size:32px;font-weight:800;letter-spacing:8px;color:#1266f1">${otp}</p><p>This code expires in 5 minutes and can be used only once. Never share it.</p></div>`,
    tags: ["bhashayantra-otp"],
  });
  if (status !== 201) throw new Error("Email provider rejected the OTP message");
}
