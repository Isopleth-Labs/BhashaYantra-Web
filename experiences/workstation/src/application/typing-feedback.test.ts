import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { armTypingFeedback, cancelTypingFeedback, playTypingFeedback, type TypingFeedbackTone } from "./typing-feedback";

class MockParameter {
  readonly setValueAtTime = vi.fn();
  readonly exponentialRampToValueAtTime = vi.fn();
}
class MockNode {
  readonly connect = vi.fn();
  readonly disconnect = vi.fn();
}
class MockOscillator extends MockNode {
  type = "sine";
  readonly frequency = new MockParameter();
  readonly start = vi.fn();
  readonly stop = vi.fn();
  private ended: (() => void) | undefined;
  readonly addEventListener = vi.fn((_name: string, callback: () => void) => { this.ended = callback; });
  end() { this.ended?.(); }
}
class MockGain extends MockNode { readonly gain = new MockParameter(); }
class MockFilter extends MockNode {
  type = "lowpass";
  readonly frequency = new MockParameter();
  readonly Q = new MockParameter();
}
class MockAudioContext {
  static readonly instances: MockAudioContext[] = [];
  static initialState: "running" | "suspended" = "running";
  static resumeImplementation: ((context: MockAudioContext) => Promise<void>) | undefined;
  state: "running" | "suspended" | "closed" = MockAudioContext.initialState;
  currentTime = 4;
  readonly destination = new MockNode();
  readonly oscillators: MockOscillator[] = [];
  readonly gains: MockGain[] = [];
  readonly filters: MockFilter[] = [];
  readonly resume = vi.fn(() => MockAudioContext.resumeImplementation?.(this) ?? Promise.resolve().then(() => { this.state = "running"; }));
  readonly createOscillator = vi.fn(() => { const node = new MockOscillator(); this.oscillators.push(node); return node; });
  readonly createGain = vi.fn(() => { const node = new MockGain(); this.gains.push(node); return node; });
  readonly createBiquadFilter = vi.fn(() => { const node = new MockFilter(); this.filters.push(node); return node; });
  constructor() { MockAudioContext.instances.push(this); }
}

