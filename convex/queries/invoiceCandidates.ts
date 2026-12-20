import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import { query, type QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { requireOwnerOrManagerCapability } from "../lib/sessionAuth";
import { resolveJobInvoiceablePricing } from "../lib/jobPricing";
import { requireJobFinancialSettlement } from "../lib/subscriptionOperations";
import { sharedJobAccess } from "../lib/sharedJobAuthorization";

const auth = { userId: v.id("users"), sessionToken: v.string() };
const candidate = v.object({
  jobId: v.id("jobs"), date: v.string(), location: v.string(), client: v.union(v.string(), v.null()),
  clientId: v.union(v.id("clientRelationships"), v.null()), propertyId: v.union(v.id("properties"), v.null()),
  commercialAccountId: v.union(v.id("commercialAccounts"), v.null()),
  status: v.string(), reason: v.string(), amountCents: v.union(v.number(), v.null()),
  existing: v.union(v.null(), v.object({ id: v.id("invoices"), number: v.string(), status: v.string() })),
});

async function summarize(ctx: QueryCtx, job: Doc<"jobs">) {
  const [property, relationship, invoices, access] = await Promise.all([
    job.propertyId ? ctx.db.get(job.propertyId) : null,
    job.clientRelationshipId ? ctx.db.get(job.clientRelationshipId) : null,
    ctx.db.query("invoices").withIndex("by_companyId_sourceJobId", q =>
      q.eq("companyId", job.companyId).eq("sourceJobId", job._id)).take(101),
    sharedJobAccess(ctx, job),
  ]);
  const existing = invoices.find(i => i.status !== "void");
  let reason: string;
  let amountCents: number | null = existing?.totalCents ?? null;
  if (!access.allowed || job.sharedFromJobId || job.sharedFromCompanyName) reason = "shared_review";
  else if (job.commercialAccountId) reason = "commercial_job";
  else if (existing) reason = "existing";
  else {
    const readiness = await resolveJobInvoiceablePricing(ctx, job._id, job.companyId);
    reason = readiness.ok ? "ready" : readiness.reason;
    if (readiness.ok) amountCents = readiness.totalCents;
    if (relationship?.companyId === job.companyId && relationship.status !== "active" && job.clientRelationshipId) reason = "inactive_client";
    try { await requireJobFinancialSettlement(ctx, job); } catch { reason = "settlement_review"; }
    if (invoices.length > 100) reason = "invalid_snapshot";
  }
  return {
    jobId: job._id, date: job.scheduledDate,
    location: property?.companyId === job.companyId ? property.name || property.address : job.propertySnapshot?.name || "",
    client: relationship?.companyId === job.companyId ? relationship.displayName : null,
    clientId: relationship?.companyId === job.companyId ? relationship._id : null,
    propertyId: property?.companyId === job.companyId ? property._id : null,
    commercialAccountId: job.commercialAccountId ?? null,
    status: job.status, reason,
    amountCents,
    existing: existing ? { id: existing._id, number: existing.invoiceNumber, status: existing.status } : null,
  };
}

export const list = query({
  args: { ...auth, paginationOpts: paginationOptsValidator, search: v.string(), from: v.optional(v.string()), through: v.optional(v.string()) },
  returns: paginationResultValidator(candidate),
  handler: async (ctx, args) => {
    const actor = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageInvoices");
    if (args.search.length > 100 || args.paginationOpts.numItems > 25 || args.paginationOpts.numItems < 1) throw Error("Invalid search");
    for (const date of [args.from, args.through]) if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Invalid date");
    if (args.from && args.through && args.from > args.through) throw Error("Invalid date range");
    const result = await ctx.db.query("jobs").withIndex("by_companyId_scheduledDate", q => {
      const range = q.eq("companyId", actor.companyId);
      if (args.from && args.through) return range.gte("scheduledDate", args.from).lte("scheduledDate", args.through);
      if (args.from) return range.gte("scheduledDate", args.from);
      if (args.through) return range.lte("scheduledDate", args.through);
      return range;
    }).order("desc").paginate(args.paginationOpts);
    const rows = await Promise.all(result.page.map(job => summarize(ctx, job)));
    const search = args.search.trim().toLocaleLowerCase();
    return { ...result, page: rows.filter(row => !search || [row.location, row.client, row.date].some(s => s?.toLocaleLowerCase().includes(search))) };
  },
});

export const get = query({
  args: { ...auth, jobId: v.id("jobs") },
  returns: v.union(candidate, v.null()),
  handler: async (ctx, args) => {
    const actor = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageInvoices");
    const job = await ctx.db.get(args.jobId);
    if (!job || job.companyId !== actor.companyId) return null;
    return summarize(ctx, job);
  },
});

export const accounts = query({
  args: { ...auth, paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(v.object({ id: v.id("commercialAccounts"), name: v.string() })),
  handler: async (ctx, args) => {
    const actor = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageInvoices");
    if (args.paginationOpts.numItems > 25 || args.paginationOpts.numItems < 1) throw Error("Invalid page");
    const result = await ctx.db.query("commercialAccounts").withIndex("by_companyId", q => q.eq("companyId", actor.companyId)).order("desc").paginate(args.paginationOpts);
    return { ...result, page: result.page.map(account => ({ id: account._id, name: account.clientName })) };
  },
});