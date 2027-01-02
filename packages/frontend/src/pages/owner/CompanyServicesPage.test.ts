// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { CompanyServicesPage } from "./CompanyServicesPage";
import type { CompanyService } from "../../../../../convex/lib/companyServices";

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
let saved: { revision: number; services: CompanyService[] };
vi.mock("convex/react", () => ({ useQuery: () => saved, useMutation: () => save }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ sessionToken: "owner-session" }) }));
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  saved = { revision: 3, services: ["A", "B"].map((name, displayOrder) => ({ id: `id-${name}`, name, category: "custom", icon: "sparkles", requestEnabled: false, archived: false, displayOrder })) };
  save.mockReset().mockResolvedValue(null);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); await i18n.changeLanguage("en"); vi.unstubAllGlobals(); });

it("edits and reorders stable service identities without publishing marketing", async () => {
  await act(async () => root.render(createElement(CompanyServicesPage)));
  await act(async () => (host.querySelector('[aria-label="Move up B"]') as HTMLButtonElement).click());
  const name = host.querySelector<HTMLInputElement>("section input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Renamed B");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 3, services: [expect.objectContaining({ id: "id-B", name: "Renamed B" }), expect.objectContaining({ id: "id-A", name: "A" })] }));
  expect(save.mock.calls[0][0]).not.toHaveProperty("isPublished");
});

it("blocks a stale editor until its edits are discarded", async () => {
  await act(async () => root.render(createElement(CompanyServicesPage)));
  await act(async () => (host.querySelector('[aria-label="Move up B"]') as HTMLButtonElement).click());
  saved = { ...saved, revision: 4 };
  await act(async () => root.render(createElement(CompanyServicesPage)));
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(i18n.t("companyServices.changed"));
});

it.each(["en", "es"])("localizes configuration without internal labels (%s)", async language => {
  await i18n.changeLanguage(language);
  await act(async () => root.render(createElement(CompanyServicesPage)));
  expect(host.textContent).toContain(i18n.t("companyServices.title"));
  expect(host.textContent).toContain(i18n.t("companyServices.publicationHelp"));
  expect(host.textContent).not.toMatch(/fixture|staging|debug|mock|companyServices\./i);
});