let clock = 0;
beforeEach(() => {
  cancelTypingFeedback();
  for (const context of MockAudioContext.instances) context.state = "closed";
  MockAudioContext.instances.length = 0;
  MockAudioContext.initialState = "running";
  MockAudioContext.resumeImplementation = undefined;
  clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.stubGlobal("window", { AudioContext: MockAudioContext });
});
afterEach(() => { cancelTypingFeedback(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("local optional typing audio", () => {
  it("supports existing tones plus real key/backspace/tick/finish tones", async () => {
    for (const tone of ["error", "success", "preview", "key", "backspace", "tick", "finish"] as const) {
      expect(await playTypingFeedback(tone)).toBe(true);
      const context = MockAudioContext.instances.at(-1)!;
      expect(context.oscillators.at(-1)?.start).toHaveBeenCalledWith(4);
      context.oscillators.at(-1)?.end();
      clock += 1_000;
    }
    expect(MockAudioContext.instances).toHaveLength(1);
  });
  it("safely does nothing when AudioContext or window is unavailable", async () => {
    vi.stubGlobal("window", undefined);
    expect(await armTypingFeedback()).toBe(false);
    expect(await playTypingFeedback("key")).toBe(false);
    vi.stubGlobal("window", {});
    expect(await playTypingFeedback("error")).toBe(false);
    expect(MockAudioContext.instances).toHaveLength(0);
  });
  it("zero or invalid volume creates no audio device or nodes", async () => {
    for (const volume of [0, -1, NaN, Infinity]) expect(await playTypingFeedback("key", { volume })).toBe(false);
    expect(await playTypingFeedback("unexpected" as TypingFeedbackTone)).toBe(false);
    expect(MockAudioContext.instances).toHaveLength(0);
  });
  it("clamps volume and keeps a positive envelope at very low volume", async () => {
    expect(await playTypingFeedback("key", { volume: 9 })).toBe(true);
    const context = MockAudioContext.instances[0];
    expect(context.gains[0].gain.exponentialRampToValueAtTime.mock.calls[0][0]).toBe(0.014);
    context.oscillators[0].end();
    clock = 100;
    expect(await playTypingFeedback("key", { volume: 0.5 })).toBe(true);
    expect(context.gains[1].gain.exponentialRampToValueAtTime.mock.calls[0][0]).toBe(0.007);
    context.oscillators[1].end();
    clock = 200;
    expect(await playTypingFeedback("key", { volume: Number.MIN_VALUE })).toBe(true);
    expect(context.gains[2].gain.setValueAtTime.mock.calls[0][0]).toBeGreaterThan(0);
  });
  it("awaits and deduplicates browser resume before creating voices", async () => {
    MockAudioContext.initialState = "suspended";
    let resolveResume: (() => void) | undefined;
    MockAudioContext.resumeImplementation = (context) => new Promise<void>((resolve) => { resolveResume = () => { context.state = "running"; resolve(); }; });
    const armed = armTypingFeedback();
    const played = playTypingFeedback("key");
    const context = MockAudioContext.instances[0];
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.createOscillator).not.toHaveBeenCalled();
    resolveResume!();
    expect(await armed).toBe(true);
    expect(await played).toBe(true);
  });
  it("contains resume rejection and construction failures", async () => {
    MockAudioContext.initialState = "suspended";
    MockAudioContext.resumeImplementation = () => Promise.reject(new Error("Browser refused audio"));
    expect(await armTypingFeedback()).toBe(false);
    expect(await playTypingFeedback("key")).toBe(false);
    expect(MockAudioContext.instances[0].createOscillator).not.toHaveBeenCalled();
    MockAudioContext.instances[0].state = "closed";
    vi.stubGlobal("window", { AudioContext: class { constructor() { throw new Error("No device"); } } });
    expect(await playTypingFeedback("key")).toBe(false);
  });
  it("invalidates pending playback after reset/mute/unmount", async () => {
    MockAudioContext.initialState = "suspended";
    let resume: (() => void) | undefined;
    MockAudioContext.resumeImplementation = (context) => new Promise<void>((resolve) => { resume = () => { context.state = "running"; resolve(); }; });
    const played = playTypingFeedback("key");
    cancelTypingFeedback();
    resume!();
    expect(await played).toBe(false);
    expect(MockAudioContext.instances[0].createOscillator).not.toHaveBeenCalled();
    expect(await playTypingFeedback("key")).toBe(true);
  });
  it("throttles each tone without blocking a different tone", async () => {
    expect(await playTypingFeedback("key")).toBe(true);
    expect(await playTypingFeedback("key")).toBe(false);
    expect(await playTypingFeedback("backspace")).toBe(true);
    clock = 23;
    expect(await playTypingFeedback("key")).toBe(false);
    clock = 24;
    expect(await playTypingFeedback("key")).toBe(true);
  });
  it("caps concurrent voices and disconnects every ended node once", async () => {
    for (const tone of ["key", "error", "success", "backspace"] as const) expect(await playTypingFeedback(tone)).toBe(true);
    expect(await playTypingFeedback("finish")).toBe(false);
    const context = MockAudioContext.instances[0];
    expect(context.oscillators).toHaveLength(4);
    context.oscillators[0].end();
    context.oscillators[0].end();
    expect(context.oscillators[0].disconnect).toHaveBeenCalledTimes(1);
    expect(context.gains[0].disconnect).toHaveBeenCalledTimes(1);
    expect(context.filters[0].disconnect).toHaveBeenCalledTimes(1);
    expect(await playTypingFeedback("finish")).toBe(true);
  });
  it("cancels active voices and can recreate a browser-closed context", async () => {
    expect(await playTypingFeedback("key")).toBe(true);
    const first = MockAudioContext.instances[0];
    cancelTypingFeedback();
    expect(first.oscillators[0].stop).toHaveBeenCalledTimes(2);
    expect(first.oscillators[0].disconnect).toHaveBeenCalledTimes(1);
    expect(first.gains[0].disconnect).toHaveBeenCalledTimes(1);
    first.state = "closed";
    expect(await armTypingFeedback()).toBe(true);
    expect(MockAudioContext.instances).toHaveLength(2);
    expect(await playTypingFeedback("key")).toBe(true);
  });
  it("cleans partial node construction and start failures", async () => {
    expect(await armTypingFeedback()).toBe(true);
    const context = MockAudioContext.instances[0];
    context.createGain.mockImplementationOnce(() => { throw new Error("Creation failed"); });
    expect(await playTypingFeedback("key")).toBe(false);
    expect(context.oscillators[0].disconnect).toHaveBeenCalledTimes(1);
    context.createOscillator.mockImplementationOnce(() => {
      const node = new MockOscillator();
      node.start.mockImplementation(() => { throw new Error("Start failed"); });
      context.oscillators.push(node);
      return node;
    });
    expect(await playTypingFeedback("key")).toBe(false);
    expect(context.oscillators[1].disconnect).toHaveBeenCalledTimes(1);
    expect(context.gains[0].disconnect).toHaveBeenCalledTimes(1);
    expect(context.filters[0].disconnect).toHaveBeenCalledTimes(1);
  });
});
