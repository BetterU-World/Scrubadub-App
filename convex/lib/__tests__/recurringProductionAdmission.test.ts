import { afterEach, expect, it, vi } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { recurringReleaseApproved, assertRecurringAdmission, assertRecurringReleaseClosed } from "../recurringAdmission";
afterEach(() => vi.unstubAllEnvs());
it("uses the approved source decision independent of deployment identity and environment toggles", () => {
  for (const identity of [undefined, "https://canny-spider-91.convex.cloud", "https://majestic-turtle-198.convex.cloud", "unknown"]) {
    vi.stubEnv("CONVEX_CLOUD_URL", identity); vi.stubEnv("CONVEX_SITE_URL", identity);
    vi.stubEnv("SCRUB_QA_ENABLED", "false"); vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "false");
    expect(recurringReleaseApproved()).toBe(true); expect(() => assertRecurringAdmission()).not.toThrow();
    expect(() => assertRecurringReleaseClosed({ financialContract: {} })).not.toThrow();
  }
});
it("excludes provisioners, clock modules and fixture imports from deployable source", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  for (const file of ["qaFixtures.ts", "qaFixturesInternal.ts", "lib/qaFixture.ts", "lib/qaMonthlyClock.ts"]) expect(existsSync(root + file)).toBe(false);
  const scan = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (["__tests__", "_generated"].includes(entry.name)) continue;
      const path = dir + "/" + entry.name;
      if (entry.isDirectory()) scan(path);
      else if (/\.tsx?$/.test(entry.name)) expect(readFileSync(path, "utf8")).not.toMatch(/test-support|qaMonthlyClock|Bright Harbor|QA Fixture|majestic-turtle-198/);
    }
  }; scan(root);
  const config = JSON.parse(readFileSync(new URL("../../../packages/frontend/vercel.json", import.meta.url), "utf8"));
  expect(config.git.deploymentEnabled["codex/sales-recurring-release"]).toBe(false);
});
