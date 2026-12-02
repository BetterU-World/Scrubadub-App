// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  subscription: {} as Record<string, unknown>,
  episode: null as string | null,
}));
// Opt-in static browser fixtures from the actual rendered component (no live billing).
function capture(name: string, container: HTMLElement) {
  const dir = process.env.SCRUB_REVIEW_RENDER_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const assets = join(process.cwd(), "packages/frontend/dist/assets");
  const css = readdirSync(assets)
    .filter((f) => f.endsWith(".css"))
    .map((f) => readFileSync(join(assets, f), "utf8"))
    .join("\n");
  writeFileSync(
    join(dir, `${name}.html`),
    `<!doctype html><html lang="${mocks.language}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body><main style="max-width:700px;margin:auto;padding:16px">${container.innerHTML}</main><script>window.addEventListener('load',()=>{const p=document.createElement('pre');p.id='layout-evidence';p.textContent=JSON.stringify({viewport:innerWidth,width:document.documentElement.scrollWidth,buttons:[...document.querySelectorAll('button')].map(b=>({label:b.textContent,height:b.getBoundingClientRect().height})),survey:!!document.querySelector('fieldset')});document.body.append(p);p.style.display='none';});</script></body></html>`,
  );
}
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
      ? mocks.episode
      : {
          subscriptionStatus: "trialing",
          planName: "Team",
          planPrice: "$64.99",
          currentPeriodEnd: 1900000000000,
          ...mocks.subscription,
        },
  useAction: (ref: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(ref).includes("cancelAutomaticRenewal")
      ? mocks.cancel
      : mocks.portal,
  useMutation: () => mocks.save,
}));
beforeEach(() => {
  mocks.language = "en";
  mocks.subscription = {};
  mocks.episode = null;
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
    expect(container.textContent).not.toContain(
      language === "es" ? "Sentimos que te vayas" : "We're sorry to see you go",
    );
    expect(container.querySelector("select")).toBeNull();
    capture(`${language}-billing`, container);
    const intent = Array.from(container.querySelectorAll("button")).find(
      (b) =>
        b.textContent ===
        (language === "es"
          ? "Cancelar renovación automática"
          : "Cancel automatic renewal"),
    )!;
    await act(async () => intent.click());
    expect(mocks.cancel).toHaveBeenCalledTimes(language === "en" ? 0 : 1);
    expect(container.textContent).toContain(
      language === "es" ? "Sentimos que te vayas" : "We're sorry to see you go",
    );
    capture(`${language}-intent`, container);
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
  const intent = Array.from(container.querySelectorAll("button")).find(
    (b) => b.textContent === "Cancel automatic renewal",
  )!;
  await act(async () => intent.click());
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

it("shows explicit scheduled trial/award access dates without a billing-period date and preserves late feedback", async () => {
  for (const language of ["en", "es"]) {
    mocks.language = language;
    mocks.subscription = {
      currentPeriodEnd: undefined,
      subscriptionCancelAt: 1900000000000,
      cancelAtPeriodEnd: false,
    };
    mocks.episode = "episode_test";
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(createElement(BillingSection)));
    expect(container.textContent).toContain(
      language === "es" ? "Cancelación programada" : "Cancellation scheduled",
    );
    expect(container.textContent).toContain(
      language === "es" ? "Acceso hasta" : "Access Until",
    );
    expect(container.textContent).toContain("2030");
    capture(`${language}-scheduled`, container);
    expect(container.querySelector("select")).not.toBeNull();
    expect(container.textContent).toContain(
      language === "es"
        ? "Enviar comentarios opcionales"
        : "Send optional feedback",
    );
    expect(container.textContent).not.toContain(
      language === "es"
        ? "Omitir comentarios y cancelar"
        : "Skip feedback and cancel",
    );
    for (const button of container.querySelectorAll("button"))
      expect(button.className).toContain("min-h-11");
    await act(async () => root.unmount());
  }
});

it("keeps direct portal access available before cancellation intent", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(createElement(BillingSection)));
  const portal = Array.from(container.querySelectorAll("button")).find(
    (b) => b.textContent === "Manage Subscription",
  )!;
  await act(async () => portal.click());
  expect(mocks.portal).toHaveBeenCalledOnce();
  expect(mocks.cancel).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
