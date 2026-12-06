// @vitest-environment jsdom
import { createElement } from "react";
import { getFunctionName } from "convex/server";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { FeedbackInboxPage } from "./FeedbackInboxPage";
const mocks = vi.hoisted(() => ({ rows: [] as any[] }));
vi.mock("convex/react", () => ({
  useQuery: (ref: any) =>
    getFunctionName(ref) === "testimonialDisplays:getConfiguration" ? {publicId:null,enabled:false,eligible:true,theme:"light",layout:"cards",limit:6,height:640} : getFunctionName(ref) === "reviewRequests:dashboard"
      ? {
          eligible: true,
          collectionEnabled: false,
          enabled: false,
          delayHours: 24,
          deliveryBlocker: "communication_foundation_required",
          candidates: [],
          history: [],
        }
      : mocks.rows,
  useMutation: () => vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { _id: "owner", role: "owner" },
    sessionToken: "owner",
  }),
}));
vi.mock("@/components/ui/FeedbackProvider", () => ({
  useFeedbackState: () => [null, vi.fn()],
}));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: any) =>
    createElement("a", { href, ...props }, children),
}));
const base = {
  createdAt: 1,
  rating: 4,
  status: "reviewed",
  requesterName: "Client",
  requestSummary: "Request",
};
const consent = {
  publicationConsent: true,
  publicationConsentAt: 1,
  publicationConsentVersion: "testimonial-v1",
  publicationScope: "company_controlled_testimonial_displays",
  publicDisplayName: "A. Customer",
};
describe("Reviews & Feedback owner presentation", () => {
  it.each(["en", "es"])(
    "distinguishes private, consented, selected and legacy feedback with actionable navigation in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      mocks.rows = [
        { ...base, _id: "legacy", featuredOnSite: true },
        { ...base, _id: "private", publicationConsent: false },
        { ...base, ...consent, _id: "consented" },
        { ...base, ...consent, _id: "published", featuredOnSite: true },
      ];
      const doc = new DOMParser().parseFromString(
        renderToStaticMarkup(createElement(FeedbackInboxPage)),
        "text/html",
      );
      expect(doc.querySelector('a[href="/requests"]')).not.toBeNull();
      expect(doc.querySelector('a[href="/site"]')).not.toBeNull();
      for (const key of [
        "legacyConsent",
        "private",
        "consented",
        "published",
        "legacyHelp",
      ])
        expect(doc.body.textContent).toContain(i18n.t("feedback." + key));
      const publishButtons = [...doc.querySelectorAll("button")].filter(
        (b) => b.textContent === i18n.t("feedback.showOnSite"),
      );
      expect(publishButtons).toHaveLength(2);
      expect(publishButtons.map((b) => b.disabled)).toEqual([true, false]);
      expect(doc.body.textContent).toContain("A. Customer");
      expect(doc.body.textContent).toContain(i18n.t("reviewDelivery.comingSoon"));
      expect(doc.querySelector("#review-collection")).not.toBeNull();
      expect(doc.querySelector('a[href="#review-collection"]')).not.toBeNull();
      await i18n.changeLanguage("en");
    },
  );
});
