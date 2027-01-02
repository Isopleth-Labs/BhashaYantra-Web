import { jsonResponse } from "./security.ts";

type RedisResult<T> = { result?: T; error?: string };

export class RateLimitUnavailableError extends Error {
  constructor() {
    super("Rate limiting is unavailable");
    this.name = "RateLimitUnavailableError";
  }
}

function requiredSecret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing server configuration: ${name}`);
  return value;
}

async function redis<T>(command: readonly (string | number)[]) {
  const response = await fetch(requiredSecret("UPSTASH_REDIS_REST_URL"), {
    signal: AbortSignal.timeout(10_000),
    method: "POST",
    headers: {
      Authorization: `Bearer ${requiredSecret("UPSTASH_REDIS_REST_TOKEN")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });
  if (!response.ok) throw new Error("Rate limiting service is unavailable");
  const payload = await response.json() as RedisResult<T>;
  if (payload.error) throw new Error("Rate limiting command failed");
  return payload.result as T;
}

// Private V2 binds this export to its fenced security-store command instead.
export { redis as verifierCommand };

const CONSUME_SCRIPT = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local cost = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local window = tonumber(ARGV[3])
local ttl = redis.call('TTL', KEYS[1])
if current + cost > limit then
  if ttl < 0 then ttl = window end
  return {0, current, ttl}
end
local total = redis.call('INCRBY', KEYS[1], cost)
if total == cost then
  redis.call('EXPIRE', KEYS[1], window)
  ttl = window
else
  ttl = redis.call('TTL', KEYS[1])
end
return {1, total, ttl}
`;

export interface RateLimitRule {
  readonly namespace: string;
  readonly identity: string;
  readonly limit: number;
  readonly windowSeconds: number;
  readonly cost?: number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

export async function consumeRateLimit(rule: RateLimitRule): Promise<RateLimitResult> {
  if (!/^[a-z0-9:_-]{1,80}$/i.test(rule.namespace) || !rule.identity || rule.identity.length > 256) {
    throw new Error("Invalid rate limit rule");
  }
  const cost = Math.max(1, Math.floor(rule.cost ?? 1));
  const limit = Math.max(1, Math.floor(rule.limit));
  if (cost > limit) {
    return { allowed: false, limit, remaining: 0, retryAfterSeconds: Math.max(1, Math.floor(rule.windowSeconds)) };
  }
  const windowSeconds = Math.max(1, Math.floor(rule.windowSeconds));
  try {
    const result = await redis<unknown>([
      "EVAL",
      CONSUME_SCRIPT,
      1,
      `rate:${rule.namespace}:${rule.identity}`,
      cost,
      limit,
      windowSeconds,
    ]);
    const integer = (value: unknown) => typeof value === "number" ? value
      : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : Number.NaN;
    if (!Array.isArray(result) || result.length !== 3) throw new Error("Invalid limiter response");
    const decision = integer(result[0]);
    const used = integer(result[1]);
    const ttl = integer(result[2]);
    if ((decision !== 0 && decision !== 1) || !Number.isSafeInteger(used) || used < 0
      || !Number.isSafeInteger(ttl) || ttl < 0 || ttl > windowSeconds
      || (decision === 1 && (used < cost || used > limit))) throw new Error("Invalid limiter response");
    return { allowed: decision === 1, limit, remaining: Math.max(0, limit - used), retryAfterSeconds: Math.max(1, ttl) };
  } catch {
    // Security-sensitive routes fail closed when the central limiter cannot
    // make an atomic decision. Never silently bypass a missing Redis secret.
    throw new RateLimitUnavailableError();
  }
}

export function rateLimitResponse(request: Request, result: RateLimitResult) {
  return jsonResponse(request, { error: "Too many requests. Try again later." }, 429, {
    "Retry-After": String(result.retryAfterSeconds),
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
  });
}
