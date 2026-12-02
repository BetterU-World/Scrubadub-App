// @vitest-environment jsdom
import { MINI_SITE_TEMPLATE_IDS } from "../../../../../convex/lib/miniSiteTemplates";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "wouter";
import i18n from "@/i18n";
import { publicMiniSiteSections } from "../../../../../convex/lib/miniSiteSections";
import { CleanerStubPage } from "./CleanerStubPage";
import { MiniSiteContent } from "./PublicSitePage";

const { createLead } = vi.hoisted(() => ({ createLead: vi.fn() }));
const company = { brandName: "Fictional & Co. — Limpieza", bio: "Owner-authored copy.", websitePublished: true };
let siteResult: (typeof company & { appearance?: { theme: "light" | "dark"; accent?: string } }) | undefined | null;

vi.mock("convex/react", () => ({ useQuery: () => siteResult, useMutation: () => createLead }));

const locales = [
  { lang: "en", cta: "Join Our Team", title: "Work With", submit: "Submit application", placeholder: "Jane Smith" },
  { lang: "es", cta: "Únete a nuestro equipo", title: "Trabaja con", submit: "Enviar solicitud de empleo", placeholder: "Ana García" },
];

describe("public hiring localization", () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    createLead.mockReset().mockResolvedValue({ ok: true });
    siteResult = company;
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

  async function render(href = "/synthetic/cleaner") {
    window.history.replaceState(null, "", href);
    await act(async () => root.render(createElement(Route, { path: "/:slug/cleaner", component: CleanerStubPage })));
  }

  it("scopes the company's appearance to the hiring form", async () => {
    siteResult = { ...company, appearance: { theme: "dark", accent: "#FFFFFF" } };
    await render();
    expect(host.querySelector("[data-site-appearance=dark]")?.getAttribute("style")).toContain("--site-brand: #FFFFFF");
    expect(document.body.hasAttribute("data-site-appearance")).toBe(false);
  });

  for (const locale of locales) {
    it.each(MINI_SITE_TEMPLATE_IDS)("opens the template %s hiring form in " + locale.lang, async (templateId) => {
      await i18n.changeLanguage(locale.lang);
      const markup = renderToStaticMarkup(createElement(MiniSiteContent, {
        site: { ...company, templateId, serviceArea: "Tampa", additionalServiceAreas: [], services: ["Deep Clean"] },
        slug: "synthetic", publicRequestToken: null, sections: publicMiniSiteSections(undefined),
        reviews: [], addOns: [],
      }));
      const page = new DOMParser().parseFromString(markup, "text/html");
      const links = [...page.querySelectorAll('a[href="/synthetic/cleaner"]')];
      expect(links.length).toBeGreaterThan(0);
      expect(links.every((link) => link.textContent?.trim() === locale.cta)).toBe(true);
      expect(page.body.textContent).toContain(company.bio);
      await render(links[0].getAttribute("href")!);
      expect(host.querySelector("[lang]")?.getAttribute("lang")).toBe(locale.lang);
      expect(host.querySelector("h1")?.textContent).toBe(locale.title + " " + company.brandName);
      expect(host.querySelector<HTMLInputElement>("#hiring-name")?.placeholder).toBe(locale.placeholder);
      expect(host.querySelector("button[type=submit]")?.textContent).toBe(locale.submit);
      expect([...host.querySelectorAll("input:required")].map(field => field.id)).toEqual(["hiring-name", "hiring-email"]);
    });
  }

  it("hides marketing back links for independent applications", async () => {
    siteResult = { ...company, websitePublished: false };
    await render();
    expect(host.querySelector('a[href="/synthetic"]')).toBeNull();
    expect(host.querySelector('a[href="/privacy"]')).not.toBeNull();
  });

  async function fill(selector: string, value: string) {
    const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("keeps visitor edits when switching locales and submits the original payload after validation", async () => {
    siteResult = { ...company, appearance: { theme: "dark", accent: "#FFFFFF" } };
    await render();
    const submit = host.querySelector<HTMLButtonElement>("button[type=submit]")!;
    const email = host.querySelector<HTMLInputElement>("#hiring-email")!;
    const notes = host.querySelector<HTMLTextAreaElement>("#hiring-notes")!;
    await act(async () => submit.click());
    expect(host.querySelector<HTMLInputElement>("#hiring-name")?.validationMessage).toBe("Fill out this field.");
    expect(createLead).not.toHaveBeenCalled();
    await fill("#hiring-name", " Synthetic Visitor ");
    await fill("#hiring-email", "invalid");
    await fill("#hiring-notes", "Mis notas / my notes");
    await act(async () => submit.click());
    expect(email.validationMessage).toBe("Enter a valid email address.");
    await act(async () => { await i18n.changeLanguage("es"); });
    expect(email.validationMessage).toBe("Introduce un correo electrónico válido.");
    expect(notes.value).toBe("Mis notas / my notes");
    await fill("#hiring-email", "VISITOR@example.test");
    expect(email.validationMessage).toBe("");
    await act(async () => host.querySelector<HTMLInputElement>("#hasCar")!.click());

    let complete!: () => void;
    createLead.mockImplementation(() => new Promise<void>((resolve) => { complete = resolve; }));
    await act(async () => submit.click());
    expect(submit.disabled).toBe(true);
    expect(submit.closest('[data-site-appearance="dark"]')).not.toBeNull();
    expect(submit.textContent).toBe("Enviando solicitud de empleo…");
    expect(createLead).toHaveBeenCalledExactlyOnceWith({
      slug: "synthetic", name: "Synthetic Visitor", email: "visitor@example.test", hasCar: true,
      notes: "Mis notas / my notes", phone: undefined, city: undefined, experience: undefined, availability: undefined,
    });
    await act(async () => complete());
    expect(host.textContent).toContain("Solicitud recibida");
    expect(host.querySelector('[data-site-appearance="dark"] main')).not.toBeNull();
    expect(host.querySelector("main a")?.getAttribute("href")).toBe("/synthetic");
  });

  it("handles loading, invalid links, safe errors, and retry in Spanish", async () => {
    await i18n.changeLanguage("es");
    siteResult = undefined;
    await render();
    expect(host.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe("Cargando la solicitud de empleo…");
    expect(host.querySelector("[data-site-appearance]")).toBeNull();
    siteResult = null;
    await render();
    expect(host.textContent).toContain("Página no encontrada");
    expect(host.querySelector("form")).toBeNull();
    expect(host.querySelector("[data-site-appearance]")).toBeNull();

    siteResult = company;
    await render();
    await fill("#hiring-name", "Persona sintética");
    await fill("#hiring-email", "visitor@example.test");
    const submit = host.querySelector<HTMLButtonElement>("button[type=submit]")!;
    for (const [error, expected] of [
      ["Convex: Invalid application link", "Este enlace de solicitud ya no está disponible."],
      ["Rate limit exceeded", i18n.t("errors.rateLimited")],
      ["private backend detail", "Algo salió mal. Inténtalo de nuevo."],
    ]) {
      createLead.mockRejectedValueOnce(new Error(error));
      await act(async () => submit.click());
      expect(host.querySelector('[role="alert"]')?.textContent).toBe(expected);
      expect(submit.disabled).toBe(false);
    }
    await act(async () => submit.click());
    expect(host.textContent).toContain("Solicitud recibida");
  });
});
