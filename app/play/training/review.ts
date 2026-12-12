export interface RecallRecord {
  id: string;
  attempts: number;
  correct: number;
  firstCorrect: boolean;
  delayedAttempts: number;
  delayedCorrect: number;
  streak: number;
  recentAccuracy?: number;
  lastAt: number;
  dueAt: number;
}

export const day = 86_400_000;
const intervals = [1, 3, 7, 14] as const;
const recentWeight = 0.25;
function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function validRecord(value: unknown): value is RecallRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<RecallRecord>;
  return typeof r.id === 'string' && r.id.length <= 80 && typeof r.firstCorrect === 'boolean'
    && count(r.attempts) && r.attempts > 0 && count(r.correct) && r.correct <= r.attempts
    && count(r.streak) && r.streak <= r.correct && count(r.lastAt) && count(r.dueAt) && r.lastAt <= r.dueAt
    && count(r.delayedAttempts) && r.delayedAttempts < r.attempts
    && count(r.delayedCorrect) && r.delayedCorrect <= r.delayedAttempts && r.delayedCorrect <= r.correct
    && (r.recentAccuracy === undefined || (typeof r.recentAccuracy === 'number' && r.recentAccuracy >= 0 && r.recentAccuracy <= 1));
}

export function observeRecall(id: string, prior: RecallRecord | undefined, correct: boolean, time: number): RecallRecord {
  const now = Math.max(Math.floor(time), prior?.lastAt ?? 0);
  const delayed = !!prior && now - prior.lastAt >= day;
  const streak = correct ? (prior?.streak ?? 0) + 1 : 0;
  const interval = correct ? intervals[Math.min(streak, intervals.length) - 1] * day : 600_000;
  // Older records have no response order. Start their new rolling estimate
  // from the aggregated empirical rate, preserving their recall history.
  const previous = prior?.recentAccuracy ?? (prior ? prior.correct / prior.attempts : 0.5);
  const recentAccuracy = previous + recentWeight * (Number(correct) - previous);
  return {
    id, attempts: (prior?.attempts ?? 0) + 1, correct: (prior?.correct ?? 0) + Number(correct),
    firstCorrect: prior?.firstCorrect ?? correct,
    delayedAttempts: (prior?.delayedAttempts ?? 0) + Number(delayed),
    delayedCorrect: (prior?.delayedCorrect ?? 0) + Number(delayed && correct),
    streak, recentAccuracy, lastAt: now, dueAt: now + interval,
  };
}

export function posterior(record: RecallRecord | undefined) {
  const a = 1 + (record?.correct ?? 0);
  const b = 1 + (record?.attempts ?? 0) - (record?.correct ?? 0);
  return { mean: a / (a + b), sd: Math.sqrt(a * b / ((a + b) ** 2 * (a + b + 1))) };
}

export function chooseReview(ids: readonly string[], records: readonly RecallRecord[], lastId: string | null, now: number,
  topics?: ReadonlyMap<string, string>) {
  if (!ids.length) throw new Error('An exercise bank is required');
  const byId = new Map(records.map(record => [record.id, record]));
  const candidates = ids.filter(id => ids.length === 1 || id !== lastId);
  const attempts = ids.reduce((sum, id) => sum + (byId.get(id)?.attempts ?? 0), 0);
  const lastTopic = lastId ? topics?.get(lastId) : undefined;
  const unseenChoices = candidates.filter(id => !byId.has(id));
  const unseen = unseenChoices.find(id => topics?.get(id) !== lastTopic) ?? unseenChoices[0];
  const review = candidates.map(id => byId.get(id)).filter((r): r is RecallRecord => !!r);
  const due = review.filter(r => r.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
  if (due.length && !(unseen && attempts % 3 === 0)) return { id: due[0].id, reason: 'Scheduled review' };
  if (unseen) return { id: unseen, reason: 'First exposure' };
  // Extra practice between scheduled reviews. Break ties in favour of the oldest item.
  review.sort((a,b) => posterior(a).mean - posterior(b).mean || a.lastAt - b.lastAt);
  return { id: review[0].id, reason: 'Extra practice' };
}
