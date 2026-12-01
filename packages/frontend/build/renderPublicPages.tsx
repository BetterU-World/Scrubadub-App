import en from "../src/i18n/en/common.json";
import { renderToString } from "react-dom/server";
import { Router } from "wouter";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { LandingPage } from "../src/pages/auth/LandingPage";
import { Footer } from "../src/components/layout/Footer";
import { PublicDiscoveryPage, publicDiscoveryMetadata } from "../src/marketing/PublicDiscoveryPage";
import { resolvePublicDiscoveryRoute } from "../src/marketing/publicDiscoveryRoutes";
import { publicPagePaths } from "../src/marketing/publicPagePaths";
import { STAFF_SESSION_KEY } from "../src/lib/staffSession";
import { industrySolutions } from "../src/marketing/productRegistry";
import { CleaningBusinessSoftwarePage, CleaningBusinessSoftwarePageMetadata } from "../src/pages/seo/CleaningBusinessSoftwarePage";
import { AirbnbCleaningSoftwarePage, AirbnbCleaningSoftwarePageMetadata } from "../src/pages/seo/AirbnbCleaningSoftwarePage";
import { CleaningCompanyManagementSoftwarePage, CleaningCompanyManagementSoftwarePageMetadata } from "../src/pages/seo/CleaningCompanyManagementSoftwarePage";
import { CleaningChecklistAppPage, CleaningChecklistAppPageMetadata } from "../src/pages/seo/CleaningChecklistAppPage";
import { JanitorialSoftwarePage, JanitorialSoftwarePageMetadata } from "../src/pages/seo/JanitorialSoftwarePage";
import { MaidServiceSoftwarePage, MaidServiceSoftwarePageMetadata } from "../src/pages/seo/MaidServiceSoftwarePage";
import { CommercialCleaningSoftwarePage, CommercialCleaningSoftwarePageMetadata } from "../src/pages/seo/CommercialCleaningSoftwarePage";
import { HouseCleaningBusinessSoftwarePage, HouseCleaningBusinessSoftwarePageMetadata } from "../src/pages/seo/HouseCleaningBusinessSoftwarePage";

const historicalPages = {
  "/cleaning-business-software": { Page: CleaningBusinessSoftwarePage, metadata: CleaningBusinessSoftwarePageMetadata },
  "/airbnb-cleaning-software": { Page: AirbnbCleaningSoftwarePage, metadata: AirbnbCleaningSoftwarePageMetadata },
  "/cleaning-company-management-software": { Page: CleaningCompanyManagementSoftwarePage, metadata: CleaningCompanyManagementSoftwarePageMetadata },
  "/cleaning-checklist-app": { Page: CleaningChecklistAppPage, metadata: CleaningChecklistAppPageMetadata },
  "/janitorial-software": { Page: JanitorialSoftwarePage, metadata: JanitorialSoftwarePageMetadata },
  "/maid-service-software": { Page: MaidServiceSoftwarePage, metadata: MaidServiceSoftwarePageMetadata },
  "/commercial-cleaning-software": { Page: CommercialCleaningSoftwarePage, metadata: CommercialCleaningSoftwarePageMetadata },
  "/house-cleaning-business-software": { Page: HouseCleaningBusinessSoftwarePage, metadata: HouseCleaningBusinessSoftwarePageMetadata },
};

const homepageMetadata = {
  title: "SCRUB | The operating system for modern cleaning businesses",
  description: "SCRUB connects scheduling, properties, teams, quality, and client relationships for residential, short-term rental, and commercial cleaning businesses.",
};

export { STAFF_SESSION_KEY };

export async function renderPublicPages(footerYear: number) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", fallbackLng: "en", defaultNS: "common", resources: { en: { common: en } } });

  return publicPagePaths.map((path) => {
    const route = resolvePublicDiscoveryRoute(path);
    if (route) {
      const { title, description } = publicDiscoveryMetadata(route);
      return {
        path, title: `${title} | SCRUB`, description, entry: "discovery" as const,
        breadcrumbLabel: route.kind === "capability" ? route.capability.name :
          route.kind === "solution" ? industrySolutions[route.industry] : route.kind === "platform" ? "Platform" : "Solutions",
        breadcrumb: route.kind === "capability" ? ["Platform", "/marketing/platform"] :
          route.kind === "solution" ? ["Solutions", "/marketing/solutions"] : undefined,
        markup: renderToString(<PublicDiscoveryPage route={route} footerYear={footerYear} />),
      };
    }
    if (path === "/") {
      return {
        path, ...homepageMetadata, entry: "app" as const,
        markup: renderToString(<Router ssrPath={path}><I18nextProvider i18n={i18n}><LandingPage snapshot /></I18nextProvider></Router>),
      };
    }

    const historical = historicalPages[path as keyof typeof historicalPages];
    if (!historical) throw new Error(`Missing renderer for ${path}`);
    const { Page, metadata } = historical;
    return {
      path, ...metadata, entry: "app" as const,
      markup: renderToString(<Router ssrPath={path}><Page /><Footer /></Router>),
    };
  });
}
