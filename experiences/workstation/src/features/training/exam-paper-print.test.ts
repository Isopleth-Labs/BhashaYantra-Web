import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as reportPrint from "./exam-result-print";
import { buildExamPaperPrintDocument, PAPER_PRINT_LIMITS, printExamPaperDocument, waitForExamPaperFonts, type PaperPrintItem } from "./exam-paper-print";
import { ExamPaperPrintPreview } from "./ExamPaperPrintPreview";

const english: PaperPrintItem = { title: "Records and correspondence", text: "One reference.\nSecond paragraph.", language: "en", kind: "original-practice", referenceLabel: "Independent baseline" };
const hindi: PaperPrintItem = { title: "भाषा अभ्यास", text: "भारत की भाषा हिन्दी है।\nसही क्रम में लिखें। 🙂", language: "hi" };
const fonts = { regular: "/workstation/regular.woff2", semibold: "/workstation/semibold.woff2", devanagari: "/workstation/devanagari.woff2", origin: "http://localhost:5173" };

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllTimers(); vi.useRealTimers(); });

describe("independent A4 practice sheets", () => {
  it("escapes all reference and metadata while retaining Hindi, emoji and paragraphs", () => {
    const unsafe = '<script>alert("test")</script> & हिन्दी 🙂';
    const html = buildExamPaperPrintDocument({ papers: [{ ...english, title: unsafe, text: unsafe, referenceLabel: '<img src=x onerror="test">' }, hindi], title: unsafe, fonts });
    expect(html).toContain("&lt;script&gt;alert(&quot;test&quot;)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;test&quot;&gt;");
    expect(html).toContain(hindi.text);
    expect(html).toContain('class="paper" lang="hi"');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("white-space:pre-wrap");
  });

  it("creates independent page starts with accurate paper numbers and separate text units", () => {
    const html = buildExamPaperPrintDocument({ papers: [english, hindi], fonts });
    expect((html.match(/<article class="paper"/g) ?? [])).toHaveLength(2);
    expect(html).toContain("Practice sheet 1 / 2");
    expect(html).toContain("Practice sheet 2 / 2");
    expect(html).toContain("4 words · 32 Unicode code points");
    expect(html).toContain("size:A4");
    expect(html).toContain(".paper+.paper{break-before:page");
    expect(html).toContain("Not an authentic past examination paper");
    expect(html).toContain("not a count of physical key depressions");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<form");
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("font-src 'self'");
  });

  it("validates pack sizes, metadata, language and nonempty reference text", () => {
    expect(() => buildExamPaperPrintDocument({ papers: [] })).toThrow("Choose between");
    expect(() => buildExamPaperPrintDocument({ papers: Array(PAPER_PRINT_LIMITS.papers + 1).fill(english) })).toThrow("Choose between");
    for (const paper of [{ ...english, title: " " }, { ...english, text: "\n\t " }, { ...english, title: "x".repeat(PAPER_PRINT_LIMITS.title + 1) }, { ...english, referenceLabel: "x".repeat(PAPER_PRINT_LIMITS.referenceLabel + 1) }, { ...english, text: "bad\u0000text" }, { ...english, language: "xx" }, { ...english, kind: "official-pyq" }]) {
      expect(() => buildExamPaperPrintDocument({ papers: [paper as PaperPrintItem] })).toThrow();
    }
    expect(() => buildExamPaperPrintDocument({ papers: [english], title: "x".repeat(PAPER_PRINT_LIMITS.title + 1) })).toThrow();
  });

  it("bounds references on Unicode code points, preserves clusters and rejects malformed surrogate halves", () => {
    const reference = "🙂".repeat(PAPER_PRINT_LIMITS.text);
    expect(buildExamPaperPrintDocument({ papers: [{ ...hindi, text: reference }] })).toContain(`${PAPER_PRINT_LIMITS.text} Unicode code points`);
    expect(() => buildExamPaperPrintDocument({ papers: [{ ...hindi, text: reference + "अ" }] })).toThrow("reference text");
    expect(() => buildExamPaperPrintDocument({ papers: [{ ...hindi, text: "क\uD800" }] })).toThrow("reference text");
    expect(() => buildExamPaperPrintDocument({ papers: [{ ...hindi, title: "\uDC00" }] })).toThrow("paper title");
    expect(buildExamPaperPrintDocument({ papers: [{ ...hindi, text: "क्षि क़ 🙂" }] })).toContain("क्षि क़ 🙂");
  });

  it("keeps private text explicitly local and distinguishes original references from mistake drills", () => {
    const html = buildExamPaperPrintDocument({ papers: [{ ...english, kind: "private-custom-practice" }, { ...hindi, kind: "mistake-drill" }] });
    expect(html).toContain("Private custom practice");
    expect(html).toContain("Focused mistake drill");
    expect(html).not.toContain("authentic previous-year paper");
  });

  it("allows bundled fonts only, rejecting remote, credentialed, executable and query-bearing assets", () => {
    expect(buildExamPaperPrintDocument({ papers: [english], fonts })).toContain('url("http://localhost:5173/workstation/regular.woff2")');
    const credentialed = new URL("http://localhost:5173/font.woff2"); credentialed.username = "synthetic-user"; credentialed.password = "dummy";
    const invalid = ["https://remote.invalid/font.woff2", "//remote.invalid/font.woff2", "javascript:alert(1)", "data:font/woff2;base64,AAAA", credentialed.href, "/workstation/script.js", "/workstation/font.woff2?private=synthetic", "/workstation/font.woff2#fragment"];
    for (const regular of invalid) expect(() => buildExamPaperPrintDocument({ papers: [english], fonts: { ...fonts, regular } })).toThrow("same-origin paper fonts");
    expect(() => buildExamPaperPrintDocument({ papers: [english], fonts: { ...fonts, origin: "file:///local/paper" } })).toThrow();
  });
});

