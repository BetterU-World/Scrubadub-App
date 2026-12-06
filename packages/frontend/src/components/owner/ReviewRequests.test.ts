// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { getFunctionName } from "convex/server";
import i18n from "@/i18n";
import { ReviewRequests } from "./ReviewRequests";
const state = vi.hoisted(() => ({
  data: null as any,
  role: "owner",
  mutate: vi.fn(),
  queries: [] as any[],
}));
vi.mock("convex/react", () => ({
  useQuery: (_: any, args: any) => {
    state.queries.push(args);
    return args === "skip" ? undefined : state.data;
  },
  useMutation: (ref: any) => (args: any) =>
    state.mutate(getFunctionName(ref), args),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ sessionToken: "owner", user: { role: state.role } }),
}));
vi.mock("@/components/ui/DialogShell", () => ({
  DialogShell: ({ open, children }: any) =>
    open ? createElement("section", { role: "dialog" }, children) : null,
}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  state.role = "owner";
  state.queries = [];
  state.mutate
    .mockReset()
    .mockResolvedValue({ requestId: "id", status: "scheduled" });
  state.data = {
    eligible: true,
    collectionEnabled: true,
    operationalReady: false,
    deliveryActivated: false,
    deliveryBlocker: "operational_activation_required",
    businessReplyTo: "business@example.test",
    enabled: false,
    delayHours: 24,
    candidates: [
      {
        relationshipId: "relationship",
        jobId: "job",
        label: "Synthetic customer",
        email: "synthetic@example.test",
        companyName: "Synthetic Company",
        destination: "/client/services?reviewJob=job",
        language: "es",
        permissionGranted: true,
      },
    ],
    history: [],
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  await i18n.changeLanguage("en");
});
const render = () =>
  act(async () => root.render(createElement(ReviewRequests)));
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const button = (key: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent === i18n.t(key),
  );
const choose = () =>
  act(async () => {
    const s = container.querySelectorAll("select")[1];
    s.value = "job";
    s.dispatchEvent(new Event("change", { bubbles: true }));
  });
function ready() {
  Object.assign(state.data, {
    operationalReady: true,
    deliveryActivated: true,
    deliveryBlocker: "",
  });
}
describe("customer-facing invitation availability", () => {
  it("retains the same Send identity across uncertain responses without exposing diagnostics", async () => {
    ready();
    state.mutate.mockRejectedValueOnce(Error("private provider diagnostic"));
    await render();
    await choose();
    await click(button("reviewDelivery.send")!);
    await click(button("reviewDelivery.confirmSend")!);
    expect(container.querySelector("[role=dialog]")).not.toBeNull();
    expect(container.textContent).not.toContain("private provider diagnostic");
    await click(button("reviewDelivery.confirmSend")!);
    expect(state.mutate.mock.calls[1][1]).toEqual(
      state.mutate.mock.calls[0][1],
    );
  });
  it.each(["en", "es"])(
    "shows upcoming copy and review-link access without unusable controls in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      for (const reason of [
        "operational_activation_required",
        "sender_setup_required",
        "pilot_company_not_authorized",
        "pilot_configuration_required",
      ]) {
        state.data.deliveryBlocker = reason;
        await render();
        expect(container.textContent).toContain(
          i18n.t("reviewDelivery.comingSoon"),
        );
        expect(container.textContent).toContain(
          i18n.t("reviewDelivery.upcomingDescription"),
        );
        expect(container.textContent).toContain(
          i18n.t("reviewDelivery.shareInstead"),
        );
        expect(
          container.querySelector('a[href="#review-collection"]'),
        ).not.toBeNull();
        expect(container.querySelector("button,input,select")).toBeNull();
        for (const key of [
          "setupRequired",
          "operatorActivationRequired",
          "pilotRestricted",
        ])
          expect(container.textContent).not.toContain(
            i18n.t("reviewDelivery." + key),
          );
      }
      expect(state.mutate).not.toHaveBeenCalled();
    },
  );
  it("fails closed for older dashboard responses and hides a previously open Send dialog when readiness is lost", async () => {
    ready();
    await render();
    await choose();
    await click(button("reviewDelivery.send")!);
    expect(container.querySelector("[role=dialog]")).not.toBeNull();
    state.data.operationalReady = false;
    state.data.deliveryBlocker = "sender_setup_required";
    await render();
    expect(container.querySelector("[role=dialog]")).toBeNull();
    expect(button("reviewDelivery.send")).toBeUndefined();
    delete state.data.operationalReady;
    await render();
    expect(container.textContent).toContain(
      i18n.t("reviewDelivery.comingSoon"),
    );
  });
  it.each(["en", "es"])(
    "naturally exposes authorized pilot/general setup and confirmed Send in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      Object.assign(state.data, {
        operationalReady: true,
        deliveryBlocker: "company_activation_required",
      });
      await render();
      expect(container.textContent).not.toContain(
        i18n.t("reviewDelivery.comingSoon"),
      );
      expect(container.querySelector("input,select")).toBeNull();
      expect(button("reviewRequests.prepare")).toBeUndefined();
      await click(button("reviewDelivery.activate")!);
      expect(container.querySelector("[role=dialog]")?.textContent).toContain(
        "business@example.test",
      );
      await click(button("reviewDelivery.confirmActivation")!);
      expect(state.mutate).toHaveBeenCalledWith(
        "reviewInvitationPreferences:activate",
        {
          sessionToken: "owner",
          confirmed: true,
          expectedReplyTo: "business@example.test",
          replyToConfirmed: true,
        },
      );
      ready();
      await render();
      await choose();
      await click(button("reviewDelivery.send")!);
      await click(button("reviewDelivery.confirmSend")!);
      expect(state.mutate).toHaveBeenCalledWith(
        "reviewRequests:requestManual",
        expect.objectContaining({
          confirmed: true,
          sendConfirmed: true,
          expectedEmail: "synthetic@example.test",
        }),
      );
      expect(container.textContent).toContain(i18n.t("reviewDelivery.queued"));
      expect(
        (container.querySelector("input[type=checkbox]") as HTMLInputElement)
          .checked,
      ).toBe(false);
      await click(container.querySelector("input[type=checkbox]")!);
      expect(state.mutate).toHaveBeenCalledWith("reviewRequests:saveSettings", {
        sessionToken: "owner",
        enabled: true,
        delayHours: 24,
      });
    },
  );
  it.each(["en", "es"])(
    "retains actionable Reply-To, permission and pilot-recipient restrictions in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      state.data.deliveryBlocker = "business_reply_to_required";
      state.data.businessReplyTo = null;
      await render();
      expect(container.textContent).toContain(
        i18n.t("reviewDelivery.replyToRequired"),
      );
      expect(
        container.querySelector('a[href="/owner/settings/company"]'),
      ).not.toBeNull();
      expect(button("reviewDelivery.activate")?.disabled).toBe(true);
      ready();
      state.data.candidates[0].permissionGranted = false;
      await render();
      await choose();
      expect(button("reviewDelivery.send")?.disabled).toBe(true);
      expect(container.textContent).toContain(
        i18n.t("reviewDelivery.permissionRequired"),
      );
      state.data.candidates[0].permissionGranted = true;
      state.data.candidates[0].deliveryBlocker =
        "pilot_recipient_not_authorized";
      await render();
      expect(button("reviewDelivery.send")?.disabled).toBe(true);
    },
  );
  it.each([false, true])(
    "preserves accurate history and actionable delivery failures when available=%s",
    async (available) => {
      if (available) ready();
      state.data.history = [
        "scheduled",
        "accepted",
        "delivered",
        "failed",
        "unknown",
        "cancelled",
        "suppressed",
      ].map((status) => ({
        id: status,
        recipientEmail: "synthetic@example.test",
        source: "manual",
        status,
        scheduledAt: Date.now(),
        deliveryAuthorized: true,
        failureReason: status === "failed" ? "provider_failed" : undefined,
      }));
      await render();
      for (const r of state.data.history)
        expect(container.textContent).toContain(
          i18n.t("reviewRequests.status." + r.status),
        );
      expect(container.textContent).toContain(
        i18n.t("reviewDelivery.reason.provider_failed"),
      );
      if (available) {
        await click(button("reviewDelivery.retry")!);
        await click(button("reviewDelivery.confirmRetry")!);
        expect(state.mutate).toHaveBeenCalledWith("reviewRequests:retry", {
          sessionToken: "owner",
          requestId: "failed",
          confirmed: true,
        });
      } else {
        expect(button("reviewDelivery.retry")).toBeUndefined();
        await click(button("common.cancel")!);
        expect(state.mutate).toHaveBeenCalledWith(
          "reviewRequests:cancel",
          expect.objectContaining({ sessionToken: "owner" }),
        );
      }
    },
  );
  it("does not query or expose controls for managers", async () => {
    state.role = "manager";
    await render();
    expect(container.textContent).toBe("");
    expect(state.queries).toEqual(["skip"]);
  });
});
