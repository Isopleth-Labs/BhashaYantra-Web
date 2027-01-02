import { describe, expect, it } from "vitest";
import { otpRequestFailureMessage } from "./auth-service-errors";

function serviceError(status: number, error: string, headers: HeadersInit = {}) {
  return { context: new Response(JSON.stringify({ error }), { status, headers }) };
}

describe("safe verification-service feedback", () => {
  it("distinguishes exact CAPTCHA rejection from other authorization failures", async () => {
    const denial = "Complete a fresh security check and try again.";
    expect(await otpRequestFailureMessage(serviceError(403, denial))).toBe(denial);
    expect(await otpRequestFailureMessage(serviceError(401, denial))).toContain("not authorized");
    expect(await otpRequestFailureMessage(serviceError(403, denial + " private detail"))).toContain("not authorized");
    expect(await otpRequestFailureMessage(serviceError(403, "x".repeat(2049)))).toContain("not authorized");
  });
  it("shows a bounded server retry period for rate limiting", async () => {
    expect(await otpRequestFailureMessage(serviceError(429, "unrecognized private provider detail", { "Retry-After": "45" })))
      .toBe("Too many code requests. Wait 45 seconds before requesting another code.");
    expect(await otpRequestFailureMessage(serviceError(429, "Wait 60 seconds before requesting another code")))
      .toContain("Wait 60 seconds");
  });

  it.each(["-10", "900000", "1.5", "Infinity", "Wed, 21 Oct 2037 07:28:00 GMT"])("does not invent a cooldown from unsafe Retry-After %s", async header => {
    expect(await otpRequestFailureMessage(serviceError(429, "unknown", { "Retry-After": header }))).toContain("try again later");
  });

  it("distinguishes an email delivery failure from unavailable verification infrastructure", async () => {
    expect(await otpRequestFailureMessage(serviceError(503, "Verification email could not be sent"))).toContain("email service could not send");
    expect(await otpRequestFailureMessage(serviceError(503, "Service temporarily unavailable"))).toContain("verification service is temporarily unavailable");
  });

  it.each([401, 403])("explains an unauthorized request at status %s without server internals", async status => {
    expect(await otpRequestFailureMessage(serviceError(status, "private service configuration detail"))).toContain("not authorized");
  });

  it("allows only exact known validation messages", async () => {
    expect(await otpRequestFailureMessage(serviceError(400, "Enter a valid email address"))).toBe("Enter a valid email address.");
    const privateText = "private endpoint and provider diagnostics";
    expect(await otpRequestFailureMessage(serviceError(400, privateText))).not.toContain(privateText);
    expect(await otpRequestFailureMessage(null, { error: privateText })).not.toContain(privateText);
  });

  it("bounds JSON body inspection and does not trust string status codes", async () => {
    const largeBody = new Response(JSON.stringify({ error: "Wait 60 seconds before requesting another code", padding: "x".repeat(3_000) }), { status: 429 });
    expect(await otpRequestFailureMessage({ context: largeBody })).toContain("try again later");
    expect(await otpRequestFailureMessage({ context: { status: "429" } })).not.toContain("Too many");
  });

  it("turns fetch failures into safe browser connectivity feedback", async () => {
    expect(await otpRequestFailureMessage({ name: "FunctionsFetchError", message: "private URL" })).toContain("could not be reached from this browser");
    expect(await otpRequestFailureMessage(new TypeError("private URL"))).not.toContain("private URL");
  });
});
