import { MINI_SITE_TEMPLATE_IDS, MINI_SITE_TEMPLATES } from "../../../../../convex/lib/miniSiteTemplates";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { publicMiniSiteSections } from "../../../../../convex/lib/miniSiteSections";
import { publicMiniSitePresentation, type MiniSitePresentation } from "../../../../../convex/lib/miniSitePresentation";
import { renderMiniSiteHtml } from "../../../api/_miniSiteHtml";
import { MiniSiteContent } from "./PublicSitePage";

vi.mock("react-i18next", () => ({
  Trans: ({ components }: { components: { areas: unknown } }) => components.areas,
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: "en-US" } }),
}));

const site = {
  slug: "bright-homes",
  templateId: "B" as const,
  brandName: "Bright Homes",
  bio: "Local cleaners.",
  serviceArea: "Tampa",
  additionalServiceAreas: [],
  services: ["Deep cleaning"],
  publicPhone: "555-555-0100",
  publicEmail: "hi@example.test",
  logoUrl: null,
  heroImageUrl: null,
  metaDescription: null,
  publicRequestToken: "test-request",
};

const sections = publicMiniSiteSections([
  { id: "faq", enabled: true, heading: "Before your visit", entries: [
    { id: "faq-one", enabled: true, title: "What should I expect?", body: "Literal <script> and $&." },
    { id: "faq-two", enabled: false, title: "Hidden question", body: "Hidden answer" },
  ] },
  { id: "howItWorks", enabled: true, heading: "Our process", entries: [
    { id: "step-one", enabled: true, title: "Tell us what you need", body: "Send us your requirements." },
    { id: "step-two", enabled: false, title: "Hidden step", body: "Hidden answer" },
    { id: "step-three", enabled: true, title: "Review your quote", body: "We will talk it through." },
  ] },
  { id: "highlights", enabled: true, entries: [] },
]);

const render = (preview = false) => renderToStaticMarkup(createElement(MiniSiteContent, {
  site, slug: site.slug, publicRequestToken: site.publicRequestToken, sections, reviews: [], addOns: [], preview,
}));

describe("microsite public content and preview", () => {
  it("renders saved section order, native FAQ disclosures, and contiguous process numbers", () => {
    const html = render();
    expect(html).toContain("<details");
    expect(html).toContain("<summary");
    expect(html).toContain("Literal &lt;script&gt; and $&amp;.");
    expect(html.indexOf("Before your visit")).toBeLessThan(html.indexOf("Our process"));
    expect(html).toMatch(/aria-hidden="true">1<\/span>[\s\S]*Tell us what you need[\s\S]*aria-hidden="true">2<\/span>[\s\S]*Review your quote/);
    expect(html).not.toMatch(/Hidden question|Hidden step|publicSite\.sections\.(highlights|reviews|addOns)/);
    expect(html).toContain('href="/r/test-request?service=Deep%20cleaning"');
    expect(html).toContain('href="/bright-homes/cleaner"');
  });

  it("keeps preview content interactive without emitting navigation targets", () => {
    const html = render(true);
    expect(html).toContain("Before your visit");
    expect(html).toContain("<summary");
    expect(html).toContain('role="link" aria-disabled="true"');
    expect(html).not.toMatch(/\shref=|<form|test-request/);
  });

  it("escapes custom content in initial HTML and uses the same section order", () => {
    const template = '<html><head></head><body><div id="root"></div></body></html>';
    const html = renderMiniSiteHtml(template, { ...site, sections });
    expect(html).toContain("<summary>What should I expect?</summary>");
    expect(html).toContain("Literal &lt;script&gt; and $&amp;.");
    expect(html.indexOf("Before your visit")).toBeLessThan(html.indexOf("Our process"));
    expect(html).not.toMatch(/Hidden question|Hidden step|Why choose us/);
  });
});

