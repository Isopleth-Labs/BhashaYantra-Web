import { describe, expect, it } from "vitest";
import { isPreviewAllowed } from "./browser-mode";

describe("local migration preview", () => {
  it.each(["localhost", "127.0.0.1", "[::1]"])("requires explicit development preview on %s", (host) => {
    expect(isPreviewAllowed(true, host, "?preview=1")).toBe(true);
    expect(isPreviewAllowed(true, host, "")).toBe(false);
    expect(isPreviewAllowed(false, host, "?preview=1")).toBe(false);
  });
  it.each(["example.com", "localhost.example.com", "192.168.1.2", "0.0.0.0"])("never grants preview on %s", (host) => {
    expect(isPreviewAllowed(true, host, "?preview=1")).toBe(false);
  });
});
