import { describe, expect, it } from "vitest";

import { AUDIO_FILE_LIMIT, audioFileError, audioMediaType, boundWorkspaceText, localAudioUrl, codePointCaret, CUSTOM_PASSAGE_LIMIT, OFFICE_CELL_LIMIT, RECORDING_DURATION_LIMIT_MS, WORKSPACE_TEXT_LIMIT } from "./workspace-input";

describe("workspace input limits", () => {
  it("bounds large text at the shared maximum and the explicit smaller limits", () => {
    const text = "a".repeat(WORKSPACE_TEXT_LIMIT + 1);
    expect(boundWorkspaceText(text)).toHaveLength(WORKSPACE_TEXT_LIMIT);
    expect(boundWorkspaceText(text, CUSTOM_PASSAGE_LIMIT)).toHaveLength(5_000);
    expect(boundWorkspaceText(text, OFFICE_CELL_LIMIT)).toHaveLength(500);
  });

  it("does not leave a high surrogate at a truncated boundary", () => {
    expect(boundWorkspaceText("a😀b", 2)).toBe("a");
    expect(boundWorkspaceText("a😀b", 3)).toBe("a😀");
    expect(boundWorkspaceText("😀", 1)).toBe("");
  });

  it("preserves the existing Unicode text and code-point caret semantics", () => {
    const text = "किं😀a";
    expect(boundWorkspaceText(text)).toBe(text);
    expect(codePointCaret(text, 3)).toBe(3);
    expect(codePointCaret(text, 5)).toBe(4);
    expect(codePointCaret(text, text.length)).toBe(5);
    expect(codePointCaret(text, -1)).toBe(0);
    expect(codePointCaret(text, 100)).toBe(5);
  });

  it("normalizes invalid or fractional custom text bounds", () => {
    expect(boundWorkspaceText("abcdef", 2.9)).toBe("ab");
    expect(boundWorkspaceText("abcdef", -1)).toBe("");
    expect(boundWorkspaceText("a".repeat(WORKSPACE_TEXT_LIMIT + 1), Number.NaN)).toHaveLength(WORKSPACE_TEXT_LIMIT);
  });

  it("accepts audio at the size limit and caps recording duration at ten minutes", () => {
    expect(AUDIO_FILE_LIMIT).toBe(25 * 1024 * 1024);
    expect(RECORDING_DURATION_LIMIT_MS).toBe(600_000);
    expect(audioFileError({ size: AUDIO_FILE_LIMIT, type: "audio/webm", name: "recording.webm" })).toBeNull();
  });

  it("rejects oversized, empty and invalid-size audio imports", () => {
    expect(audioFileError({ size: AUDIO_FILE_LIMIT + 1, type: "audio/wav", name: "large.wav" })).toContain("25 MB");
    for (const size of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(audioFileError({ size, type: "audio/wav", name: "empty.wav" })).toContain("non-empty");
    }
  });

  it("accepts only same-origin blob identifiers without extra paths, query strings or fragments", () => {
    const origin = "https://example.test";
    const url = "blob:" + origin + "/c3a95173-c191-42e6-ab45-92effb068fba";
    expect(localAudioUrl(url, origin)).toBe(url);
    for (const other of [
      origin + "/lesson", "blob:https://example.test.invalid/lesson", "blob:http://example.test/lesson",
      "blob:" + origin + "/", url + "/extra", url + "?a", url + "#b", url + "%2F", "data:text/html,hi",
    ]) expect(localAudioUrl(other, origin)).toBeNull();
  });

  it("uses only an audio media type for playback, never a document type or an untyped blob", () => {
    expect(audioMediaType({ type: "", name: "clip.MP3" })).toBe("audio/mpeg");
    expect(audioMediaType({ type: "audio/ogg; codecs=opus", name: "clip" })).toBe("audio/ogg");
    expect(audioMediaType({ type: "audio/x-wav", name: "clip" })).toBe("audio/x-wav");
    for (const type of ["text/html", "image/svg+xml", "audio/", "audio/html,text/html"]) {
      expect(audioFileError({ type, name: "clip.wav", size: 24 })).toContain("supported audio");
    }
    expect(audioMediaType({ type: "", name: "clip.mp3.html" })).toBe("");
  });

  it("allows known audio extensions only when MIME information is absent", () => {
    for (const extension of ["MP3", "wav", "ogg", "webm", "m4a", "aac", "flac"]) {
      expect(audioFileError({ size: 1, type: "", name: `recording.${extension}` })).toBeNull();
    }
    expect(audioFileError({ size: 1, type: "", name: "recording.txt" })).toContain("supported audio");
    expect(audioFileError({ size: 1, type: "text/plain", name: "recording.mp3" })).toContain("supported audio");
  });
});
