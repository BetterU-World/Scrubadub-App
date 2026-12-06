// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName, type FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import { publicMiniSitePresentation } from "../../../../../convex/lib/miniSitePresentation";
import { publicMiniSiteSections } from "../../../../../convex/lib/miniSiteSections";
import { MiniSiteContent } from "../public/PublicSitePage";
import { PublicRequestPage } from "../public/PublicRequestPage";
import { SiteSetupPage } from "./SiteSetupPage";
import type { PickerResource } from "./MicrositeResourceFields";

const { upsert, ensureToken } = vi.hoisted(() => ({ upsert: vi.fn(), ensureToken: vi.fn() }));
let savedSite: FunctionArgs<typeof api.mutations.companySites.upsertSite>;
let persistedSite: typeof savedSite & { publicRequestToken: string };
let resourceRows: PickerResource[] | undefined;
const requestToken = "service-association-test";
const requestCompany = { companyName: "Association Test" };

vi.mock("convex/react", () => ({
  useAction: () => vi.fn(),
  useQuery: (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
    const name = getFunctionName(ref);
    if (name === "queries/companySites:getMySite") return persistedSite;
    if (name === "testimonialSelections:options") return {available:true,items:[]};
    if (name === "queries/companySites:getPreviewContent") return { reviews: [], addOns: [] };
    if (name === "micrositeResources:list" && args !== "skip") return resourceRows;
    if (name === "queries/clientRequests:getCompanyByRequestToken") return requestCompany;
  },
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) => getFunctionName(ref) === "mutations/companySites:upsertSite" ? upsert : ensureToken,
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { _id: "owner", companyId: "company" }, sessionToken: "test-session" }),
}));
vi.mock("react-i18next", () => ({
  Trans: ({ components }: { components: { areas: unknown } }) => components.areas,
  useTranslation: () => ({
    t: (key: string, options?: { number?: number; name?: string }) => options?.number ? `${key} ${options.number}` : options?.name ? `${key} ${options.name}` : key,
    i18n: { resolvedLanguage: "en" },
  }),
}));
vi.mock("@/components/owner/ShareKit", () => ({ ShareKit: () => null }));

type Service = { name: string; description?: string; included?: string; excluded?: string };
const first: Service = { name: "Standard clean", description: "A weekly clean", included: "Counters", excluded: "Oven" };
const second: Service = { name: "Move-out & turnover", description: "An empty home clean", included: "Cabinets", excluded: "Carpet" };
const third: Service = { name: "Deep clean", description: "A top-to-bottom clean", included: "Baseboards", excluded: "Exterior" };
const replacement: Service = { name: "Office cleaning", description: "A workplace clean", included: "Desks", excluded: "Computers" };
const detailFields = ["description", "included", "excluded"] as const;

