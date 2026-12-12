import { afterEach, describe, expect, it, vi } from "vitest";

import * as policyRegistry from "@/domain/training/exam-policy-provenance";
import { EXAM_PROFILES } from "@/domain/training/exam-profiles";
import { createExamResultSnapshot, type ExamResultInput } from "@/domain/training/exam-result";
import { createExamReportPrintDocument, escapePrintText, printExamReportDocument, PRINT_WORD_ROW_LIMIT, type ExamReportPrintOptions } from "./exam-result-print";

const english = EXAM_PROFILES.find(profile => profile.id === "general-english")!;
const fontAssets = { regular: "/workstation/regular.woff2", semibold: "/workstation/semibold.woff2", devanagari: "/workstation/devanagari.woff2", origin: "http://localhost:5173" };

function snapshot(overrides: Partial<ExamResultInput> = {}) {
  return createExamResultSnapshot({
    profile: english, layoutId: "english-qwerty", expectedText: "one two three four", actualText: "one two", sourceText: "one two",
    elapsedSeconds: 42.125, configuredDurationSeconds: 300, corrections: 2, endReason: "submitted", attemptId: "full-attempt-2026-10-12-123456789",
    completedAt: "2026-10-12T07:30:00.000Z", paperNumber: 2, policyVersion: "frozen-policy-2026.v3", experienceMode: "practice", ...overrides,
  });
}

function documentFor(overrides: Partial<ExamReportPrintOptions> = {}) {
  return createExamReportPrintDocument({ result: snapshot(), candidateName: "Local candidate", candidateId: "CANDIDATE-001", layoutName: "English QWERTY", paperTitle: "Original practice paper", fonts: fontAssets, ...overrides });
}

// Construct explicit synthetic user-info at runtime: exercises rejection
// without checking a credential-bearing URL literal into the repository.
function credentialedFixture(value: string) {
  const url = new URL(value);
  url.username = "synthetic-user";
  url.password = "dummy";
  return url.href;
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllTimers(); vi.useRealTimers(); });

function printEnvironment(fontFailure = false) {
  const listeners = new Map<string, () => void>();
  const printListeners = new Map<string, () => void>();
  const loadFont = vi.fn(() => fontFailure ? Promise.reject(new Error("Synthetic font failure")) : Promise.resolve([]));
  const printWindow = { addEventListener: vi.fn((type: string, callback: () => void) => printListeners.set(type, callback)), focus: vi.fn(), print: vi.fn() };
  const previousFocus = { isConnected: true, focus: vi.fn() };
  const frame = { title: "", srcdoc: "", referrerPolicy: "", tabIndex: 0, style: { cssText: "" },
    contentWindow: printWindow, contentDocument: { fonts: { load: loadFont, ready: Promise.resolve() } },
    setAttribute: vi.fn(), remove: vi.fn(), addEventListener: vi.fn((type: string, callback: () => void) => listeners.set(type, callback)),
  };
  vi.useFakeTimers();
  vi.stubGlobal("document", { activeElement: previousFocus, createElement: vi.fn(() => frame), body: { append: vi.fn(() => queueMicrotask(() => listeners.get("load")?.())) } });
  vi.stubGlobal("requestAnimationFrame", (callback: (time: number) => void) => { callback(0); return 1; });
  return { frame, printWindow, loadFont, printListeners, previousFocus };
}

