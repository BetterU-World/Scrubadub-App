import { Simulate } from "react-dom/test-utils";
// @vitest-environment jsdom
import { MINI_SITE_TEMPLATE_IDS } from "../../../../../convex/lib/miniSiteTemplates";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "wouter";
import { ConvexError } from "convex/values";
import i18n from "@/i18n";
import { publicMiniSiteSections } from "../../../../../convex/lib/miniSiteSections";
import { PublicRequestPage } from "./PublicRequestPage";
import { MiniSiteContent } from "./PublicSitePage";

const { createRequest } = vi.hoisted(() => ({ createRequest: vi.fn() }));
const company = { companyName: "Synthetic Cleaning" };
const addOn = { addOnId: "windows", name: "Interior windows", pricingMethod: "per_unit", priceCents: 800, unitLabel: "window", selectionVersion: "v1" };
let companyResult: (typeof company & { appearance?: { theme: "light" | "dark"; accent?: string }; configuredServices?: { id: string; name: string; description?: string; category: string; icon: string }[] }) | null | undefined;
let addOnResult = [addOn];

vi.mock("convex/react", () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(ref) === "queries/clientRequests:getCompanyByRequestToken" ? companyResult : addOnResult,
  useMutation: () => createRequest,
}));

const cases = [
  { lang: "en", title: "Request a Clean", contact: "Your contact info", placeholder: "Jane Smith", service: "Deep Clean", submit: "Submit request" },
  { lang: "es", title: "Solicita un servicio de limpieza", contact: "Tus datos de contacto", placeholder: "Ana García", service: "Limpieza profunda", submit: "Enviar solicitud" },
] as const;

