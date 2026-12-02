export const MINI_SITE_TEMPLATES = {
  A: { nameKey: "siteBuilder.templateA", descriptionKey: "siteBuilder.templateADesc", theme: "light", layout: "classic" },
  B: { nameKey: "siteBuilder.templateB", descriptionKey: "siteBuilder.templateBDesc", theme: "dark", layout: "classic" },
  C: { nameKey: "siteBuilder.templateC", descriptionKey: "siteBuilder.templateCDesc", theme: "light", layout: "signature" },
  D: { nameKey: "siteBuilder.templateD", descriptionKey: "siteBuilder.templateDDesc", theme: "dark", layout: "impact" },
  E: { nameKey: "siteBuilder.templateE", descriptionKey: "siteBuilder.templateEDesc", theme: "light", layout: "serenity" },
  F: { nameKey: "siteBuilder.templateF", descriptionKey: "siteBuilder.templateFDesc", theme: "light", layout: "executive" },
  G: { nameKey: "siteBuilder.templateG", descriptionKey: "siteBuilder.templateGDesc", theme: "light", layout: "vibrant" },
  H: { nameKey: "siteBuilder.templateH", descriptionKey: "siteBuilder.templateHDesc", theme: "light", layout: "essential" },
} as const;

export type MiniSiteTemplateId = keyof typeof MINI_SITE_TEMPLATES;
export type MiniSiteLayout = (typeof MINI_SITE_TEMPLATES)[MiniSiteTemplateId]["layout"];
export type DesignedMiniSiteLayout = Exclude<MiniSiteLayout, "classic">;

export const MINI_SITE_TEMPLATE_IDS = Object.keys(MINI_SITE_TEMPLATES) as MiniSiteTemplateId[];

export function miniSiteTemplate(id: string) {
  return MINI_SITE_TEMPLATE_IDS.find(templateId => templateId === id)
    ? MINI_SITE_TEMPLATES[id as MiniSiteTemplateId]
    : MINI_SITE_TEMPLATES.A;
}
