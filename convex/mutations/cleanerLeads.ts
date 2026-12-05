import { requireSubscriptionOperation } from "../lib/subscriptionOperations";
import { mutation } from "../_generated/server";
import { v } from "convex/values";
import { requireOwnerSession } from "../lib/sessionAuth";
import { checkRateLimit } from "../lib/rateLimit";
import { resolveApplication } from "../lib/applicationAvailability";
import { publicText, publicEmail } from "../lib/publicIntakeValidation";

/**
 * Public mutation – called by external visitors via a company's mini-site
 * cleaner application page.  No authentication required; the company is
 * resolved server-side from the slug.  companyId is NEVER accepted from
 * the client.
 */
export const createCleanerLeadBySlug = mutation({
  args: {
    slug: v.string(),
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    city: v.optional(v.string()),
    hasCar: v.optional(v.boolean()),
    experience: v.optional(v.string()),
    availability: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, args) => {
    // Rate limit: 3 public form submissions per 10 min per email
    await checkRateLimit(ctx, {
      key: `e:${args.email.trim().toLowerCase()}:createCleanerLead`,
      limit: 3,
      windowMs: 600_000,
    });

    const resolved = await resolveApplication(ctx, args.slug);
    if (!resolved) throw new Error("Invalid application link");
    const name = publicText(args.name, 200, true);
    const email = publicEmail(args.email);
    for (const value of [args.experience, args.availability, args.notes]) publicText(value, 2000);
    publicText(args.phone, 80); publicText(args.city, 200);

    await ctx.db.insert("cleanerLeads", {
      companyId: resolved.company._id,
      createdAt: Date.now(),
      status: "new",
      name,
      email,
      phone: args.phone?.trim() || undefined,
      city: args.city?.trim() || undefined,
      hasCar: args.hasCar,
      experience: args.experience?.trim() || undefined,
      availability: args.availability?.trim() || undefined,
      notes: args.notes?.trim() || undefined,
    });

    return { ok: true };
  },
});

/**
 * Update the status of a cleaner lead.
 * Auth-gated: caller must be an owner in the same company as the lead.
 */
export const updateCleanerLeadStatus = mutation({
  args: {
    leadId: v.id("cleanerLeads"),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
    status: v.union(
      v.literal("reviewed"),
      v.literal("contacted"),
      v.literal("archived")
    ),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, owner.companyId, "operational_configuration");

    const lead = await ctx.db.get(args.leadId);
    if (!lead) {
      throw new Error("Lead not found");
    }
    if (lead.companyId !== owner.companyId) {
      throw new Error("Access denied");
    }

    await ctx.db.patch(args.leadId, { status: args.status });
  },
});
