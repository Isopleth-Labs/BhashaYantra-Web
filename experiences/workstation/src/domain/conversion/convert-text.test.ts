import { describe, expect, it } from "vitest";

import { convertText } from "./convert-text";

describe("KrutiDev text conversion", () => {
  it("converts the product acceptance sentence to Unicode", () => {
    const result = convertText('esjk uke Hkk"kk ;a= gS', "legacy-to-unicode");

    expect(result.output).toBe("मेरा नाम भाषा यंत्र है");
    expect(result.warnings).toEqual([]);
  });

  it("converts the product acceptance sentence back to legacy text", () => {
    const result = convertText("मेरा नाम भाषा यंत्र है", "unicode-to-legacy");

    expect(result.output).toBe('esjk uke Hkk"kk ;a= gS');
    expect(result.warnings).toEqual([]);
  });

  it("moves the legacy short-i marker after the next consonant", () => {
    const result = convertText("fgUnh", "legacy-to-unicode");

    expect(result.output).toBe("हिंदी");
  });

  it("keeps the short-i matra after a complete consonant cluster", () => {
    const unicode = "स्थिरता पंक्ति प्रविष्टि प्रक्रिया";
    const legacy = convertText(unicode, "unicode-to-legacy");
    expect(legacy.warnings).toEqual([]);
    expect(convertText(legacy.output, "legacy-to-unicode").output).toBe(unicode);
  });

  it("chooses the longest token among shared prefixes in both directions", () => {
    expect(convertText("vks vk v {k", "legacy-to-unicode").output).toBe("ओ आ अ क्ष");
    expect(convertText("ओ आ अ क्ष क", "unicode-to-legacy").output).toBe("vks vk v {k d");
  });

  it("keeps a pending short-i marker after a joined ra and reports a dangling marker", () => {
    expect(convertText("fdz", "legacy-to-unicode").output).toBe("क्रि");
    const dangling = convertText("f", "legacy-to-unicode");
    expect(dangling.output).toBe("ि");
    expect(dangling.warnings.map(({ code, index }) => [code, index])).toEqual([["lossy-sequence", 0]]);
  });

  it("preserves line breaks and ordinary punctuation", () => {
    const result = convertText("uke!\nesjk", "legacy-to-unicode");

    expect(result.output).toBe("नाम!\nमेरा");
  });

  it("preserves reph, short-i, conjunct and nukta behavior in independently authored samples", () => {
    expect(convertText("dkZ! fdz! d+", "legacy-to-unicode").output).toBe("र्का! क्रि! क़");
    expect(convertText("कर्म, क्रि, क्ष, ज़", "unicode-to-legacy").output).toBe("dj~e, fdz, {k, t+");
  });

  it("keeps a literal English label and ASCII digits in Unicode input", () => {
    const converted = convertText("क़लम : OFFICE 2026", "unicode-to-legacy");
    expect(converted.output).toBe("d+ye : OFFICE 2026");
    expect(converted.warnings.map(item => item.input).join("")).toBe("OFFICE2026");
  });

  it("reports unmapped input instead of silently removing it", () => {
    const result = convertText("🙂", "legacy-to-unicode");

    expect(result.output).toBe("🙂");
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.code).toBe("unsupported-character");
  });

  it.each(["legacy-to-unicode", "unicode-to-legacy"] as const)(
    "keeps unsupported astral input intact with UTF-16 warning offsets in %s",
    direction => {
      const input = "🙂🧠\uD800\n";
      const result = convertText(input, direction);

      expect(result.output).toBe(input);
      expect(result).toMatchObject({ inputCharacters: 4, outputCharacters: 4 });
      expect(result.warnings.map(({ code, index, input: value }) => [code, index, value])).toEqual([
        ["unsupported-character", 0, "🙂"],
        ["unsupported-character", 2, "🧠"],
        ["unsupported-character", 4, "\uD800"],
      ]);
    },
  );
});
