// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import i18n from "@/i18n";
import { ClientPortalPage, FeedbackSection } from "./ClientPortalPage";
const mock = vi.hoisted(() => ({
  submit: vi.fn(),
  portal: { companyName: "Cleaning company", companyLogoUrl: null },
}));
vi.mock("convex/react", () => ({
  useMutation: () => mock.submit,
  useQuery: () => mock.portal,
}));
vi.mock("wouter", () => ({ useParams: () => ({ token: "a".repeat(40) }) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  mock.submit.mockReset().mockResolvedValue({ ok: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  await i18n.changeLanguage("en");
});
async function render(lang = "en") {
  await i18n.changeLanguage(lang);
  await act(async () =>
    root.render(createElement(FeedbackSection, { token: "a".repeat(40) })),
  );
}
async function click(element: Element) {
  await act(async () => (element as HTMLElement).click());
}
async function type(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype,
      "value",
    )!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit() {
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}
describe("public feedback experience", () => {
  it.each(["en", "es"])(
    "supports private submission with unchecked optional consent in %s",
    async (lang) => {
      await render(lang);
      const checkbox = container.querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      )!;
      expect(checkbox.checked).toBe(false);
      expect(container.querySelector("#feedback-public-name")).toBeNull();
      expect(container.textContent).toContain(
        lang === "es" ? "Opcional:" : "Optional:",
      );
      const stars = container.querySelectorAll("button[aria-pressed]");
      expect(stars).toHaveLength(5);
      expect(stars[0].className).toContain("h-11");
      expect(stars[0].getAttribute("aria-label")).toBe(
        lang === "es" ? "1 estrella" : "1 star",
      );
      await click(stars[3]);
      await submit();
      expect(mock.submit).toHaveBeenCalledWith(
        expect.objectContaining({
          rating: 4,
          publicationConsent: false,
          publicDisplayName: undefined,
        }),
      );
      expect(container.querySelector('[role="status"]')?.textContent).toContain(
        lang === "es" ? "¡Gracias" : "Thank you",
      );
    },
  );
  it("sends explicit consent with the customer-selected name, separately from private contact data", async () => {
    await render();
    await click(container.querySelectorAll("button[aria-pressed]")[4]);
    await type(
      container.querySelector("#feedback-email")!,
      "private@example.test",
    );
    await click(container.querySelector('input[type="checkbox"]')!);
    const name = container.querySelector<HTMLInputElement>(
      "#feedback-public-name",
    )!;
    expect(name.required).toBe(true);
    await type(name, "A. Customer");
    await submit();
    expect(mock.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        publicationConsent: true,
        publicDisplayName: "A. Customer",
        contactEmail: "private@example.test",
      }),
    );
  });
  it("shows localized validation and retry errors without raw backend messages", async () => {
    await render("es");
    await submit();
    expect(mock.submit).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Selecciona",
    );
    mock.submit.mockRejectedValue(new Error("Private internal diagnostics"));
    await click(container.querySelectorAll("button[aria-pressed]")[1]);
    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "No se pudieron",
    );
    expect(container.textContent).not.toContain("diagnostics");
  });
  it("renders only company recognition and feedback, with no request summary", async () => {
    await act(async () => root.render(createElement(ClientPortalPage)));
    expect(container.textContent).toContain("Cleaning company");
    expect(container.textContent).not.toMatch(
      /Request Summary|Instructions on file|Original notes/,
    );
    expect(container.querySelector("main")?.className).toContain("max-w-lg");
    for (const input of container.querySelectorAll("input[id], textarea"))
      expect(
        container.querySelector('label[for="' + input.id + '"]'),
      ).not.toBeNull();
  });
  it("keeps the owner-only request feedback query skipped for managers and preserves the feedback route", () => {
    const request = readFileSync(
      "packages/frontend/src/pages/owner/RequestDetailPage.tsx",
      "utf8",
    );
    const query = request.slice(
      request.indexOf("const latestFeedback = useQuery"),
      request.indexOf("const latestFeedback = useQuery") + 450,
    );
    expect(query).toContain('user?.role === "owner"');
    expect(query).toContain(': "skip"');
    const app = readFileSync("packages/frontend/src/App.tsx", "utf8");
    expect(app).toContain('path="/feedback" component={FeedbackInboxPage}');
  });
});