describe("microsite business presentation", () => {
  const settings = [
    { id: "businessHours", enabled: true, heading: "Office hours" },
    { id: "socialProfiles", enabled: true },
    { id: "policies", enabled: true, entries: [
      { id: "access", enabled: true, title: "Access", body: "Use the side door <only>." },
      { id: "private", enabled: false, title: "Hidden policy", body: "Private terms" },
    ] },
  ];
  const brand: MiniSitePresentation = {
    serviceDetails: [{ index: 0, name: "Deep cleaning", description: "Care for <wood>.", included: "Counters", excluded: "Attic" }],
    hours: [{ day: "monday", status: "open", opens: "09:00", closes: "17:00" }, { day: "sunday", status: "appointment" }],
    socials: [{ platform: "instagram", url: "https://www.instagram.com/bright.homes/" }],
    externalReviewsEnabled: true,
    externalReviews: [{ platform: "yelp", url: "https://www.yelp.com/biz/bright-homes" }],
    quote: { label: "Ask for an estimate", text: "Tell us about your <space>." },
  };
  const brandedSite = { ...site, presentation: publicMiniSitePresentation(brand, site.services, settings) };
  const ordered = publicMiniSiteSections(settings);

  it("renders the new content and keeps the quote and service handoff destinations", () => {
    const html = renderToStaticMarkup(createElement(MiniSiteContent, {
      site: brandedSite, slug: site.slug, publicRequestToken: site.publicRequestToken, sections: ordered, reviews: [], addOns: [],
    }));
    expect(html).toContain('href="/r/test-request?service=Deep%20cleaning"');
    expect(html).toContain('href="/r/test-request"');
    expect(html).toContain("Ask for an estimate");
    expect(html).toContain("Tell us about your &lt;space&gt;.");
    expect(html).toContain("Care for &lt;wood&gt;.");
    expect(html).toContain('dateTime="09:00"');
    expect(html).toContain("Office hours");
    expect(html).toContain("sitePresentation.status.appointment");
    expect(html).toContain("Use the side door &lt;only&gt;.");
    expect(html).toContain('href="https://www.instagram.com/bright.homes/"');
    expect(html).toContain('href="https://www.yelp.com/biz/bright-homes"');
    expect(html).not.toMatch(/Hidden policy|Private terms|average from|NaN/);
  });

  it("renders unsaved content with inert quote, application and external profile links", () => {
    const html = renderToStaticMarkup(createElement(MiniSiteContent, {
      site: brandedSite, slug: site.slug, publicRequestToken: site.publicRequestToken, sections: ordered, reviews: [], addOns: [], preview: true,
    }));
    expect(html).toContain("Ask for an estimate");
    expect(html).toContain("Care for &lt;wood&gt;.");
    expect(html).toContain('aria-label="sitePresentation.viewReviews" aria-disabled="true"');
    expect(html).not.toMatch(/\shref=|test-request|www\.yelp|www\.instagram/);
  });

  it("uses escaped public text and visible profiles in initial HTML", () => {
    const template = '<html><head></head><body><div id="root"></div></body></html>';
    const html = renderMiniSiteHtml(template, { ...brandedSite, sections: ordered });
    expect(html).toContain('href="/r/test-request">Ask for an estimate');
    expect(html).toContain("Care for &lt;wood&gt;.");
    expect(html).toContain("Use the side door &lt;only&gt;.");
    expect(html).toContain('datetime="09:00"');
    expect(html).toContain("View reviews on Yelp");
    expect(html).not.toMatch(/Hidden policy|Private terms|<wood>/);
    const hidden = [{ id: "services", enabled: false }, { id: "reviews", enabled: false }];
    const hiddenHtml = renderMiniSiteHtml(template, {
      ...site, sections: publicMiniSiteSections(hidden), presentation: publicMiniSitePresentation(brand, site.services, hidden),
    });
    expect(hiddenHtml).not.toMatch(/Care for|Office hours|side door|instagram.com|yelp.com/);
  });
});


