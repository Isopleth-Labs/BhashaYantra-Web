import { getAccountStorage, getAccountStorageScope, isStorageWritePending } from "@/data/browser-storage";

const PREFIX = "bhashayantra:office:latest-v1:";

export interface OfficeProgressEntry {
  readonly taskId: string;
  readonly policyVersion: string;
  readonly attemptId: string;
  readonly points: number;
  readonly maximumPoints: number;
  readonly elapsedMs: number;
}

function valid(entry: unknown): entry is OfficeProgressEntry {
  if (!entry || typeof entry !== "object") return false;
  const result = entry as OfficeProgressEntry;
  return typeof result.taskId === "string" && /^[a-z0-9-]{1,90}$/u.test(result.taskId)
    && typeof result.policyVersion === "string" && /^[a-z0-9/-]{1,60}$/u.test(result.policyVersion)
    && typeof result.attemptId === "string" && /^[a-f0-9-]{36}$/u.test(result.attemptId)
    && Number.isFinite(result.points) && Number.isFinite(result.maximumPoints) && result.maximumPoints > 0 && result.maximumPoints <= 1000
    && result.points >= 0 && result.points <= result.maximumPoints
    && Number.isFinite(result.elapsedMs) && result.elapsedMs >= 0;
}

export function readOfficeProgress(taskId: string, version: string, storage: Pick<Storage, "getItem"> = getAccountStorage()) {
  try {
    const raw = storage.getItem(PREFIX + taskId);
    if (!raw || raw.length > 512) return null;
    const value: unknown = JSON.parse(raw);
    return valid(value) && value.taskId === taskId && value.policyVersion === version ? value : null;
  } catch {
    return null;
  }
}

export function saveOfficeProgress(
  entry: OfficeProgressEntry,
  scope: string,
  storage: Pick<Storage, "getItem" | "setItem"> = getAccountStorage(),
  activeScope = getAccountStorageScope(),
): "saved" | "session" | "stale" {
  if (scope !== activeScope || !valid(entry)) return "stale";
  const key = PREFIX + entry.taskId;
  try {
    const previous = readOfficeProgress(entry.taskId, entry.policyVersion, storage);
    if (previous?.attemptId !== entry.attemptId) storage.setItem(key, JSON.stringify({
      taskId: entry.taskId, policyVersion: entry.policyVersion, attemptId: entry.attemptId,
      points: entry.points, maximumPoints: entry.maximumPoints, elapsedMs: entry.elapsedMs,
    } satisfies OfficeProgressEntry));
    return isStorageWritePending(storage as Storage, key) ? "session" : "saved";
  } catch {
    return "session";
  }
}