describe("explicit local print preparation", () => {
  it("delegates the explicit request and abort signal to the existing isolated-print lifecycle", async () => {
    const request = vi.spyOn(reportPrint, "printExamReportDocument").mockResolvedValue();
    const html = buildExamPaperPrintDocument({ papers: [english] });
    const controller = new AbortController();
    expect(request).not.toHaveBeenCalled();
    await printExamPaperDocument(html, controller.signal);
    expect(request).toHaveBeenCalledExactlyOnceWith(html, controller.signal);
  });

  it("waits for Latin regular/semibold and Hindi font faces without opening a print dialog", async () => {
    const load = vi.fn(() => Promise.resolve([]));
    const target = { fonts: { load, ready: Promise.resolve() } } as unknown as Pick<Document, "fonts">;
    await waitForExamPaperFonts(target);
    expect(load).toHaveBeenCalledTimes(3);
    expect(load).toHaveBeenCalledWith('400 12px ReportDevanagari', "हिन्दी भारत");
  });

  it("cancels pending fonts promptly and clears its deadline timer", async () => {
    vi.useFakeTimers();
    const target = { fonts: { load: vi.fn(() => new Promise<never>(() => {})), ready: Promise.resolve() } } as unknown as Pick<Document, "fonts">;
    const controller = new AbortController();
    const task = waitForExamPaperFonts(target, controller.signal);
    const rejection = expect(task).rejects.toMatchObject({ name: "AbortError" });
    controller.abort(); await rejection;
    expect(vi.getTimerCount()).toBe(0);
    await expect(waitForExamPaperFonts(target, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("surfaces font failure and bounds a stalled preview", async () => {
    vi.useFakeTimers();
    const failed = { fonts: { load: vi.fn(() => Promise.reject(new Error("Synthetic font failure"))), ready: Promise.resolve() } } as unknown as Pick<Document, "fonts">;
    await expect(waitForExamPaperFonts(failed)).rejects.toThrow("Synthetic font failure");
    expect(vi.getTimerCount()).toBe(0);
    const stalled = { fonts: { load: vi.fn(() => new Promise<never>(() => {})), ready: Promise.resolve() } } as unknown as Pick<Document, "fonts">;
    const task = waitForExamPaperFonts(stalled);
    const rejection = expect(task).rejects.toThrow("did not finish loading");
    await vi.advanceTimersByTimeAsync(12_000); await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("renders a labelled sandboxed preview with an explicit disabled print action before font readiness", () => {
    const request = vi.spyOn(reportPrint, "printExamReportDocument").mockResolvedValue();
    const html = renderToStaticMarkup(createElement(ExamPaperPrintPreview, { papers: [english], onClose() {} }));
    expect(html).toContain("<dialog");
    expect(html).toContain("aria-labelledby=");
    expect(html).toContain("aria-describedby=");
    expect(html).toContain('sandbox="allow-same-origin allow-modals"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).toContain('aria-label="Close practice sheet preview"');
    expect(html).toContain('disabled=""');
    expect(request).not.toHaveBeenCalled();
  });
});
