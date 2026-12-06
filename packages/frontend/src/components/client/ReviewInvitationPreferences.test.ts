// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { getFunctionName } from "convex/server";
import i18n from "@/i18n";
import { ReviewInvitationPreferences } from "./ReviewInvitationPreferences";
const state = vi.hoisted(() => ({ rows: [] as any[], mutate: vi.fn() }));
vi.mock("convex/react", () => ({
  useQuery: () => state.rows,
  useMutation: (ref: any) => (args: any) =>
    state.mutate(getFunctionName(ref), args),
}));
vi.mock("@/hooks/useClientAuth", () => ({
  useClientAuth: () => ({ clientUserId: "client", sessionToken: "session" }),
}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  state.rows = [
    {
      companyId: "company",
      companyName: "Synthetic Company",
      granted: false,
      suppressed: false,
    },
  ];
  state.mutate.mockReset().mockResolvedValue(null);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  await i18n.changeLanguage("en");
});
describe("invitation customer preference", () => {
  it.each(["en", "es"])(
    "records explicit optional opt-in separately from publication consent in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      await act(async () =>
        root.render(createElement(ReviewInvitationPreferences)),
      );
      expect(
        (container.querySelector("input") as HTMLInputElement).checked,
      ).toBe(false);
      expect(container.textContent).toContain(
        i18n.t("reviewDelivery.permissionCopy"),
      );
      await act(async () =>
        (container.querySelector("input") as HTMLInputElement).click(),
      );
      expect(state.mutate).toHaveBeenCalledWith(
        "reviewInvitationPreferences:setPreference",
        {
          clientUserId: "client",
          sessionToken: "session",
          companyId: "company",
          granted: true,
        },
      );
      expect(state.mutate.mock.calls[0][1]).not.toHaveProperty(
        "publicationConsent",
      );
    },
  );
  it("cannot remove provider suppression by granting preference", async () => {
    state.rows[0].suppressed = true;
    await act(async () =>
      root.render(createElement(ReviewInvitationPreferences)),
    );
    expect(
      (container.querySelector("input") as HTMLInputElement).disabled,
    ).toBe(true);
    expect(container.textContent).toContain(
      i18n.t("reviewDelivery.providerSuppressed"),
    );
  });
  it("still allows revocation when a granted mailbox is provider-suppressed", async () => {
    state.rows[0].suppressed = true;
    state.rows[0].granted = true;
    await act(async () =>
      root.render(createElement(ReviewInvitationPreferences)),
    );
    const input = container.querySelector("input") as HTMLInputElement;
    expect(input.disabled).toBe(false);
    await act(async () => input.click());
    expect(state.mutate).toHaveBeenCalledWith(
      "reviewInvitationPreferences:setPreference",
      expect.objectContaining({ granted: false }),
    );
  });
});
