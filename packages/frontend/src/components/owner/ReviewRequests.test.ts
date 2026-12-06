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
    deliveryBlocker: "communication_foundation_required",
    enabled: false,
    delayHours: 24,
    candidates: [
      {
        relationshipId: "relationship",
        jobId: "job",
        label: "Synthetic customer · 2026-12-06",
        email: "synthetic@example.test",
        companyName: "Synthetic Company",
        destination: "/client/services?reviewJob=job",
        language: "es",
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
const render = async () =>
  act(async () => root.render(createElement(ReviewRequests)));
const click = async (el: Element) =>
  act(async () => (el as HTMLElement).click());
const choose = async (value: string) =>
  act(async () => {
    const select = container.querySelectorAll("select")[1];
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
const button = (key: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent === i18n.t(key),
  )!;
describe("owner request preparation", () => {
  it.each(["en", "es"])(
    "requires recipient preview and explicit confirmation without claiming sent in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      await render();
      expect(container.textContent).toContain(i18n.t("reviewRequests.blocked"));
      expect(
        (container.querySelector("input[type=checkbox]") as HTMLInputElement)
          .checked,
      ).toBe(false);
      await choose("job");
      await click(button("reviewRequests.prepare"));
      expect(state.mutate).not.toHaveBeenCalled();
      expect(container.querySelector("[role=dialog]")?.textContent).toContain(
        "synthetic@example.test",
      );
      expect(container.querySelector("[role=dialog]")?.textContent).toContain(
        "Synthetic Company",
      );
      await click(button("reviewRequests.confirm"));
      expect(state.mutate).toHaveBeenCalledWith(
        "reviewRequests:requestManual",
        expect.objectContaining({
          confirmed: true,
          jobId: "job",
          relationshipId: "relationship",
          expectedEmail: "synthetic@example.test",
          language: "es",
        }),
      );
      expect(container.textContent).toContain(
        i18n.t("reviewRequests.prepared"),
      );
      expect(container.querySelector("[role=dialog]")).toBeNull();
    },
  );
  it("retains identical submission identity across uncertain preparation failures and localizes errors", async () => {
    state.mutate.mockRejectedValueOnce(Error("secret internal diagnostic"));
    await render();
    await choose("job");
    await click(button("reviewRequests.prepare"));
    await click(button("reviewRequests.confirm"));
    expect(container.textContent).toContain(i18n.t("reviewRequests.failed"));
    expect(container.textContent).not.toContain("secret internal diagnostic");
    expect(container.querySelector("[role=dialog]")).not.toBeNull();
    await click(button("reviewRequests.confirm"));
    expect(state.mutate.mock.calls[1][1]).toEqual(
      state.mutate.mock.calls[0][1],
    );
  });
  it("does not query or render controls for a manager", async () => {
    state.role = "manager";
    await render();
    expect(container.textContent).toBe("");
    expect(state.queries).toEqual(["skip"]);
  });
  it("shows subscription/collection unavailability and prevents preparing broken links", async () => {
    state.data.eligible = false;
    state.data.collectionEnabled = false;
    state.data.candidates = [];
    await render();
    expect(container.textContent).toContain(
      i18n.t("reviewRequests.unavailable"),
    );
    expect(
      (button("reviewRequests.prepare") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (container.querySelector("input[type=checkbox]") as HTMLInputElement)
        .disabled,
    ).toBe(true);
  });
  it("saves explicit delay and automation opt-in separately from testimonial consent", async () => {
    await render();
    await click(container.querySelector("input[type=checkbox]")!);
    expect(state.mutate).toHaveBeenCalledWith("reviewRequests:saveSettings", {
      sessionToken: "owner",
      enabled: true,
      delayHours: 24,
    });
    expect(container.textContent).toContain(i18n.t("reviewRequests.saved"));
    expect(state.mutate.mock.calls[0][1]).not.toHaveProperty(
      "publicationConsent",
    );
  });
  it("shows blocked/cancelled history without claiming provider acceptance or exposing retry", async () => {
    state.data.history = [
      {
        id: "request",
        recipientEmail: "synthetic@example.test",
        source: "automatic",
        status: "failed",
        scheduledAt: Date.now(),
        failureReason: "communication_foundation_required",
      },
    ];
    await render();
    expect(container.textContent).toContain(
      i18n.t("reviewRequests.status.failed"),
    );
    expect(container.textContent).toContain(
      i18n.t("reviewRequests.retryBlocked"),
    );
    expect(container.querySelectorAll("button")).toHaveLength(3);
    await click(button("common.cancel"));
    expect(state.mutate).toHaveBeenCalledWith("reviewRequests:cancel", {
      sessionToken: "owner",
      requestId: "request",
    });
  });
});
describe("owner invitation delivery confirmation", () => {
  it.each(["en", "es"])(
    "confirms Send explicitly and reports queued rather than delivered in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      state.data.deliveryActivated = true;
      state.data.deliveryBlocker = "";
      state.data.candidates[0].permissionGranted = true;
      await render();
      await choose("job");
      await click(button("reviewDelivery.send"));
      expect(state.mutate).not.toHaveBeenCalled();
      expect(container.querySelector("[role=dialog]")?.textContent).toContain(
        i18n.t("reviewDelivery.sendCopy"),
      );
      await click(button("reviewDelivery.confirmSend"));
      expect(state.mutate).toHaveBeenCalledWith(
        "reviewRequests:requestManual",
        expect.objectContaining({
          sendConfirmed: true,
          confirmed: true,
          expectedEmail: "synthetic@example.test",
        }),
      );
      expect(container.textContent).toContain(i18n.t("reviewDelivery.queued"));
    },
  );
  it("requires a separate owner activation confirmation and never carries automatic enablement", async () => {
    state.data.operationalReady = true;
    state.data.businessReplyTo = "business@example.test";
    state.data.deliveryBlocker = "company_activation_required";
    await render();
    await click(button("reviewDelivery.activate"));
    expect(state.mutate).not.toHaveBeenCalled();
    expect(container.querySelector("[role=dialog]")?.textContent).toContain(
      "business@example.test",
    );
    await click(button("reviewDelivery.confirmActivation"));
    expect(state.mutate).toHaveBeenCalledWith(
      "reviewInvitationPreferences:activate",
      {
        sessionToken: "owner",
        confirmed: true,
        expectedReplyTo: "business@example.test",
        replyToConfirmed: true,
      },
    );
    expect(container.textContent).toContain(i18n.t("reviewDelivery.activated"));
  });
  it.each(["en", "es"])(
    "shows operational readiness, pilot and business-contact guidance accurately in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      state.data.operationalReady = false;
      state.data.deliveryBlocker = "operational_activation_required";
      await render();
      expect(container.textContent).toContain(
        i18n.t("reviewDelivery.operatorActivationRequired"),
      );
      expect(button("reviewDelivery.activate").disabled).toBe(true);
      state.data.deliveryBlocker = "pilot_company_not_authorized";
      await render();
      expect(container.textContent).toContain(
        i18n.t("reviewDelivery.pilotRestricted"),
      );
      state.data.deliveryBlocker = "business_reply_to_required";
      await render();
      expect(container.textContent).toContain(
        i18n.t("reviewDelivery.replyToRequired"),
      );
      expect(
        container.querySelector('a[href="/owner/settings/company"]'),
      ).not.toBeNull();
      state.data.operationalReady = true;
      state.data.deliveryActivated = true;
      state.data.deliveryBlocker = "";
      state.data.businessReplyTo = "business@example.test";
      state.data.candidates[0].permissionGranted = true;
      await render();
      await choose("job");
      expect(container.textContent).toContain(
        i18n.t("reviewDelivery.checksRequired"),
      );
      expect(container.textContent).not.toContain(
        i18n.t("reviewRequests.blocked"),
      );
      expect(button("reviewDelivery.send").disabled).toBe(false);
      state.data.candidates[0].deliveryBlocker =
        "pilot_recipient_not_authorized";
      await render();
      expect(button("reviewDelivery.send").disabled).toBe(true);
      expect(container.textContent).toContain(
        i18n.t("reviewDelivery.pilotRecipientRestricted"),
      );
    },
  );
  it("does not allow Send without an affirmative customer preference", async () => {
    state.data.deliveryActivated = true;
    state.data.deliveryBlocker = "";
    state.data.candidates[0].permissionGranted = false;
    await render();
    await choose("job");
    expect((button("reviewDelivery.send") as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(container.textContent).toContain(
      i18n.t("reviewDelivery.permissionRequired"),
    );
  });
  it("distinguishes accepted, delivered and unknown; retry requires same-key confirmation", async () => {
    state.data.deliveryActivated = true;
    state.data.deliveryBlocker = "";
    state.data.history = [
      {
        id: "accepted",
        recipientEmail: "synthetic@example.test",
        source: "manual",
        scheduledAt: Date.now(),
        status: "accepted",
        deliveryAuthorized: true,
      },
      {
        id: "delivered",
        recipientEmail: "synthetic@example.test",
        source: "manual",
        scheduledAt: Date.now(),
        status: "delivered",
        deliveryAuthorized: true,
      },
      {
        id: "unknown",
        recipientEmail: "synthetic@example.test",
        source: "manual",
        scheduledAt: Date.now(),
        status: "unknown",
        deliveryAuthorized: true,
      },
    ];
    await render();
    for (const status of ["accepted", "delivered", "unknown"])
      expect(container.textContent).toContain(
        i18n.t("reviewRequests.status." + status),
      );
    await click(button("reviewDelivery.retry"));
    expect(state.mutate).not.toHaveBeenCalled();
    await click(button("reviewDelivery.confirmRetry"));
    expect(state.mutate).toHaveBeenCalledWith("reviewRequests:retry", {
      sessionToken: "owner",
      requestId: "unknown",
      confirmed: true,
    });
  });
});
