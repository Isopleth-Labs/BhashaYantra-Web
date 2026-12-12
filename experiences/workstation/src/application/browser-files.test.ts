import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadBrowserBlob, MAX_TEXT_CHARACTERS, MAX_TEXT_IMPORT_BYTES, readBrowserTextFile } from "./browser-files";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function textFile(text: string, overrides: Partial<Pick<File, "name" | "type" | "size">> = {}) {
  const bytes = new TextEncoder().encode(text);
  return { name: "practice.txt", type: "text/plain", size: bytes.length, arrayBuffer: vi.fn(async () => bytes.buffer), ...overrides };
}

describe("bounded browser text import", () => {
  it("reads Unicode and preserves paragraph boundaries", async () => {
    const text = "मेरा नाम भाषा यंत्र है\r\nsecond line\n";
    expect(await readBrowserTextFile(textFile(text))).toBe(text);
    expect(await readBrowserTextFile(textFile("", { type: "", name: "EMPTY.TXT" }))).toBe("");
  });

  it("rejects oversized or non-text files before reading their contents", async () => {
    for (const file of [textFile("", { size: MAX_TEXT_IMPORT_BYTES + 1 }), textFile("", { size: Infinity }), textFile("", { size: -1 }), ...["docx", "xlsx", "csv"].map(extension => textFile("", { name: `practice.${extension}` })), textFile("", { type: "image/png" })]) {
      await expect(readBrowserTextFile(file)).rejects.toThrow();
      expect(file.arrayBuffer).not.toHaveBeenCalled();
    }
  });

  it("accepts the exact text limit but rejects excessive decoded text and binary data", async () => {
    expect((await readBrowserTextFile(textFile("a".repeat(MAX_TEXT_CHARACTERS)))).length).toBe(MAX_TEXT_CHARACTERS);
    await expect(readBrowserTextFile(textFile("a".repeat(MAX_TEXT_CHARACTERS + 1)))).rejects.toThrow("60,000");
    await expect(readBrowserTextFile(textFile("binary\0content"))).rejects.toThrow("binary");
  });

  it("reports read failure without replacing the current editor draft", async () => {
    const file = textFile("unused");
    file.arrayBuffer.mockRejectedValue(new Error("read failed"));
    await expect(readBrowserTextFile(file)).rejects.toThrow("read failed");
  });

  it("rejects malformed UTF-8 and inconsistent byte counts", async () => {
    const file = textFile("aa");
    file.arrayBuffer.mockResolvedValue(Uint8Array.of(0xc3, 0x28).buffer);
    await expect(readBrowserTextFile(file)).rejects.toThrow("UTF-8");
    await expect(readBrowserTextFile(textFile("too long", { size: 2 }))).rejects.toThrow("completely");
    await expect(readBrowserTextFile(textFile("क्‍ष\tاردو\n"))).resolves.toBe("क्‍ष\tاردو\n");
  });
});

describe("browser Blob download lifecycle", () => {
  function environment(click = vi.fn()) {
    const anchor = { href: "", download: "", hidden: false, click, remove: vi.fn() };
    const append = vi.fn();
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:local-test");
    const timers: (() => void)[] = [];
    vi.stubGlobal("document", { createElement: vi.fn(() => anchor), body: { append } });
    vi.stubGlobal("window", { setTimeout: vi.fn((callback: () => void) => { timers.push(callback); return 1; }) });
    return { anchor, append, revoke, create, timers };
  }

  it("requests the real Blob download and releases both anchor and object URL", () => {
    const env = environment();
    const blob = new Blob(["नमस्ते"], { type: "text/plain;charset=utf-8" });
    downloadBrowserBlob(blob, "practice.txt");
    expect(env.create).toHaveBeenCalledWith(blob);
    expect(env.anchor.href).toBe("blob:local-test");
    expect(env.anchor.download).toBe("practice.txt");
    expect(env.append).toHaveBeenCalledWith(env.anchor);
    expect(env.anchor.click).toHaveBeenCalledOnce();
    expect(env.anchor.remove).toHaveBeenCalledOnce();
    expect(env.revoke).not.toHaveBeenCalled();
    env.timers[0]();
    expect(env.revoke).toHaveBeenCalledWith("blob:local-test");
  });

  it("also cleans up when the browser rejects a download request", () => {
    const env = environment(vi.fn(() => { throw new Error("download blocked"); }));
    expect(() => downloadBrowserBlob(new Blob(["text"]), "../invalid:name.txt")).toThrow("download blocked");
    expect(env.anchor.download).toBe("..-invalid-name.txt");
    expect(env.anchor.remove).toHaveBeenCalledOnce();
    env.timers[0]();
    expect(env.revoke).toHaveBeenCalledOnce();
  });
});