describe("My Site service detail associations", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    resourceRows = undefined;
    savedSite = {
      companyId: "company" as typeof savedSite.companyId, sessionToken: "test-session",
      slug: "association-test", templateId: "A", brandName: "Association Test", bio: "Cleaning services.",
      serviceArea: "Tampa", isPublished: true, services: [],
    };
    persistedSite = { ...savedSite, testimonialSelection:savedSite.testimonialSelection??undefined, publicRequestToken: requestToken };
    upsert.mockReset().mockImplementation(async (value: typeof savedSite) => {
      savedSite = structuredClone(value);
      persistedSite = { ...savedSite, publicRequestToken: requestToken };
    });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("switches a legacy template without creating appearance settings", async () => {
    await act(async () => root.render(createElement(SiteSetupPage)));
    await act(async () => [...host.querySelectorAll("button")].find(node => node.textContent?.includes("siteBuilder.templateBDesc"))!.click());
    expect(host.querySelector<HTMLInputElement>('input[name="mini-site-theme"][value="dark"]')?.checked).toBe(true);
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(savedSite.templateId).toBe("B");
    expect(savedSite).not.toHaveProperty("appearance");
  });

  it("waits for selected PDF metadata before preview and warns that saving a private PDF does not publish it", async () => {
    const resourceId = "pdf" as PickerResource["id"];
    persistedSite = { ...persistedSite, sections: [{ id: "resources", enabled: true }], resources: [
      { id: "guide", resourceId, title: "Welcome guide", description: "Prepare for your clean", enabled: true },
    ] };
    await act(async () => root.render(createElement(SiteSetupPage)));
    await act(async () => [...host.querySelectorAll("button")].find(node => node.textContent === "miniSiteSections.preview")!.click());
    expect(document.querySelector("[data-site-template]")).toBeNull();
    resourceRows = [{ id: resourceId, title: "Private original", filename: "private.pdf", mime: "application/pdf", bytes: 200,
      eligible: true, canRetry: true, designated: false, state: "unchecked" }];
    await act(async () => root.render(createElement(SiteSetupPage)));
    expect(document.querySelector(".site-resources")?.textContent).toContain("Welcome guide");
    expect(document.querySelector(".site-resources a")).toBeNull();
    expect(document.querySelector<HTMLButtonElement>(".site-resources button")?.disabled).toBe(true);
    expect(host.textContent).toContain("miniSiteResources.pendingPublication");
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(savedSite.resources?.[0]).not.toHaveProperty("approval");
    expect(host.textContent).toContain("miniSiteResources.pendingPublication");
  });

  it("previews all eight layouts without saving and preserves content when saving Essential", async () => {
    await act(async () => root.render(createElement(SiteSetupPage)));
    const findButton = (label: string) => [...host.querySelectorAll("button")].find(node => node.textContent?.includes(label))!;
    await act(async () => findButton("siteAppearance.presets.blue").click());
    await act(async () => findButton("miniSiteSections.preview").click());
    for (const id of ["C", "D", "E", "F", "G", "H", "B", "A"]) {
      const button = findButton("siteBuilder.template" + id + "Desc");
      await act(async () => button.click());
      expect(button.getAttribute("aria-pressed")).toBe("true");
      const preview = document.querySelector("[data-site-template]");
      expect(preview?.getAttribute("data-site-template")).toBe(id);
      expect(preview?.getAttribute("data-site-appearance")).toBe("light");
      expect(preview?.getAttribute("style")).toContain("--site-brand: #2563EB");
      expect(preview?.querySelector("a[href]")).toBeNull();
      expect(upsert).not.toHaveBeenCalled();
    }
    await act(async () => findButton("siteBuilder.templateHDesc").click());
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(savedSite).toMatchObject({ templateId: "H", appearance: { theme: "light", accent: "#2563EB" }, brandName: "Association Test" });
  });

  it.each(["E", "F", "G", "H"] as const)("saves %s with shared services and appearance intact", async templateId => {
    persistedSite = { ...persistedSite, services: [first.name, second.name] };
    await act(async () => root.render(createElement(SiteSetupPage)));
    const findButton = (label: string) => [...host.querySelectorAll("button")].find(node => node.textContent?.includes(label))!;
    await act(async () => findButton("siteAppearance.presets.blue").click());
    await act(async () => findButton("siteBuilder.template" + templateId + "Desc").click());
    expect(savedSite.templateId).toBe("A");
    expect(upsert).not.toHaveBeenCalled();
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(savedSite).toMatchObject({ templateId, brandName: "Association Test", services: [first.name, second.name], appearance: { theme: "light", accent: "#2563EB" } });
  });

  it("previews unsaved appearance, preserves it across template changes, and resets it without changing authored data", async () => {
    await act(async () => root.render(createElement(SiteSetupPage)));
    const button = (label: string) => [...host.querySelectorAll("button")].find(node => node.textContent?.trim() === label)!;
    const preview = () => document.querySelector("[data-site-template]");
    await act(async () => button("siteAppearance.presets.blue").click());
    await act(async () => host.querySelector<HTMLInputElement>('input[value="dark"]')!.click());
    await act(async () => [...host.querySelectorAll("button")].find(node => node.textContent?.includes("siteBuilder.templateBDesc"))!.click());
    await act(async () => button("miniSiteSections.preview").click());
    expect(preview()?.getAttribute("data-site-appearance")).toBe("dark");
    expect(preview()?.getAttribute("data-site-template")).toBe("B");
    expect(preview()?.getAttribute("style")).toContain("--site-brand: #2563EB");
    expect(savedSite.appearance).toBeUndefined();
    expect(upsert).not.toHaveBeenCalled();
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(savedSite.appearance).toEqual({ theme: "dark", accent: "#2563EB" });
    expect(savedSite.templateId).toBe("B");
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(createElement(SiteSetupPage)));
    expect(button("siteAppearance.presets.blue").getAttribute("aria-pressed")).toBe("true");
    await act(async () => button("siteAppearance.reset").click());
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(savedSite.appearance).toBeNull();
    expect(savedSite.brandName).toBe("Association Test");
    expect(savedSite.templateId).toBe("B");
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(createElement(SiteSetupPage)));
    expect(host.querySelector<HTMLInputElement>('input[name="mini-site-theme"][value="dark"]')?.checked).toBe(true);
    expect(button("siteAppearance.presets.blue").getAttribute("aria-pressed")).toBe("false");
  });

  const rows = (host: HTMLElement) =>
    [...host.querySelectorAll<HTMLInputElement>('input[aria-label^="sitePresentation.serviceName"]')];

  function row(host: HTMLElement, name: string) {
    const input = rows(host).find((field) => field.value === name);
    if (!input) throw new Error(`Missing owner service row for ${name}`);
    return input.parentElement!.parentElement!;
  }

  async function fill(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  async function addService(service: Service) {
    const add = [...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "siteBuilder.addService")!;
    await act(async () => add.click());
    const inputs = rows(host);
    await fill(inputs[inputs.length - 1], service.name);
    const fields = row(host, service.name).querySelectorAll("textarea");
    expect([...fields].map((field) => field.value)).toEqual(["", "", ""]);
    for (const [index, key] of detailFields.entries()) {
      if (service[key]) await fill(fields[index], service[key]);
    }
  }

  async function removeService(name: string) {
    await act(async () => row(host, name).querySelector("button")!.click());
  }

  async function expectQuotePrefill(url: URL, name: string) {
    const quoteHost = document.createElement("div");
    const quoteRoot = createRoot(quoteHost);
    const previousUrl = window.location.href;
    window.history.replaceState(null, "", url);
    try {
      await act(async () => quoteRoot.render(createElement(Route, { path: "/r/:token", component: PublicRequestPage })));
      const group = [...quoteHost.querySelectorAll("fieldset")].find((section) => section.querySelector("legend")?.textContent === "publicQuote.service")!;
      const picker = group.querySelector("select")!;
      const builtIn = [...picker.options].find((item) => item.value.toLowerCase() === name.toLowerCase());
      expect(picker.value).toBe(builtIn?.value ?? "Other");
      if (!builtIn) {
        expect(group.querySelector("strong")?.textContent).toBe(name);
        expect([...quoteHost.querySelectorAll("textarea")].some((field) => field.value === `publicQuote.interest ${name}`)).toBe(true);
      }
    } finally {
      await act(async () => quoteRoot.unmount());
      window.history.replaceState(null, "", previousUrl);
    }
  }

  async function saveAndReload(expected: Service[]) {
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(savedSite.services).toEqual(expected.map(({ name }) => name));
    expect(savedSite.presentation?.serviceDetails).toEqual(expected.flatMap((service, index) =>
      detailFields.some((field) => service[field]) ? [{ ...service, index }] : []));

    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(createElement(SiteSetupPage)));
    expect(rows(host).map((input) => input.value)).toEqual(expected.map(({ name }) => name));
    for (const service of expected) {
      expect([...row(host, service.name).querySelectorAll("textarea")].map((field) => field.value))
        .toEqual(detailFields.map((field) => service[field] ?? ""));
    }

    const services = savedSite.services ?? [];
    const markup = renderToStaticMarkup(createElement(MiniSiteContent, {
      site: {
        templateId: savedSite.templateId, brandName: savedSite.brandName, bio: savedSite.bio,
        serviceArea: savedSite.serviceArea, additionalServiceAreas: [], services,
        presentation: publicMiniSitePresentation(savedSite.presentation, services, savedSite.sections),
      },
      slug: savedSite.slug, publicRequestToken: requestToken, sections: publicMiniSiteSections(savedSite.sections),
      reviews: [], addOns: [],
    }));
    const publicPage = new DOMParser().parseFromString(markup, "text/html");
    const quoteLinks = [...publicPage.querySelectorAll<HTMLAnchorElement>('a[href*="?service="]')];
    expect(quoteLinks.map((link) => new URL(link.getAttribute("href")!, window.location.origin).searchParams.get("service")))
      .toEqual(expected.map(({ name }) => name));
    for (const [index, service] of expected.entries()) {
      const link = quoteLinks[index];
      const quoteUrl = new URL(link.getAttribute("href")!, window.location.origin);
      expect(quoteUrl.pathname).toBe(`/r/${requestToken}`);
      const card = link.parentElement!;
      expect(card.querySelector("h3")!.textContent).toBe(service.name);
      const detail = card.querySelector("details");
      if (detailFields.some((field) => service[field])) {
        expect([...detail!.querySelectorAll("p")].map((item) => item.textContent)).toEqual(detailFields.map((field) => service[field]));
      } else {
        expect(detail).toBeNull();
      }
      await expectQuotePrefill(quoteUrl, service.name);
    }
  }

  it("keeps details and quote links attached through first and middle deletion, renaming, and replacement", async () => {
    await act(async () => root.render(createElement(SiteSetupPage)));
    for (const service of [first, second, third]) await addService(service);
    await saveAndReload([first, second, third]);

    await removeService(first.name);
    await saveAndReload([second, third]);

    await addService(replacement);
    await saveAndReload([second, third, replacement]);
    await removeService(third.name);
    await saveAndReload([second, replacement]);

    const renamed = { ...second, name: "Move-in / move-out" };
    await fill(row(host, second.name).querySelector("input")!, renamed.name);
    await saveAndReload([renamed, replacement]);

    const reusedName = { name: third.name };
    await addService(reusedName);
    await saveAndReload([renamed, replacement, reusedName]);
  });
  it('saves testimonial heading, selection, layout and section placement without changing global approval',async()=>{
    await act(async()=>root.render(createElement(SiteSetupPage)));
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-controls="site-section-reviews-editor"]')!.click());
    const panel=host.querySelector('#site-section-reviews-editor')!;
    await fill(panel.querySelector('input')!,'Client stories');
    const selects=panel.querySelectorAll('select');
    await act(async()=>{selects[0].value='list';selects[0].dispatchEvent(new Event('change',{bubbles:true}));selects[1].value='selected';selects[1].dispatchEvent(new Event('change',{bubbles:true}));});
    await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    expect(savedSite.testimonialSelection).toEqual([]);expect(savedSite.presentation?.testimonialLayout).toBe('list');expect(savedSite.sections?.find(s=>s.id==='reviews')?.heading).toBe('Client stories');
    await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(createElement(SiteSetupPage)));
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-controls="site-section-reviews-editor"]')!.click());
    expect(host.querySelector<HTMLSelectElement>('[data-testimonial-picker] select')!.value).toBe('selected');
  });

});
