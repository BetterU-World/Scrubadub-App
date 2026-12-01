import { isDemoModeEnabled } from "../demo/demoRoute";
import { getCapabilityShowcasePath, type PublicCapability } from "./productRegistry";

export const showcasePath = "/showcase";
export const trialPath = "/get-started";

export function showcaseDestination(id: PublicCapability["id"]) {
  const enabled = isDemoModeEnabled(import.meta.env.VITE_ENABLE_DEMO_MODE);
  return getCapabilityShowcasePath(id, enabled) ?? showcasePath;
}
