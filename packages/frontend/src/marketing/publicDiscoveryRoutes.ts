import { getPublicCapabilities, industrySolutions, type PublicCapability } from "./productRegistry.js";

export const platformPath = "/marketing/platform";
export const solutionsPath = "/marketing/solutions";
export const liveCapabilities = getPublicCapabilities();
export type CapabilityId = PublicCapability["id"];
export type IndustryId = keyof typeof industrySolutions;

export function capabilityPath(id: CapabilityId) {
  return `${platformPath}/${id}`;
}

export function solutionPath(id: IndustryId) {
  return `${solutionsPath}/${id}`;
}

export const solutionIds = Object.keys(industrySolutions) as IndustryId[];

export type PublicDiscoveryRoute =
  | { kind: "platform" | "solutions" }
  | { kind: "capability"; capability: PublicCapability }
  | { kind: "solution"; industry: IndustryId };

export function resolvePublicDiscoveryRoute(pathname: string): PublicDiscoveryRoute | undefined {
  const path = pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (path === platformPath) return { kind: "platform" };
  if (path === solutionsPath) return { kind: "solutions" };
  const capability = liveCapabilities.find(({ id }) => path === capabilityPath(id));
  if (capability) return { kind: "capability", capability };
  const industry = solutionIds.find((id) => path === solutionPath(id));
  if (industry) return { kind: "solution", industry };
}
