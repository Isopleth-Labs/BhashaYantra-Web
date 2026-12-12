import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/data/supabase/authenticated-api", () => ({ invokeAuthenticatedFunction: mocks.invoke }));
vi.mock("@/domain/accounts/device-license", async (importOriginal) => {
  const domain = await importOriginal<typeof import("@/domain/accounts/device-license")>();
  return { ...domain, createDeviceRegistration: async () => ({ deviceHash: "synthetic-device-hash", deviceLabel: "Browser workstation" }) };
});

import { registerCurrentDevice } from "./device-licensing";

const response = { allowed: true, activeDevices: 1, allowedDevices: 1, newRegistration: false };

describe("authenticated device registration boundary", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("accepts an explicit well-formed server decision without coercing it", async () => {
    mocks.invoke.mockResolvedValueOnce(response);
    expect(await registerCurrentDevice()).toEqual(response);
    expect(mocks.invoke).toHaveBeenCalledWith("register-device", {
      deviceHash: "synthetic-device-hash", deviceLabel: "Browser workstation",
    });
    const denied = { ...response, allowed: false, newRegistration: false };
    mocks.invoke.mockResolvedValueOnce(denied);
    expect((await registerCurrentDevice()).allowed).toBe(false);
  });

  it.each([
    null, undefined, [], {},
    { ...response, allowed: "false" },
    { ...response, allowed: 1 },
    { ...response, activeDevices: -1 },
    { ...response, activeDevices: 0.5 },
    { ...response, activeDevices: Number.NaN },
    { ...response, activeDevices: Number.MAX_SAFE_INTEGER + 1 },
    { ...response, allowedDevices: 0 },
    { ...response, allowedDevices: "1" },
    { ...response, newRegistration: "true" },
  ])("rejects malformed server results instead of granting access (%j)", async (body) => {
    mocks.invoke.mockResolvedValueOnce(body);
    await expect(registerCurrentDevice()).rejects.toThrow("Device licence could not be verified");
  });

  it("propagates a failed authenticated request", async () => {
    mocks.invoke.mockRejectedValueOnce(new Error("Synthetic authentication failure"));
    await expect(registerCurrentDevice()).rejects.toThrow("Synthetic authentication failure");
  });
});