describe("public quote localization", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    createRequest.mockReset().mockResolvedValue(undefined);
    companyResult = company;
    addOnResult = [addOn];
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    window.history.replaceState(null, "", "/");
    await i18n.changeLanguage("en");
    vi.unstubAllGlobals();
  });

  async function renderQuote(href: string) {
    window.history.replaceState(null, "", href);
    await act(async () => root.render(createElement(Route, { path: "/r/:token", component: PublicRequestPage })));
  }

  async function field(id:string,value:string) {
    const el=host.querySelector<HTMLInputElement>("#"+id)!;await act(async()=>{el.value=value;Simulate.change(el)});
  }
  async function advance(){await act(async()=>host.querySelector("form")!.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));}
  async function review(){
    if(host.querySelector("#guided-facilityType"))await field("guided-facilityType","office");
    if(host.querySelector("#guided-propertyType"))await field("guided-propertyType","house");
    await advance();await advance();
    for(const [id,value]of [["name","Jordan Lee"],["email","jordan@example.test"],["city","Harbor City"],["postalCode","12345"]])await field("guided-"+id,value);await advance();
  }
  it("preselects stable service cards and preserves the legacy form for non-activated companies", async()=>{
    companyResult={...company,configuredServices:[{id:"stable-id",name:"Office care",category:"commercial",icon:"building"}]};await renderQuote("/r/synthetic-token?serviceId=stable-id&service=Old%20name");
    expect(host.querySelector<HTMLInputElement>('input[value="stable-id"]')?.checked).toBe(true);expect(host.textContent).not.toContain("Deep Clean");await review();await advance();
    expect(createRequest).toHaveBeenCalledWith(expect.objectContaining({requestedServiceId:"stable-id",requestedService:"Office care",submissionKey:expect.any(String),guidedIntake:expect.objectContaining({version:1})}));
    companyResult=company;await renderQuote("/r/another-token");expect(host.querySelector<HTMLSelectElement>("#quote-servicePrompt")?.options.length).toBe(7);
  });
  it.each(["en","es"])("offers only a custom fallback without inventing services (%s)",async lang=>{
    await i18n.changeLanguage(lang);companyResult={...company,configuredServices:[]};await renderQuote("/r/synthetic-token?serviceId=foreign-id");
    const radios=host.querySelectorAll<HTMLInputElement>('input[name="guided-service"]');expect(radios.length).toBe(1);expect(radios[0].value).toBe("__custom");expect(host.textContent).toContain(i18n.t("guided.custom"));expect(host.textContent).not.toMatch(/fixture|staging|debug|mock/i);
  });
  it("recovers the original guided payload after catalog and eligibility changes without double submitting",async()=>{
    companyResult={...company,configuredServices:[{id:"stable-id",name:"Office care",category:"commercial",icon:"building"}]};createRequest.mockRejectedValueOnce(new Error("Network interrupted"));await renderQuote("/r/synthetic-token?serviceId=stable-id&addOn=windows~v1~1");await review();
    await act(async()=>{const form=host.querySelector("form")!;form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));});expect(createRequest).toHaveBeenCalledTimes(1);const original=structuredClone(createRequest.mock.calls[0][0]);
    companyResult=null;addOnResult=[];await i18n.changeLanguage("es");await renderQuote("/r/synthetic-token?serviceId=stable-id");expect(host.textContent).toContain(i18n.t("guided.uncertain"));await advance();expect(createRequest.mock.calls[1][0]).toEqual(original);expect(host.textContent).toContain(i18n.t("publicQuote.received"));
  });

  it("preserves legacy-name hints and excludes incompatible answers when switching services", async()=>{
    companyResult={...company,configuredServices:[{id:"home-id",name:"Home care",category:"residential",icon:"home"},{id:"office-id",name:"Office care",category:"commercial",icon:"building"}]};await renderQuote("/r/synthetic-token?service=Home%20care");expect(host.querySelector<HTMLInputElement>('input[value="home-id"]')?.checked).toBe(true);await field("guided-propertyType","house");await field("guided-bedrooms","2");await field("guided-areaSqFt","1000");await act(async()=>host.querySelector<HTMLInputElement>('input[value="office-id"]')!.click());expect(host.querySelector("#guided-bedrooms")).toBeNull();expect(host.querySelector<HTMLInputElement>("#guided-areaSqFt")?.value).toBe("1000");await review();await advance();const answers=createRequest.mock.calls[0][0].guidedIntake.answers;expect(answers.some((a:any)=>["bedrooms","propertyType"].includes(a.questionId))).toBe(false);expect(answers).toContainEqual({questionId:"areaSqFt",value:1000});
  });

  it("keeps answers editable after a confirmed server rejection", async () => {
    createRequest.mockRejectedValueOnce(new ConvexError({ code: "PUBLIC_REQUEST_REJECTED", reason: "rate_limited" }));
    await renderQuote("/r/synthetic-token");
    await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(host.querySelector('fieldset[disabled]')).toBeNull();
    expect(host.textContent).toContain(i18n.t("errors.rateLimited"));
    expect(host.textContent).not.toContain(i18n.t("publicQuote.retryOriginal"));
  });

  it("scopes the quote appearance to the public company and preserves legacy defaults", async () => {
    companyResult = { ...company, appearance: { theme: "light", accent: "#000000" } };
    await renderQuote("/r/synthetic-token");
    expect(host.querySelector("[data-site-appearance=light]")?.getAttribute("style")).toContain("--site-brand: #000000");
    expect(document.body.hasAttribute("data-site-appearance")).toBe(false);
    companyResult = company;
    await renderQuote("/r/synthetic-token");
    expect(host.querySelector("[data-site-appearance]")).toBeNull();
  });

  for (const locale of cases) {
    it.each(MINI_SITE_TEMPLATE_IDS)("carries " + locale.lang + " into template %s general and service quote routes", async (templateId) => {
      await i18n.changeLanguage(locale.lang);
      const markup = renderToStaticMarkup(createElement(MiniSiteContent, {
        site: { templateId, brandName: company.companyName, bio: "Owner copy.", serviceArea: "Tampa", additionalServiceAreas: [], services: ["Deep Clean"] },
        slug: "synthetic", publicRequestToken: "synthetic-token", sections: publicMiniSiteSections(undefined),
        reviews: [], addOns: [],
      }));
      const microsite = new DOMParser().parseFromString(markup, "text/html");
      const generic = microsite.querySelector('a[href="/r/synthetic-token"]');
      const specific = microsite.querySelector('a[href="/r/synthetic-token?service=Deep%20Clean"]');
      expect(generic).not.toBeNull();
      expect(specific).not.toBeNull();
      await renderQuote(generic!.getAttribute("href")!);
      expect(host.querySelector("[lang]")?.getAttribute("lang")).toBe(locale.lang);
      expect(host.textContent).toContain(locale.title);
      expect(host.textContent).toContain(locale.contact);
      expect(host.querySelector<HTMLInputElement>("#quote-name")?.placeholder).toBe(locale.placeholder);
      expect(host.querySelector<HTMLSelectElement>("#quote-servicePrompt")?.value).toBe("");
      expect(host.querySelector("button[type=submit]")?.textContent).toBe(locale.submit);

      await act(async () => root.unmount());
      root = createRoot(host);
      await renderQuote(specific!.getAttribute("href")!);
      const service = host.querySelector<HTMLSelectElement>("#quote-servicePrompt")!;
      expect(service.value).toBe("Deep Clean");
      expect(service.selectedOptions[0].textContent).toBe(locale.service);
      expect(host.textContent).toContain(addOn.name);
    });
  }

  it("localizes native validation, pending submission and success while preserving request values", async () => {
    companyResult = { ...company, appearance: { theme: "dark", accent: "#FFFFFF" } };
    await i18n.changeLanguage("es");
    await renderQuote("/r/synthetic-token?service=Owner%20cleaning");
    const form = host.querySelector("form")!;
    const name = host.querySelector<HTMLInputElement>("#quote-name")!;
    const email = host.querySelector<HTMLInputElement>("#quote-email")!;
    const address = host.querySelector<HTMLInputElement>("#quote-address")!;
    const date = host.querySelector<HTMLInputElement>("#quote-date")!;
    const submit = host.querySelector<HTMLButtonElement>("button[type=submit]")!;
    await act(async () => submit.click());
    expect(name.validationMessage).toBe("Completa este campo.");
    expect(createRequest).not.toHaveBeenCalled();
    const input = async (field: HTMLInputElement, value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await input(email, "invalid");
    await act(async () => submit.click());
    expect(email.validationMessage).toBe("Introduce un correo electrónico válido.");
    await input(name, "Ana Fixture");
    await input(email, "ana@example.test");
    await input(address, "123 Synthetic Road");
    await input(date, new Date(Date.now() + 172800000).toISOString().slice(0, 10));
    await act(async () => host.querySelector<HTMLInputElement>("input[type=checkbox]")!.click());
    expect(form.checkValidity()).toBe(true);
    let finish!: () => void;
    createRequest.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    await act(async () => submit.click());
    expect(submit.disabled).toBe(true);
    expect(submit.closest('[data-site-appearance="dark"]')).not.toBeNull();
    expect(submit.textContent).toBe("Enviando solicitud…");
    expect(createRequest).toHaveBeenCalledWith(expect.objectContaining({
      token: "synthetic-token", requesterEmail: "ana@example.test", requestedService: "Owner cleaning",
      notes: "Me interesa: Owner cleaning",
      requestedAddOns: [{ companyAddOnId: "windows", selectionVersion: "v1", quantity: 1 }],
    }));
    await act(async () => finish());
    expect(host.textContent).toContain("Solicitud recibida");
    expect(host.querySelector('[data-site-appearance="dark"] main')).not.toBeNull();
  });

  it("localizes loading, expired links, and safe submission failures", async () => {
    await i18n.changeLanguage("es");
    companyResult = undefined;
    await renderQuote("/r/synthetic-token");
    expect(host.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe("Cargando el formulario de solicitud…");
    expect(host.querySelector("[data-site-appearance]")).toBeNull();
    companyResult = null;
    await renderQuote("/r/synthetic-token");
    expect(host.textContent).toContain("Este enlace ha caducado");
    expect(host.querySelector("[data-site-appearance]")).toBeNull();
    companyResult = { ...company, appearance: { theme: "light", accent: "#000000" } };
    await renderQuote("/r/synthetic-token");
    const submit = async () => act(async () => {
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    createRequest.mockRejectedValueOnce(new Error("Rate limit exceeded"));
    await submit();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(i18n.t("errors.rateLimited"));
    createRequest.mockRejectedValueOnce(new Error("private backend detail"));
    await submit();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Algo salió mal. Inténtalo de nuevo.");
    expect(host.querySelector('[data-site-appearance="light"] [role="alert"]')).not.toBeNull();
    await act(async () => { await i18n.changeLanguage("en"); });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
  });

  it("updates generated text and validation messages without replacing notes edited by the visitor", async () => {
    await i18n.changeLanguage("en");
    await renderQuote("/r/synthetic-token?service=Owner%20cleaning");
    const name = host.querySelector<HTMLInputElement>("#quote-name")!;
    const notes = host.querySelector<HTMLTextAreaElement>("#quote-notes")!;
    const submit = host.querySelector<HTMLButtonElement>("button[type=submit]")!;
    await act(async () => submit.click());
    expect(name.validationMessage).toBe("Fill out this field.");
    expect(notes.value).toBe("Interested in: Owner cleaning");
    await act(async () => { await i18n.changeLanguage("es"); });
    expect(name.validationMessage).toBe("Completa este campo.");
    expect(notes.value).toBe("Me interesa: Owner cleaning");
    expect(host.querySelector("form strong")?.textContent).toBe("Owner cleaning");

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(notes, "");
      notes.dispatchEvent(new Event("input", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Visitor");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(name.validationMessage).toBe("");
    await act(async () => { await i18n.changeLanguage("en"); });
    expect(notes.value).toBe("");
    expect(name.validationMessage).toBe("");
  });
});
