import { describe, expect, it } from "vitest";

import { createDirectTypingProfile, getDirectTypingStatus, isDirectTypingDesktopAvailable, startDirectTyping, stopDirectTyping, updateDirectTyping } from "./direct-typing";

describe("direct typing profile", () => {
  it("retains the full Classic Hindi conversion profile", () => {
    const profile = createDirectTypingProfile("classic-hindi", "unicode");

    expect(profile.legacyToUnicodePairs).toContainEqual(["d", "क"]);
    expect(profile.unicodeToLegacyPairs).toContainEqual(["क", "d"]);
    expect(profile.smartDictionary.mera).toBe("मेरा");
  });

  it("reports system-wide typing as unsupported without enabling a browser session", async () => {
    const profile = createDirectTypingProfile("classic-hindi", "unicode");
    expect(isDirectTypingDesktopAvailable()).toBe(false);
    const status = { available: false, enabled: false, layout: null, outputMode: null, lastError: null };
    expect(await getDirectTypingStatus()).toEqual(status);
    expect(await updateDirectTyping(profile)).toEqual(status);
    expect(await stopDirectTyping()).toEqual(status);
    await expect(startDirectTyping(profile)).rejects.toThrow("unavailable in the browser");
    expect(await getDirectTypingStatus()).toEqual(status);
  });

  it("uses the selected direct keyboard map", () => {
    const inscript = createDirectTypingProfile("inscript", "unicode");
    const remingtonGail = createDirectTypingProfile("remington-gail", "unicode");
    const remingtonCbi = createDirectTypingProfile("remington-cbi", "unicode");

    expect(inscript.keyMap.k).toBe("क");
    expect(remingtonGail.keyMap.d).toBe("क");
    expect(remingtonCbi.keyMap.d).toBe("क");
  });

  it("serializes custom mappings and expert shortcuts", () => {
    const profile = createDirectTypingProfile(
      "classic-hindi",
      "unicode",
      [{ id: "mapping", key: "x", output: "क्ष" }],
      [{ id: "shortcut", key: "t", character: "त्र", ctrl: true, alt: true, shift: false, builtIn: false }],
    );

    expect(profile.customSourceMappings.x).toBe("{k");
    expect(profile.shortcuts[0]).toEqual({ key: "t", ctrl: true, alt: true, shift: false, output: "त्र" });
  });
});
