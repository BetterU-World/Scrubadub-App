import { v } from "convex/values";
import { defineTable } from "convex/server";
export const legalKind = v.union(v.literal("privacy"), v.literal("terms"));
export const legalLocale = v.union(v.literal("en"), v.literal("es"));
const legalReference = v.object({ version: v.string(), locale: legalLocale, sha256: v.string(), path: v.string() });
export const checkoutLegalReferences = v.object({ terms: legalReference, privacy: legalReference });
export const legalDocumentView = v.object({
  kind: legalKind, version: v.string(), locale: legalLocale,
  stage: v.union(v.literal("historical_capture"), v.literal("candidate"), v.literal("final")),
  title: v.string(), content: v.string(), sha256: v.string(), sourceRef: v.string(), sourceSha256: v.string(),
  capturedOn: v.string(), subscriptionsHeading: v.union(v.string(), v.null()),
  publishedAt: v.union(v.number(), v.null()), effectiveAt: v.union(v.number(), v.null()), acceptanceAvailable: v.boolean(),
});
export const legalTables = {
  legalAcceptances: defineTable({
    companyId: v.id("companies"), userId: v.id("users"), kind: v.literal("terms"),
    purpose: v.literal("company_terms"), version: v.string(), locale: legalLocale, payloadSha256: v.string(),
    documentPath: v.string(), acceptedAt: v.number(), publishedAt: v.number(), effectiveAt: v.number(),
  }).index("by_company_user_version_locale", ["companyId", "userId", "version", "locale"]),
};