describe("isolated print request lifecycle", () => {
  it("waits for all three bundled font faces and requests only the report frame", async () => {
    const { frame, printWindow, loadFont, printListeners, previousFocus } = printEnvironment();
    const html = documentFor();
    await printExamReportDocument(html);
    expect(frame.srcdoc).toBe(html);
    expect(frame.setAttribute).toHaveBeenCalledWith("sandbox", "allow-same-origin allow-modals");
    expect(frame.referrerPolicy).toBe("no-referrer");
    expect(loadFont).toHaveBeenCalledTimes(3);
    expect(printWindow.print).toHaveBeenCalledTimes(1);
    printListeners.get("afterprint")?.();
    expect(frame.remove).toHaveBeenCalledOnce();
    expect(previousFocus.focus).toHaveBeenCalledWith({ preventScroll: true });
    vi.advanceTimersByTime(300_000);
    expect(frame.remove).toHaveBeenCalledOnce();
  });

  it("removes a failed font document without requesting a printer", async () => {
    const { frame, printWindow } = printEnvironment(true);
    await expect(printExamReportDocument(documentFor())).rejects.toThrow("Synthetic font failure");
    expect(printWindow.print).not.toHaveBeenCalled();
    expect(frame.remove).toHaveBeenCalledOnce();
  });

  it("cleans up when a browser rejects the print request", async () => {
    const { frame, printWindow } = printEnvironment();
    printWindow.print.mockImplementation(() => { throw new Error("Synthetic print rejection"); });
    await expect(printExamReportDocument(documentFor())).rejects.toThrow("Synthetic print rejection");
    expect(frame.remove).toHaveBeenCalledOnce();
  });

  it("expires the off-screen frame when afterprint is absent or cancelled", async () => {
    const { frame } = printEnvironment();
    await printExamReportDocument(documentFor());
    expect(frame.remove).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300_000);
    expect(frame.remove).toHaveBeenCalledOnce();
  });

  it("refuses an already cancelled request without creating or focusing a document", async () => {
    const { frame, printWindow } = printEnvironment();
    const controller = new AbortController(); controller.abort();
    await expect(printExamReportDocument(documentFor(), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(frame.srcdoc).toBe("");
    expect(printWindow.focus).not.toHaveBeenCalled();
    expect(printWindow.print).not.toHaveBeenCalled();
  });

  it("cancels pending fonts and never prints a report that has been left", async () => {
    const { frame, printWindow, loadFont, previousFocus } = printEnvironment();
    loadFont.mockImplementationOnce(() => new Promise<never>(() => {}));
    const controller = new AbortController();
    const task = printExamReportDocument(documentFor(), controller.signal);
    await vi.waitFor(() => expect(loadFont).toHaveBeenCalledTimes(3));
    controller.abort();
    await expect(task).rejects.toMatchObject({ name: "AbortError" });
    expect(frame.remove).toHaveBeenCalledOnce();
    expect(printWindow.print).not.toHaveBeenCalled();
    expect(previousFocus.focus).toHaveBeenCalledOnce();
  });

  it("does not restore a button removed by a new test or report close", async () => {
    const { printListeners, previousFocus } = printEnvironment();
    await printExamReportDocument(documentFor());
    previousFocus.isConnected = false;
    printListeners.get("afterprint")?.();
    expect(previousFocus.focus).not.toHaveBeenCalled();
  });

  it("does not steal focus if the user moved to another control before fallback cleanup", async () => {
    const { previousFocus } = printEnvironment();
    await printExamReportDocument(documentFor());
    Object.defineProperty(document, "activeElement", { value: { isConnected: true, focus: vi.fn() }, configurable: true });
    vi.advanceTimersByTime(300_000);
    expect(previousFocus.focus).not.toHaveBeenCalled();
  });
});

describe("isolated A4 exam result document", () => {
  it("escapes user-controlled metadata and word cells without damaging Hindi or emoji", () => {
    const unsafe = '<script>alert("unsafe")</script> & हिन्दी 🙂';
    const result = snapshot({ expectedText: unsafe, actualText: unsafe, sourceText: unsafe });
    const html = documentFor({ result, candidateName: unsafe, candidateId: '<img src="https://remote.invalid/track">', paperTitle: unsafe, includeWordReview: true });
    expect(html).toContain("&lt;script&gt;alert(&quot;unsafe&quot;)&lt;/script&gt;");
    expect(html).toContain("हिन्दी");
    expect(html).toContain("🙂");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(escapePrintText('&<>"\'')).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("prints full identity, frozen versions, separate Unicode/word/grapheme units and precise timing", () => {
    const result = snapshot();
    const html = documentFor({ result });
    expect(html).toContain(result.attemptId);
    expect(html).toContain(result.completedAt);
    expect(html).toContain(result.policyVersion);
    expect(html).toContain(result.scoringVersion);
    expect(html).toContain("Correct equivalent WPM");
    expect(html).toContain("Correct actual-word WPM");
    expect(html).toContain("Typed graphemes / backspace actions");
    expect(html).toContain("not physical key presses");
    expect(html).toContain("42.125 seconds");
    expect(html).toContain("configured duration 300 seconds");
    expect(html).toContain("Submitted before configured deadline");
    expect(html).toContain("Early submission is recorded explicitly");
    expect(html).toContain(result.measuredSpeedRaw.toFixed(3));
    expect(html).toContain("not an official result or certificate");
    expect(html).not.toContain('class="appendix');
  });

  it("omits raw reference/source passage and interactive shell content from the default PDF", () => {
    const privateMarker = "PRIVATE-CUSTOM-PASSAGE-NOT-A-METRIC";
    const html = documentFor({ result: snapshot({ expectedText: `${privateMarker} later tail`, actualText: privateMarker, sourceText: privateMarker }) });
    expect(html).not.toContain(privateMarker);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("role=\"tab");
    expect(html).not.toContain("exam-report-gauge");
    expect(html).toContain("size:A4");
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("font-src 'self'");
    expect(html).toContain("No upload, official assessment, signature or certificate");
  });

  it("accepts bundled same-origin WOFF2 assets and rejects remote, credentialed and non-font URLs", () => {
    expect(documentFor()).toContain('url("http://localhost:5173/workstation/regular.woff2")');
    for (const regular of ["https://remote.invalid/font.woff2", "http://localhost:5173.evil.invalid/font.woff2", "data:font/woff2;base64,AAAA", "javascript:alert(1)", credentialedFixture("http://localhost:5173/font.woff2"), "/workstation/report.js"]) {
      expect(() => documentFor({ fonts: { ...fontAssets, regular } }), regular).toThrow("Only bundled same-origin report fonts are allowed");
    }
    expect(() => documentFor({ fonts: { ...fontAssets, origin: "file:///private/report" } })).toThrow();
  });

  it("renders invalid source URL as escaped text only, while preserving valid fact-scoped HTTPS citations", () => {
    const original = policyRegistry.getExamPolicyProvenance(english);
    vi.spyOn(policyRegistry, "getExamPolicyProvenance").mockReturnValue({
      ...original,
      sources: [
        { id: "unsafe", label: '<img src=x onerror="alert(1)">', url: "javascript:alert(1)", locator: "not an authority", availability: "not-retrieved" },
        { id: "http", label: "Insecure source", url: "http://example.org/paper.pdf", locator: "not retrieved", availability: "not-retrieved" },
        { id: "credentialed", label: "Credentialed source", url: credentialedFixture("https://example.org/paper.pdf"), locator: "not retrieved", availability: "not-retrieved" },
        { id: "safe", label: "Official source", url: "https://example.org/notice.pdf", locator: "Page 2; rules only", availability: "reviewed" },
      ],
    });
    const html = documentFor();
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('href="http://example.org');
    expect(html).not.toContain(credentialedFixture("https://example.org/paper.pdf"));
    expect(html).toContain('href="https://example.org/notice.pdf"');
    expect(html).toContain("Page 2; rules only / reviewed");
  });

  it("bounds appendix rows, excludes all pending-tail rows and retains attempted omission/extra statuses", () => {
    const result = snapshot({ expectedText: `one two three ${Array.from({ length: 300 }, (_, index) => `pending-${index}`).join(" ")}`, actualText: "one three extra", sourceText: "one three extra" });
    const rows = [
      { kind: "omitted" as const, expected: "missing-reference" },
      { kind: "extra" as const, actual: "typed-extra" },
      ...Array.from({ length: PRINT_WORD_ROW_LIMIT + 12 }, (_, index) => ({ kind: "correct" as const, expected: `attempted-${index}`, actual: `attempted-${index}` })),
      { kind: "pending" as const, expected: "TAIL-SHOULD-NOT-PRINT" },
    ];
    const html = documentFor({ result: { ...result, wordReview: rows }, includeWordReview: true });
    expect(html).toContain(`Showing ${PRINT_WORD_ROW_LIMIT} of ${PRINT_WORD_ROW_LIMIT + 14} non-pending comparison rows`);
    expect(html).toContain("missing-reference");
    expect(html).toContain("typed-extra");
    expect(html).toContain("<td>omitted</td>");
    expect(html).toContain("<td>extra</td>");
    expect(html).not.toContain("TAIL-SHOULD-NOT-PRINT");
    expect(html).not.toContain("attempted-59");
    expect(html).toContain("Totals above include every row");
  });

  it("bounds overlong word cells on Unicode code-point boundaries and labels excerpts accurately", () => {
    const longWord = "🙂".repeat(120);
    const html = documentFor({ result: snapshot({ expectedText: longWord, actualText: longWord, sourceText: longWord }), includeWordReview: true });
    expect(html).toContain(`${"🙂".repeat(90)}…`);
    expect(html).not.toContain(longWord);
    expect(html).toContain("Cells longer than 90 Unicode code points are excerpts");
  });

  it("keeps Hindi text readable in the optional local appendix with a bundled Devanagari font", () => {
    const profile = EXAM_PROFILES.find(item => item.id === "general-hindi")!;
    const html = documentFor({ result: snapshot({ profile, layoutId: "inscript", expectedText: "भारत की भाषा", actualText: "भारत की", sourceText: "भारत की" }), layoutName: "Inscript", includeWordReview: true });
    expect(html).toContain("ReportDevanagari");
    expect(html).toContain('lang="hi">भारत</td>');
    expect(html).toContain("Inscript / Hindi");
    expect(html).not.toContain('lang="hi">भाषा</td>');
  });

  it("uses the frozen RSSB marks and explicitly limits qualification to this language speed paper", () => {
    const profile = EXAM_PROFILES.find(item => item.id === "rssb-2024-english-speed")!;
    const text = "word ".repeat(180).trim();
    const result = snapshot({ profile, expectedText: text, actualText: text, sourceText: text, elapsedSeconds: 600, configuredDurationSeconds: 600, endReason: "expired", experienceMode: "exam" });
    const html = documentFor({ result });
    expect(html).toContain("9.000 / 25 marks");
    expect(html).toContain("does not certify the other language");
    expect(html).toContain("Time expired");
    expect(html).toContain("configured-duration");
    expect(html).not.toContain("Early submission is recorded explicitly");
  });

  it("records DDA positional penalty and its exact denominator without calling source units hardware presses", () => {
    const profile = EXAM_PROFILES.find(item => item.id === "dda-direct-jsa-english")!;
    const result = snapshot({ profile, expectedText: "one two three", actualText: "one three", sourceText: "one three", elapsedSeconds: 600, configuredDurationSeconds: 600, endReason: "expired", experienceMode: "exam" });
    const html = documentFor({ result });
    expect(html).toContain("1 positional wrong words x 10");
    expect(html).toContain("10.000 scoring minutes");
    expect(html).toContain("No mistake allowance");
    expect(html).toContain("position-locked-word-comparison");
    expect(html).toContain("local proxies, not official assessment");
  });

  it("preserves CPCT completed early-submit elapsed-time scoring instead of relabelling it expired", () => {
    const profile = EXAM_PROFILES.find(item => item.id === "cpct-english")!;
    const result = snapshot({ profile, expectedText: "one two three", actualText: "one two three", sourceText: "one two three", elapsedSeconds: 45.5, configuredDurationSeconds: 900, passageCompleted: true, experienceMode: "exam" });
    expect(result.timeBasis).toBe("elapsed-time");
    const html = documentFor({ result });
    expect(html).toContain("Rates use 45.500 seconds; configured duration 900 seconds");
    expect(html).toContain("Submitted before configured deadline");
    expect(html).not.toContain("Time expired");
    expect(html).toContain(result.rawMetrics.netWpm.toFixed(3));
  });
});
