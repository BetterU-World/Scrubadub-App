// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { BillingSection } from "./BillingSection";
import {
  CancellationFeedback,
  cancellationReasonLabels,
} from "./CancellationFeedback";

const mocks = vi.hoisted(() => ({
  language: "en",
  cancel: vi.fn(),
  save: vi.fn(),
  portal: vi.fn(),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ i18n: { language: mocks.language } }),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { _id: "owner_test", companyId: "company_test", role: "owner" },
    sessionToken: "session_test",
  }),
  getStaffSessionToken: () => "session_test",
}));
vi.mock("@/components/ui/FeedbackProvider", () => ({
  useFeedbackState: () => useState(),
}));
vi.mock("convex/react", () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(ref).includes("ownerCancellation")
      ? null
      : {
          subscriptionStatus: "trialing",
          planName: "Team",
          planPrice: "$64.99",
          currentPeriodEnd: 1900000000000,
        },
  useAction: (ref: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(ref).includes("cancelAutomaticRenewal")
      ? mocks.cancel
      : mocks.portal,
  useMutation: () => mocks.save,
}));
beforeEach(() => {
  mocks.language = "en";
  mocks.cancel.mockReset().mockResolvedValue(null);
  mocks.save.mockReset().mockResolvedValue("feedback_test");
  mocks.portal.mockReset().mockResolvedValue(null);
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => vi.restoreAllMocks());

it("offers all eleven optional localized reasons and a bounded adaptive text field", () => {
  for (const language of ["en", "es"]) {
    mocks.language = language;
    const html = renderToStaticMarkup(
      createElement(CancellationFeedback, {
        value: {
          reason: "missing_features",
          comment: "<script>unsafe</script>",
        },
        onChange: () => {},
        disabled: false,
      }),
    );
    expect(Object.keys(cancellationReasonLabels)).toHaveLength(11);
    expect(html).toContain('maxLength="2000"');
    expect(html).not.toContain("required=");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain(
      language === "es"
        ? "¿Qué función buscabas?"
        : "What feature were you looking for?",
    );
    expect(html).toContain(
      language === "es"
        ? "Puedes cancelar sin responder"
        : "You can cancel without answering",
    );
  }
});
it("lets customers skip feedback and cancel immediately in both languages", async () => {
  for (const language of ["en", "es"]) {
    mocks.language = language;
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(createElement(BillingSection)));
    const skip = Array.from(container.querySelectorAll("button")).find(
      (b) =>
        b.textContent ===
        (language === "es"
          ? "Omitir comentarios y cancelar"
          : "Skip feedback and cancel"),
    );
    expect(skip).toBeDefined();
    await act(async () => skip!.click());
    expect(mocks.cancel).toHaveBeenLastCalledWith({
      userId: "owner_test",
      sessionToken: "session_test",
    });
    expect(mocks.save).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  }
});
it("cancels normally when optional feedback persistence fails and preserves portal access", async () => {
  mocks.save.mockRejectedValue(new Error("synthetic storage failure"));
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(createElement(BillingSection)));
  const select = container.querySelector("select")!;
  await act(async () => {
    select.value = "too_expensive";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const cancel = Array.from(container.querySelectorAll("button")).find(
    (b) => b.textContent === "Cancel automatic renewal",
  )!;
  await act(async () => cancel.click());
  expect(mocks.save).toHaveBeenCalledOnce();
  expect(mocks.cancel).toHaveBeenCalledWith({
    userId: "owner_test",
    sessionToken: "session_test",
  });
  const portal = Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes("Manage Subscription"),
  )!;
  await act(async () => portal.click());
  expect(mocks.portal).toHaveBeenCalledOnce();
  await act(async () => root.unmount());
});
