import { describe, expect, it } from "vitest";
import { runEntryPoint } from "../../demo/entryPointTestHarness";
describe("normal application bootstrap", () => {
  it.each([true, false])("does not mount internal environment markers (production=%s)", async production => {
    const result = await runEntryPoint("/estimates/quick", { production, demo: "false" });
    expect(result.elements).toContain("AppHandoff");
    expect(result.elements).not.toContain("EnvironmentBanner");
  });
});
