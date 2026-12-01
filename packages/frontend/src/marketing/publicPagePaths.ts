import { capabilityPath, liveCapabilities, platformPath, solutionIds, solutionPath, solutionsPath } from "./publicDiscoveryRoutes.js";

export const discoveryPaths = [platformPath, ...liveCapabilities.map(({ id }) => capabilityPath(id)), solutionsPath, ...solutionIds.map(solutionPath)];
export const historicalPaths = [
  "/cleaning-business-software", "/airbnb-cleaning-software", "/cleaning-company-management-software",
  "/cleaning-checklist-app", "/janitorial-software", "/maid-service-software",
  "/commercial-cleaning-software", "/house-cleaning-business-software",
] as const;

export const publicPagePaths = ["/", ...discoveryPaths, ...historicalPaths];

export function publicHtmlPath(path: string) {
  return path === "/" ? "/index.html" : `/_public-html${path}.html`;
}
