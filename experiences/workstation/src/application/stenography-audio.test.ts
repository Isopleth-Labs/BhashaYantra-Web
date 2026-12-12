import { afterEach, describe, expect, it, vi } from "vitest";

import { narrationRate, openWindowsSpeechSettings, splitNarrationText, startStenographyNarration, stopStenographyNarration } from "@/application/stenography-audio";

afterEach(async () => { await stopStenographyNarration(); vi.unstubAllGlobals(); });

describe("stenography audio helpers", () => {
  it("splits long narration without losing words", () => {
    const text = "one two three four five six seven eight nine ten";
    const chunks = splitNarrationText(text, 16);
    expect(chunks.every((chunk) => chunk.length <= 16)).toBe(true);
    expect(chunks.join(" ")).toBe(text);
  });

  it("keeps narration rate within a usable range", () => {
    expect(narrationRate(20)).toBe(0.65);
    expect(narrationRate(100)).toBe(1);
    expect(narrationRate(300)).toBe(1.65);
    expect(narrationRate(NaN)).toBe(1);
    expect(narrationRate(Infinity)).toBe(1);
  });

  it("reports unavailable browser speech and Windows settings honestly", async () => {
    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
    expect((await startStenographyNarration("practice", "en", 80)).engine).toBe("unavailable");
    expect(await openWindowsSpeechSettings()).toBe(false);
  });

  it("selects the language voice, advances its chunk queue and cancels stale callbacks", async () => {
    const utterances: { text: string; onend?: () => void; lang?: string; rate?: number }[] = [];
    const voice = { name: "Hindi local voice", lang: "hi-IN", localService: true };
    const cancel = vi.fn();
    const speak = vi.fn((utterance) => utterances.push(utterance));
    class Utterance { constructor(public readonly text: string) {} }
    vi.stubGlobal("window", { speechSynthesis: { getVoices: () => [voice], cancel, speak }, SpeechSynthesisUtterance: Utterance });
    const text = Array.from({ length: 120 }, () => "अभ्यास").join(" ");
    const status = await startStenographyNarration(text, "hi", 80);
    expect(status.engine).toBe("browser");
    expect(status.label).toContain("approximate");
    expect(utterances[0].lang).toBe("hi-IN");
    expect(utterances[0].rate).toBe(0.8);
    utterances[0].onend?.();
    expect(utterances.length).toBe(2);
    await stopStenographyNarration();
    utterances[1].onend?.();
    expect(utterances.length).toBe(2);
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it("does not substitute another language when a matching voice is missing", async () => {
    const speak = vi.fn();
    vi.stubGlobal("window", { speechSynthesis: { getVoices: () => [{ name: "English", lang: "en-US" }], cancel: vi.fn(), speak }, SpeechSynthesisUtterance: class {} });
    const result = await startStenographyNarration("नमस्ते", "hi", 80);
    expect(result.engine).toBe("unavailable");
    expect(result.label).toContain("Hindi");
    expect(speak).not.toHaveBeenCalled();
  });

  it("does not silently use a matching remote speech service", async () => {
    const speak = vi.fn();
    vi.stubGlobal("window", { speechSynthesis: { getVoices: () => [{ name: "Remote Hindi", lang: "hi-IN", localService: false }], cancel: vi.fn(), speak }, SpeechSynthesisUtterance: class {} });
    expect((await startStenographyNarration("अभ्यास", "hi", 80)).engine).toBe("unavailable");
    expect(speak).not.toHaveBeenCalled();
  });
});
