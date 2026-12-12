import { describe, expect, it, vi } from "vitest";

import { createDeviceRegistration, getOrCreateInstallationId, hashInstallationId } from "@/domain/accounts/device-license";

describe("device licence identity", () => {
  it("reuses one privacy-safe installation id", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    expect(getOrCreateInstallationId(storage)).toBe(getOrCreateInstallationId(storage));
  });

  it("hashes the installation id before transmission", async () => {
    expect(await hashInstallationId("bhashayantra-test-installation")).toBe("cae02d92ca049176f9a22d4632d3efec0feac2a139c80abe4586b073394c850a");
  });

  it("registers a browser installation without identifying it as a Windows desktop", async () => {
    const installationId = "12345678-1234-4234-8234-123456789abc";
    vi.stubGlobal("window", { localStorage: { getItem: () => installationId, setItem: vi.fn() } });
    try {
      expect(await createDeviceRegistration()).toEqual({
        deviceHash: await hashInstallationId(installationId),
        deviceLabel: "BhashaYantra browser workstation",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
