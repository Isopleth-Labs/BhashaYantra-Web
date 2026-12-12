import { invokeAuthenticatedFunction } from "@/data/supabase/authenticated-api";
import { createDeviceRegistration, parseDeviceLicenseResult } from "@/domain/accounts/device-license";

export async function registerCurrentDevice() {
  const registration = await createDeviceRegistration();
  const response = await invokeAuthenticatedFunction<unknown>("register-device", registration);
  const result = parseDeviceLicenseResult(response);
  if (!result) throw new Error("Device licence could not be verified. Try again or contact support.");
  return result;
}
