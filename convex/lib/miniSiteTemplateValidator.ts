import { v } from "convex/values";
import { MINI_SITE_TEMPLATE_IDS } from "./miniSiteTemplates";

export const miniSiteTemplateValidator = v.union(...MINI_SITE_TEMPLATE_IDS.map(id => v.literal(id)));