describe("complete template registry", () => {
  it.each(MINI_SITE_TEMPLATE_IDS)("renders approved PDFs in %s and keeps draft preview downloads inert", templateId => {
    const resource = { id: "guide", title: "Approved welcome guide", description: "Before your clean", bytes: 200,
      url: "https://test.convex.site/microsite-resource/bright-homes/guide/current-approval" };
    const props = { site: { ...site, templateId, resources: [resource] }, slug: site.slug,
      publicRequestToken: site.publicRequestToken, sections: publicMiniSiteSections([{ id: "resources", enabled: true }]), reviews: [], addOns: [] };
    const html = renderToStaticMarkup(createElement(MiniSiteContent, props));
    expect(html).toContain("Approved welcome guide");
    expect(html).toContain('href="' + resource.url + '"');
    const initial = renderMiniSiteHtml('<html><head></head><body><div id="root"></div></body></html>', { ...props.site, sections: props.sections });
    expect(initial).toContain(resource.url);
    const preview = renderToStaticMarkup(createElement(MiniSiteContent, { ...props, preview: true }));
    expect(preview).toContain("Approved welcome guide");
    expect(preview).not.toContain(resource.url);
    expect(preview).toContain('disabled=""');
  });
  it("keeps stable IDs and a presentation for every supported template", () => {
    expect(MINI_SITE_TEMPLATE_IDS).toEqual(["A", "B", "C", "D", "E", "F", "G", "H"]);
    expect(new Set(Object.values(MINI_SITE_TEMPLATES).map(template => template.layout)).size).toBe(7);
  });
  it.each(MINI_SITE_TEMPLATE_IDS)("renders public actions and sparse/preview content for %s", templateId => {
    for (const theme of ["light", "dark"] as const) {
      const props = { site: { ...site, templateId, appearance: { theme, accent: "#FFFFFF" } }, slug: site.slug, publicRequestToken: site.publicRequestToken, sections, reviews: [], addOns: [] };
      const html = renderToStaticMarkup(createElement(MiniSiteContent, props));
      expect(html).toContain('data-site-template="' + templateId + '"');
      expect(html).toContain('data-site-layout="' + MINI_SITE_TEMPLATES[templateId].layout + '"');
      expect(html).toContain('data-site-appearance="' + theme + '"');
      expect(html).toContain('href="/r/test-request"');
      expect(html).toContain('href="/bright-homes/cleaner"');
      expect(html).toContain("Before your visit");
      const preview = renderToStaticMarkup(createElement(MiniSiteContent, { ...props, preview: true }));
      expect(preview).not.toMatch(/\shref=|test-request/);
      const sparse = renderToStaticMarkup(createElement(MiniSiteContent, { ...props, site: { ...props.site, bio: "", services: [], serviceArea: "", publicEmail: null, publicPhone: null }, publicRequestToken: null }));
      expect(sparse).toContain("Bright Homes");
      expect(sparse).not.toMatch(/site-services|site-gallery|site-team|site-resources|src=""/);
    }
  });
});

 describe('testimonial presentation across templates',()=>{
 it.each(MINI_SITE_TEMPLATE_IDS)('preserves theme, section placement and selected order in %s',templateId=>{
 const reviewRows=[{id:'b' as any,rating:4,comment:'Second chosen first',displayName:'B. Customer',createdAt:2},{id:'a' as any,rating:5,comment:'First chosen second',displayName:'A. Customer',createdAt:1}];
 const props={site:{...site,templateId,presentation:{testimonialLayout:'list' as const}},slug:site.slug,publicRequestToken:site.publicRequestToken,sections:publicMiniSiteSections([{id:'reviews',enabled:true,heading:'Client stories'},{id:'services',enabled:true,heading:'Service offering'}]),reviews:reviewRows,addOns:[]};
 const publicHtml=renderToStaticMarkup(createElement(MiniSiteContent,props));const preview=renderToStaticMarkup(createElement(MiniSiteContent,{...props,preview:true}));
 for(const html of [publicHtml,preview]){expect(html).toContain('data-testimonial-layout="list"');expect(html.indexOf('Client stories')).toBeLessThan(html.indexOf('Service offering'));expect(html.indexOf('Second chosen first')).toBeLessThan(html.indexOf('First chosen second'));expect(html).toContain('data-site-template="'+templateId+'"');}
 const hidden=renderToStaticMarkup(createElement(MiniSiteContent,{...props,sections:publicMiniSiteSections([{id:'reviews',enabled:false}])}));expect(hidden).not.toContain('Second chosen first');
 });
 });
