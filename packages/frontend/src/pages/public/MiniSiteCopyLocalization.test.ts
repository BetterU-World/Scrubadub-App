// @vitest-environment jsdom
import { MINI_SITE_TEMPLATE_IDS, type MiniSiteTemplateId } from "../../../../../convex/lib/miniSiteTemplates";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { publicMiniSiteSections } from "../../../../../convex/lib/miniSiteSections";
import { MiniSiteContent } from "./PublicSitePage";

const brandName = "Limpieza & Sons {{brand}}";
const primary = "Tampa <Strong>";
const secondary = "Brandon & Norte";
const bio = "Owner copy stays exactly as written.";
const service = "Office clean {{authored}}";

const locales = [
  { lang: "en", call: "Call", callOrText: "Call / Text", noArea: "Contact us about your area", serving: "Serving", cleaning: "Cleaning services", contact: "Contact" },
  { lang: "es", call: "Llamar", callOrText: "Llamar o enviar un mensaje", noArea: "Consulta si atendemos en tu zona", serving: "Atendemos en", cleaning: "Servicios de limpieza", contact: "Contacto" },
];

const getPage = (templateId: MiniSiteTemplateId, area: string, additionalServiceAreas: string[], hasPhone = true) => {
  const markup = renderToStaticMarkup(createElement(MiniSiteContent, {
    site: {
      templateId, brandName, bio, serviceArea: area, additionalServiceAreas, services: [service],
      publicPhone: hasPhone ? "813-555-0100" : undefined,
    },
    slug: "synthetic-copy", publicRequestToken: "test-link", sections: publicMiniSiteSections(undefined),
    reviews: [{ id: "q1", displayName: null, createdAt: Date.UTC(2026, 0, 15, 12), rating: 4, comment: "Owner-approved literal <quote>." }],
    addOns: [],
  }));
  return new DOMParser().parseFromString(markup, "text/html");
};

describe("public microsite generated copy", () => {
  afterEach(async () => { await i18n.changeLanguage("en"); });

  it.each([
    ["A", "light"], ["A", "dark"], ["B", "light"], ["B", "dark"],
  ] as const)("renders %s in %s without changing its legacy default", (templateId, theme) => {
    const site = { templateId, brandName: "Authored brand", bio: "Authored biography", serviceArea: "Tampa", additionalServiceAreas: [], services: [] };
    const props = { site, slug: "synthetic", publicRequestToken: null, sections: publicMiniSiteSections(undefined), reviews: [], addOns: [] };
    const legacy = renderToStaticMarkup(createElement(MiniSiteContent, props));
    expect(legacy).not.toContain("data-site-appearance=");
    expect(legacy).toContain(templateId === "B" ? "bg-gray-950" : "bg-white");
    const logoUrl = "https://media.example.test/microsite-media/synthetic/branding/brand/logo/key";
    const heroImageUrl = "https://media.example.test/microsite-media/synthetic/branding/brand/hero/key";
    const customized = renderToStaticMarkup(createElement(MiniSiteContent, {
      ...props,
      site: { ...site, logoUrl, heroImageUrl, managedLogo: true, appearance: { theme, accent: "#8A245F" } },
    }));
    expect(customized).toContain(`data-site-template="${templateId}"`);
    expect(customized).toContain(`data-site-appearance="${theme}"`);
    expect(customized).toContain("--site-brand:#8A245F");
    const page = new DOMParser().parseFromString(customized, "text/html");
    const logo = page.querySelector(`img[src="${logoUrl}"]`);
    expect(logo?.classList.contains("object-contain")).toBe(true);
    expect(logo?.classList.contains("object-cover")).toBe(false);
    expect(customized).toContain(heroImageUrl);
    expect(customized).toContain("Authored biography");
  });

  for (const locale of locales) {
    it.each(MINI_SITE_TEMPLATE_IDS)("localizes template %s for " + locale.lang + " and keeps authored areas literal", async (templateId) => {
      await i18n.changeLanguage(locale.lang);
      for (const [area, extra] of [[primary, []], [primary, [secondary]], ["", []], ["", [secondary]]] as const) {
        const page = getPage(templateId, area, [...extra]);
        expect(page.querySelector("[lang]")?.getAttribute("lang")).toBe(locale.lang);
        expect(page.querySelector("h1")?.textContent).toBe(brandName);
        expect(page.body.textContent).toContain(bio);
        expect(page.body.textContent).toContain(service);
        const areas = [area, ...extra].filter(Boolean).join(", ");
        expect(page.querySelector("main")?.textContent ?? page.body.textContent).toContain(area ? locale.serving + " " + area : locale.noArea);
        if (areas) {
          const emphasis = [...page.querySelectorAll("p .font-semibold")].find(node => node.textContent === areas);
          expect(emphasis?.parentElement?.textContent).toBe(locale.serving + " " + areas + ".");
        }
        expect(page.querySelector("footer p")?.textContent).toBe(area
          ? locale.cleaning + (locale.lang === "es" ? " en " : " in ") + area + "."
          : locale.cleaning + ".");
        expect(page.querySelector('nav a[href^="tel:"]')?.textContent).toBe(locale.callOrText);
        expect([...page.querySelectorAll('a[href^="tel:"]')].some(node => node.textContent === locale.call)).toBe(true);
        expect([...page.querySelectorAll('a[href^="tel:"]')].every(node => node.getAttribute("href") === "tel:8135550100")).toBe(true);
        expect(page.querySelectorAll("strong")).toHaveLength(0);
      }
    });
  }

  it("localizes footer and reviews, including contact fallback, date and rating, in Spanish", async () => {
    await i18n.changeLanguage("es");
    const page = getPage("A", "", [], false);
    expect(page.querySelector("footer")?.textContent).toContain("Contacto");
    expect(page.querySelector("footer")?.textContent).toContain("Usa el formulario de solicitud para ponerte en contacto.");
    expect(page.querySelector("footer")?.textContent).toContain(brandName + ". Todos los derechos reservados.");
    expect(page.querySelector("footer")?.textContent).toContain("Con tecnología de SCRUB.");
    expect(page.querySelectorAll('a[href^="tel:"]')).toHaveLength(0);
    expect(page.body.textContent).toContain("Testimonios seleccionados de clientes");
    expect(page.body.textContent).not.toContain("Promedio");
    expect(page.body.textContent).toContain("Cliente");
    expect(page.body.textContent).toContain("ene");
    expect(page.body.textContent).toContain("Owner-approved literal <quote>.");
  });
});
