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
    expect(container.querySelectorAll("button")).toHaveLength(2);
    await click(button("common.cancel"));
    expect(state.mutate).toHaveBeenCalledWith("reviewRequests:cancel", {
      sessionToken: "owner",
      requestId: "request",
    });
  });
});
