import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { requireOwnerSession } from "./lib/sessionAuth";
import { legalKind, legalLocale, legalDocumentView } from "./lib/legalModel";
import { approvedLegalRelease, previouslyPublishedLegalReleases } from "../shared/legal/release";
import { currentLegalDocument, publicLegalDocument, legalPath, readyLegalRelease, type LegalDocument, type LegalRelease } from "../shared/legal/registry";
const publicationEnabled = () => process.env.SCRUB_ENABLE_LEGAL_PUBLICATION === "true";
const acceptanceEnabled = () => process.env.SCRUB_ENABLE_PROSPECTIVE_LEGAL_ACCEPTANCE === "true";
function historicalRelease(version: string) {
  return previouslyPublishedLegalReleases.find(r => r.version === version && readyLegalRelease(r)) ?? null;
}
function view(doc: LegalDocument, release: LegalRelease | null) {
  const current = currentLegalDocument(doc.kind, doc.locale, approvedLegalRelease, publicationEnabled());
  return { ...doc, publishedAt: release?.publishedAt ?? null, effectiveAt: release?.effectiveAt ?? null,
    acceptanceAvailable: !!(current?.version === doc.version && doc.kind === "terms" && approvedLegalRelease!.companyTermsAcceptance && acceptanceEnabled()) };
}
export const current = query({
  args: { kind: legalKind, locale: legalLocale, refreshKey: v.optional(v.number()) }, returns: v.union(legalDocumentView, v.null()),
  handler: async (_ctx, args) => {
    const doc = currentLegalDocument(args.kind, args.locale, approvedLegalRelease, publicationEnabled());
    return doc ? view(doc, approvedLegalRelease) : null;
  },
});
export const version = query({
  args: { kind: legalKind, version: v.string(), locale: legalLocale, refreshKey: v.optional(v.number()) }, returns: v.union(legalDocumentView, v.null()),
  handler: async (_ctx, args) => {
    const history = historicalRelease(args.version);
    const release = history ?? approvedLegalRelease;
    const doc = publicLegalDocument(args.kind, args.version, args.locale, release, !!history || publicationEnabled());
    return doc ? view(doc, doc.stage === "historical_capture" ? null : release) : null;
  },
});
/** Optional prospective company-terms capability, never an entitlement check or acceptance wall. */
export const accept = mutation({
  args: { sessionToken: v.string(), companyId: v.id("companies"), version: v.string(), locale: legalLocale,
    payloadSha256: v.string(), purpose: v.literal("company_terms"), affirmative: v.literal(true) },
  returns: v.object({ acceptedAt: v.number(), alreadyRecorded: v.boolean() }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    if (owner.companyId !== args.companyId || !await ctx.db.get(owner.companyId)) throw new Error("Access denied");
    const doc = currentLegalDocument("terms", args.locale, approvedLegalRelease, publicationEnabled());
    if (!doc || !acceptanceEnabled() || !approvedLegalRelease!.companyTermsAcceptance ||
        doc.version !== args.version || doc.sha256 !== args.payloadSha256) throw new Error("Legal acceptance is not available for this document");
    const existing = await ctx.db.query("legalAcceptances")
      .withIndex("by_company_user_version_locale", q => q.eq("companyId", owner.companyId).eq("userId", owner._id).eq("version", doc.version).eq("locale", doc.locale)).unique();
    if (existing) {
      if (existing.payloadSha256 !== doc.sha256) throw new Error("Legal document integrity conflict");
      return { acceptedAt: existing.acceptedAt, alreadyRecorded: true };
    }
    const acceptedAt = Date.now();
    await ctx.db.insert("legalAcceptances", { companyId: owner.companyId, userId: owner._id, kind: "terms", purpose: args.purpose,
      version: doc.version, locale: doc.locale, payloadSha256: doc.sha256, documentPath: legalPath(doc), acceptedAt,
      publishedAt: approvedLegalRelease!.publishedAt, effectiveAt: approvedLegalRelease!.effectiveAt });
    return { acceptedAt, alreadyRecorded: false };
  },
});
