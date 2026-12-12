import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createExamAttemptReceipt, EXAM_SPEED_LABELS } from "./exam-attempt-receipt";
import { createExamResultSnapshot } from "./exam-result";
import { EXAM_PROFILES } from "./exam-profiles";
import { getExamPolicyProvenance } from "./exam-policy-provenance";
import { LocalTrainingAttemptsRepository, TRAINING_ATTEMPTS_STORAGE_KEY } from "@/data/repositories/local-training-attempts-repository";
import { createUserDataBackup, restoreUserDataBackup } from "@/application/beta-data-lifecycle";
import { ExamResultReport } from "@/features/training/ExamResultReport";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

const profile = EXAM_PROFILES.find(item => item.id === "cpct-english")!;
function snapshot() {
  return createExamResultSnapshot({ profile, policyVersion: getExamPolicyProvenance(profile).policyVersion,
    layoutId: "english-qwerty", expectedText: "one two three", actualText: "one three", sourceText: "one three",
    configuredDurationSeconds: profile.durationSeconds, elapsedSeconds: profile.durationSeconds,
    corrections: 1, endReason: "expired", attemptId: "receipt-test", paperNumber: 1, completedAt: "2026-10-10T06:00:00Z" });
}
describe("consistent private-text-free exam receipts", () => {
  it("excludes source-key diagnostics for private references and records experience mode", () => {
    const result = { ...snapshot(), experienceMode: "practice" as const };
    const receipt = createExamAttemptReceipt(result, "private-custom-practice", [{ key: "private-key", attempts: 1, errors: 1, accuracy: 0 }], { privateReference: true });
    expect(receipt.weakKeys).toEqual([]);
    expect(receipt.examResult?.experienceMode).toBe("practice");
    expect(JSON.stringify(receipt)).not.toContain("private-key");
  });
  it("keeps the selected practice metric and denominator identical after storage", async () => {
    const result = snapshot();
    const storage = new MemoryStorage();
    const repository = new LocalTrainingAttemptsRepository(storage);
    const receipt = createExamAttemptReceipt(result, "original-test-exercise", []);
    await repository.save(receipt);
    expect((await repository.list())[0]).toEqual(receipt);
    expect(receipt.examResult).toMatchObject({ measuredSpeed: result.measuredSpeed, measuredSpeedRaw: result.measuredSpeedRaw,
      scoringModel: "net-wpm", speedUnit: "actual-word-wpm", timeBasis: result.timeBasis,
      scoringSeconds: result.scoringSeconds, policyVersion: result.policyVersion });
    expect(Object.isFrozen(receipt.examResult)).toBe(true);
    expect(storage.getItem(TRAINING_ATTEMPTS_STORAGE_KEY)).not.toContain("one three");
    expect(storage.getItem(TRAINING_ATTEMPTS_STORAGE_KEY)).not.toContain("expectedText");
  });
  it("preserves metadata through the existing safe backup round trip", async () => {
    const original = new MemoryStorage();
    const repository = new LocalTrainingAttemptsRepository(original);
    await repository.save(createExamAttemptReceipt(snapshot(), "original-exercise", []));
    const backup = createUserDataBackup(original, "test-version");
    const restored = new MemoryStorage();
    restoreUserDataBackup(JSON.stringify(backup), restored, "test-version");
    expect(await new LocalTrainingAttemptsRepository(restored).list()).toEqual(await repository.list());
  });
  it("does not reinterpret legacy attempts or accept malformed/newer metadata", async () => {
    const valid = createExamAttemptReceipt(snapshot(), "original-exercise", []);
    const legacy = { ...valid, id: "legacy", examResult: undefined };
    const variants = [
      { ...valid, id: "newer", examResult: { ...valid.examResult!, schemaVersion: 2 } },
      { ...valid, id: "wrong-unit", examResult: { ...valid.examResult!, speedUnit: "unicode-equivalent-wpm" } },
      { ...valid, id: "nan", examResult: { ...valid.examResult!, measuredSpeed: null } },
      { ...valid, id: "private", examResult: { ...valid.examResult!, actualText: "private text" } },
      { ...valid, id: "impossible", examResult: { ...valid.examResult!, passed: true, qualificationEligible: false } },
      { ...valid, id: "invalid-key", weakKeys: [null] },
    ];
    const storage = new MemoryStorage();
    storage.setItem(TRAINING_ATTEMPTS_STORAGE_KEY, JSON.stringify([legacy, valid, ...variants]));
    expect((await new LocalTrainingAttemptsRepository(storage).list()).map(item => item.id)).toEqual(["legacy", "receipt-test"]);
  });
  it("preserves a stored v3 scoring receipt when a new attempt uses v4", async () => {
    const receipt = createExamAttemptReceipt(snapshot(), "original-exercise", []);
    const historical = {
      ...receipt,
      id: "existing-v3",
      examResult: {
        ...receipt.examResult!,
        scoringVersion: "bhashayantra-exam-result-v3",
        measuredSpeed: 3,
        measuredSpeedRaw: 2.6,
      },
    };
    const storage = new MemoryStorage();
    storage.setItem(TRAINING_ATTEMPTS_STORAGE_KEY, JSON.stringify([historical]));
    const repository = new LocalTrainingAttemptsRepository(storage);
    await repository.save(receipt);

    const attempts = await repository.list();
    expect(attempts.find(item => item.id === historical.id)).toEqual(historical);
    expect(attempts.find(item => item.id === receipt.id)?.examResult?.scoringVersion)
      .toBe("bhashayantra-exam-result-v4");
  });
  it("whitelists stored fields and rejects invalid score writes", async () => {
    const storage = new MemoryStorage();
    const repository = new LocalTrainingAttemptsRepository(storage);
    const receipt = createExamAttemptReceipt(snapshot(), "original-exercise", []);
    await repository.save({ ...receipt, actualText: "private answer", providerConfig: "private value" } as typeof receipt);
    expect(storage.getItem(TRAINING_ATTEMPTS_STORAGE_KEY)).not.toContain("private");
    await expect(repository.save({ ...receipt, examResult: { ...receipt.examResult!, scoringSeconds: Infinity } })).rejects.toThrow("Invalid local training result");
  });
  it("renders one frozen score, explicit units/time basis and no official certificate", () => {
    const result = snapshot();
    const html = renderToStaticMarkup(createElement(ExamResultReport, { result, layoutName: "English QWERTY", weakKeys: [], onClose() {}, onNewTest() {} }));
    expect(html).toContain(EXAM_SPEED_LABELS["actual-word-wpm"]);
    expect(html).toContain("Fixed configured-duration scoring");
    expect(html).toContain("not an official certificate");
    expect(html).toContain("not physical key depressions");
    expect(html).toContain(result.policyVersion);
    expect(html).toContain("primary-source-reviewed");
  });
});
