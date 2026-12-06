// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { getFunctionName } from "convex/server";
import i18n from "@/i18n";
import { PublicReviewPage } from "./PublicReviewPage";
import {
  ReviewCollection,
  reviewCollectionUrl,
} from "@/components/owner/ReviewCollection";
import {
  ClientServicesPage,
  ClientServicesPresentation,
} from "../client/ClientServicesPage";
const state = vi.hoisted(() => ({
  collection: { publicId: "a".repeat(40), enabled: false, eligible: true },
  company: {
    companyName: "Synthetic company",
    companyLogoUrl: null,
    refreshAt: Date.now() + 30000,
  } as any,
  services: { current: [], upcoming: [], recent: [] } as any,
  mutate: vi.fn(),
  copy: vi.fn(),
}));
vi.mock("convex/react", () => ({
  useQuery: (reference: any) => {
    const name = getFunctionName(reference);
    return name.includes("getPublicCompany")
      ? state.company
      : name.includes("getCollection")
        ? state.collection
        : state.services;
  },
  useMutation: (reference: any) => (args: any) =>
    state.mutate(getFunctionName(reference), args),
}));
vi.mock("wouter", () => ({ useParams: () => ({ publicId: "a".repeat(40) }) }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { role: "owner" }, sessionToken: "owner" }),
}));
vi.mock("@/hooks/useClientAuth", () => ({
  useClientAuth: () => ({
    clientUserId: "client-id",
    sessionToken: "client-session",
  }),
}));
vi.mock("@/components/client/ClientPortalPage", () => ({
  ClientPortalPage: ({ children }: any) => createElement("div", null, children),
  ClientPortalSection: ({ children }: any) =>
    createElement("section", null, children),
  formatClientDate: () => "Date",
}));
vi.mock("@/components/ui/DialogShell", () => ({
  DialogShell: ({ open, children }: any) =>
    open ? createElement("section", { role: "dialog" }, children) : null,
}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  state.mutate.mockReset().mockResolvedValue({ ok: true });
  state.copy.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: state.copy },
  });
  state.collection = {
    publicId: "a".repeat(40),
    enabled: false,
    eligible: true,
  };
  state.company = {
    companyName: "Synthetic company",
    companyLogoUrl: null,
    refreshAt: Date.now() + 30000,
  };
  state.services = { current: [], upcoming: [], recent: [] };
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  await i18n.changeLanguage("en");
});
const render = async (component: any, props = {}) => {
  await act(async () => root.render(createElement(component, props)));
};
const click = async (element: Element) => {
  await act(async () => (element as HTMLElement).click());
};
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const submit = async () => {
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
};
describe("universal review interfaces", () => {
  it.each(["en", "es"])(
    "shows stable collection actions and source-independent availability in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      await render(ReviewCollection);
      const link =
        container.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
      expect(link.href).toBe(reviewCollectionUrl("a".repeat(40)));
      expect(link.rel).toContain("noopener");
      expect(container.textContent).toContain(i18n.t("reviews.disabled"));
      await click(
        [...container.querySelectorAll("button")].find(
          (b) => b.textContent === i18n.t("requests.copyLink"),
        )!,
      );
      expect(state.copy).toHaveBeenCalledWith(link.href);
      expect(container.textContent).toContain(i18n.t("requests.copied"));
      await click(
        [...container.querySelectorAll("button")].find(
          (b) => b.textContent === i18n.t("reviews.enable"),
        )!,
      );
      expect(state.mutate).toHaveBeenCalledWith(
        "reviews:setCollectionEnabled",
        { sessionToken: "owner", enabled: true },
      );
    },
  );
  it("supports disable and keeps inactive collection URLs copyable without claiming availability", async () => {
    state.collection.enabled = true;
    state.collection.eligible = false;
    await render(ReviewCollection);
    const disable = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === i18n.t("reviews.disable"),
    )!;
    expect(disable.disabled).toBe(false);
    await click(disable);
    expect(state.mutate).toHaveBeenCalledWith("reviews:setCollectionEnabled", {
      sessionToken: "owner",
      enabled: false,
    });
    expect(container.textContent).toContain(i18n.t("reviews.ineligible"));
  });
  it("does not claim clipboard success on failure", async () => {
    state.copy.mockRejectedValue(new Error("denied"));
    await render(ReviewCollection);
    await click(
      [...container.querySelectorAll("button")].find(
        (b) => b.textContent === i18n.t("requests.copyLink"),
      )!,
    );
    expect(container.textContent).toContain(i18n.t("reviews.copyFailed"));
    expect(container.textContent).not.toContain(i18n.t("requests.copied"));
  });
  it.each(["en", "es"])(
    "submits public unverified feedback privately by default in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      await render(PublicReviewPage);
      expect(container.textContent).toContain("Synthetic company");
      expect(container.textContent).toContain(
        i18n.t("reviews.publicUnverified"),
      );
      expect(
        container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
          .checked,
      ).toBe(false);
      expect(
        container.querySelector<HTMLInputElement>("#feedback-name")!.required,
      ).toBe(true);
      await type(container.querySelector("#feedback-name")!, "Reviewer");
      await click(container.querySelectorAll("button[aria-pressed]")[3]);
      await submit();
      expect(state.mutate).toHaveBeenCalledWith(
        "reviews:submitPublic",
        expect.objectContaining({
          publicId: "a".repeat(40),
          browserKey: expect.stringMatching(/^[a-f0-9]{32}$/),
          submissionKey: expect.stringMatching(/^[a-f0-9]{32}$/),
          rating: 4,
          contactName: "Reviewer",
          publicationConsent: false,
          website: "",
        }),
      );
      expect(container.querySelector('[role="status"]')?.textContent).toContain(
        i18n.t("publicFeedback.thanks"),
      );
    },
  );
  it("renders unavailable collection without a submission form", async () => {
    state.company = null;
    await render(PublicReviewPage);
    expect(container.textContent).toContain(i18n.t("reviews.unavailable"));
    expect(container.querySelector("form")).toBeNull();
  });
  it("presents submitted and ineligible service states with an actionable approved-service button", async () => {
    const review = vi.fn();
    await render(ClientServicesPresentation, {
      data: {
        current: [],
        upcoming: [],
        recent: [
          { _id: "submitted", status: "approved", reviewSubmitted: true },
          { _id: "available", status: "approved", reviewAvailable: true },
          { _id: "unavailable", status: "approved" },
        ],
      },
      onReview: review,
    });
    expect(container.textContent).toContain(i18n.t("reviews.submitted"));
    expect(container.textContent).toContain(
      i18n.t("reviews.serviceUnavailable"),
    );
    const buttons = container.querySelectorAll("button");
    expect(buttons).toHaveLength(1);
    await click(buttons[0]);
    expect(review).toHaveBeenCalledWith(
      expect.objectContaining({ _id: "available" }),
    );
  });
  it("reviews inside the authenticated portal using session and canonical job, without public tokens", async () => {
    state.services = {
      current: [],
      upcoming: [],
      recent: [
        {
          _id: "job-id",
          providerName: "Synthetic provider",
          status: "approved",
          reviewAvailable: true,
        },
      ],
    };
    await render(ClientServicesPage);
    await click(
      [...container.querySelectorAll("button")].find(
        (b) => b.textContent === i18n.t("reviews.reviewService"),
      )!,
    );
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.querySelector("#feedback-name")).toBeNull();
    await click(container.querySelectorAll("button[aria-pressed]")[4]);
    await submit();
    expect(state.mutate).toHaveBeenCalledWith(
      "reviews:submitService",
      expect.objectContaining({
        clientUserId: "client-id",
        sessionToken: "client-session",
        jobId: "job-id",
        rating: 5,
        publicationConsent: false,
      }),
    );
    expect(state.mutate.mock.calls[0][1]).not.toHaveProperty("publicId");
    expect(state.mutate.mock.calls[0][1]).not.toHaveProperty("token");
  });
});
