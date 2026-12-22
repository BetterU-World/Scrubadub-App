// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { ProposalCatalogAddOnPicker } from "./ProposalCatalogAddOnPicker";
const state = vi.hoisted(() => ({ failed: false, queried: "" }));
vi.mock("@sentry/react", () => ({ captureException: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: {
      _id: "sales-only",
      role: "manager",
      canManageSalesAndCommercial: true,
    },
    sessionToken: "session",
  }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("convex/react", () => ({
  useQuery: (ref: any) => {
    state.queried = getFunctionName(ref);
    if (state.failed) throw Error("Catalog unavailable");
    return [
      {
        _id: "catalog-line",
        name: "Permitted extra",
        priceCents: 3000,
        pricingMethod: "flat",
        selectionVersion: "abc",
      },
    ];
  },
}));
describe("sales catalog boundary", () => {
  it.each([false, true])(
    "keeps request shell available when catalog read fails=%s",
    async (failed) => {
      state.failed = failed;
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const container = document.createElement("div"),
        root = createRoot(container);
      try {
        await act(async () =>
          root.render(
            createElement(
              "section",
              null,
              createElement("h1", null, "Request shell"),
              createElement(ProposalCatalogAddOnPicker, {
                onAdd: async () => {},
              }),
            ),
          ),
        );
        expect(container.querySelector("h1")?.textContent).toBe(
          "Request shell",
        );
        expect(state.queried).toBe("queries/companyAddOns:forSales");
        if (failed)
          expect(container.querySelector('[role="alert"]')?.textContent).toBe(
            "workspace.catalogFailed",
          );
        else
          expect(
            container.querySelector('option[value="catalog-line"]')
              ?.textContent,
          ).toBe("Permitted extra");
      } finally {
        await act(async () => root.unmount());
        errors.mockRestore();
        vi.unstubAllGlobals();
      }
    },
  );
});
