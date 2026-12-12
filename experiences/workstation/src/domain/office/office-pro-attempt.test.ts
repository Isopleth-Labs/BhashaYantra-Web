import { describe, expect, it, vi } from "vitest";

import { createOfficeAttempt } from "./office-pro-attempt";

describe("Office Pro attempt", () => {
  const identity = { id: "local-attempt", taskId: "sample", policyVersion: "original-1", durationSeconds: 10 };

  it("accepts the last edit before the deadline and rejects one at it even if the display timer is late", () => {
    const attempt = createOfficeAttempt(identity, { text: "" }, 100, (state) => state.text.length);
    expect(attempt.replace({ text: "before" }, 10099)).toBe(true);
    expect(attempt.replace({ text: "at deadline" }, 10100)).toBe(false);
    expect(attempt.replace({ text: "out-of-order event" }, 10000)).toBe(false);
    expect(attempt.finish(12200)).toMatchObject({
      finishReason: "time", elapsedMs: 10000, state: { text: "before" }, score: 6,
    });
  });

  it("assesses once and freezes output independently of the editor", () => {
    const assess = vi.fn((state: { values: number[] }) => ({ items: [state.values[0]] }));
    const state = { values: [17] };
    const attempt = createOfficeAttempt(identity, state, 50, assess);
    const submitted = attempt.finish(500);
    state.values[0] = 2;
    expect(attempt.finish(10500)).toBe(submitted);
    expect(attempt.replace({ values: [9] }, 501)).toBe(false);
    expect(submitted).toMatchObject({ finishReason: "submitted", elapsedMs: 450, score: { items: [17] } });
    expect(Object.isFrozen(submitted.state.values)).toBe(true);
    expect(Object.isFrozen(submitted.score.items)).toBe(true);
    expect(assess).toHaveBeenCalledTimes(1);
  });

  it("materializes only the revision accepted before the deadline", () => {
    const accepted = vi.fn(() => ({ text: "accepted" }));
    const rejected = vi.fn(() => ({ text: "late" }));
    const attempt = createOfficeAttempt(identity, { document: { text: "" } }, 100,
      state => state.document.text);
    expect(attempt.replace({ get document() { return accepted(); } }, 10099)).toBe(true);
    expect(attempt.replace({ get document() { return rejected(); } }, 10100)).toBe(false);
    expect(accepted).not.toHaveBeenCalled();
    expect(rejected).not.toHaveBeenCalled();
    const finished = attempt.finish(10100);
    expect(finished).toMatchObject({ finishReason: "time", state: { document: { text: "accepted" } }, score: "accepted" });
    expect(attempt.finish(10150)).toBe(finished);
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(rejected).not.toHaveBeenCalled();
  });
});
