import React from "react";
import { createRoot } from "react-dom/client";
import "../../../packages/frontend/src/index.css";
import i18n from "../../../packages/frontend/src/i18n";
import { MiniSiteContent } from "../../../packages/frontend/src/pages/public/PublicSitePage";
import { publicMiniSiteSections } from "../../../convex/lib/miniSiteSections";
import home from "./home.jpg";
import kitchen from "./kitchen.jpg";
import portrait from "./portrait.jpg";

// Fictional review content only. Never inserted into Convex or bundled into the app.
const params = new URLSearchParams(location.search);
const sparse = params.get("sparse") === "true";
await i18n.changeLanguage(params.get("lang") || "en");
const image = (url: string, alt: string) => ({ url, alt, width: 1200, height: 900 });
const site = {
  templateId: params.get("id") || "E", appearance: { theme: params.get("theme") === "dark" ? "dark" as const : "light" as const, accent: "#" + (params.get("accent") || "0D7568") },
  brandName: sparse ? "A very long cleaning business name with carefully considered personal service" : "Juniper Cleaning Co.",
  bio: sparse ? "" : "A fresh space. A little more time for you.\nThoughtful cleaning for homes and workplaces throughout our community.",
  serviceArea: sparse ? "" : "Tampa Bay", additionalServiceAreas: [], publicEmail: "hello@example.test", publicPhone: "555-555-0100",
  services: sparse ? [] : ["Home cleaning", "Deep cleaning", "Move-in & move-out", "Office cleaning"],
  heroImageUrl: sparse ? null : home,
  presentation: { serviceDetails: [{ index: 0, name: "Home cleaning", description: "Regular care for the rooms you use every day.", included: "Kitchen, bathrooms and living spaces" }], quote: { label: "Let's talk cleaning", text: "Tell us about your space. We’ll help you find the right service." } },
  media: sparse ? undefined : {
    gallery: [{ id: "living", kind: "photo" as const, title: "Room to unwind", caption: "Our photography review fixture.", image: image(home, "A bright living room") }, { id: "kitchen", kind: "photo" as const, title: "Everyday spaces", caption: "Kitchen photography review fixture.", image: image(kitchen, "A kitchen interior") }, { id: "pair", kind: "pair" as const, title: "Before & after layout", caption: "Fixture images demonstrate the paired media layout; these are not actual cleaning results.", before: image(kitchen, "First fixture image"), after: image(home, "Second fixture image") }],
    team: [{ id: "one", name: "Alex Rivera", role: "Founder & cleaner", bio: "A personal approach to caring for your space.", portrait: image(portrait, "Fictional team portrait fixture") }, { id: "two", name: "Sam Morgan", role: "Client care", bio: "Here to help with questions and scheduling." }],
  },
  resources: sparse ? [] : [{ id: "guide", title: "Preparing for your first clean", description: "A helpful guide to getting started.", bytes: 24000, url: "https://example.test/microsite-resource/juniper/guide/version" }],
};
const sections = publicMiniSiteSections([{ id: "services", enabled: true }, { id: "team", enabled: true }, { id: "gallery", enabled: true }, { id: "resources", enabled: true }, { id: "serviceArea", enabled: true }]);
createRoot(document.getElementById("root")!).render(<MiniSiteContent site={site} slug="juniper" sections={sections} publicRequestToken="fixture-only" reviews={[]} addOns={[]} />);
