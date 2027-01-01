import { describe, expect, it } from "vitest";
import { readChallenge } from "./turnstile";

describe("isolated Turnstile channel", () => {
  const source = {} as Window;
  const origin = "https://captcha.example.test";
  const nonce = crypto.randomUUID();
  const data = { nonce, proof: "single-use" };
  const read = (overrides: object) =>
    readChallenge({ origin, source, data, ...overrides } as MessageEvent, origin, source, nonce);
  it("binds replies to the exact window, origin and outstanding request", () => {
    expect(read({})).toBe(data.proof);
    expect(read({ data: { nonce, proof: null } })).toBeNull();
    for (const other of ["null", origin + ".invalid", "http://captcha.example.test"]) {
      expect(read({ origin: other })).toBeUndefined();
    }
    for (const other of [null, {}]) expect(read({ source: other })).toBeUndefined();
    expect(read({ data: { ...data, nonce: crypto.randomUUID() } })).toBeUndefined();
  });
  it("accepts only the proof envelope", () => {
    for (const malformed of [null, [], { nonce }, { ...data, extra: true }, Object.create(data),
      ...["", {}, "x y", 1, "a".repeat(2049)].map(proof => ({ nonce, proof }))]) {
      expect(read({ data: malformed })).toBeUndefined();
    }
  });
});
