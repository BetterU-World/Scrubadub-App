import { restrictedOperations, requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { ConvexError, v, type Infer } from "convex/values";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireOwnerSession } from "./lib/sessionAuth";
import { checkRateLimit } from "./lib/rateLimit";
import { approvedResource, currentDesignation, eligibleResource, fileInspection, inspectionDesignation, pdfV2Enabled, pdfV3Enabled, pdfPolicyEnabled, publicPdfInspectionMaxBytes } from "./lib/micrositeResources";
import { miniSiteSectionEnabled } from "./lib/miniSiteSections";
import { isMiniSitePublished, validMiniSiteSlug } from "./lib/miniSiteSeo";
import { PDF_LIMITS, PDF_POLICY, PDF_POLICY_V2, PDF_POLICY_V3, resourceEntryId, pdfDiagnostics, pdfReason } from "./lib/micrositeResourcesModel";
import { supportedPdfIdentity, pdfInspector, type PdfPolicy } from "../packages/frontend/src/lib/micrositePdfContract";
import { pdfOwnerReason, pdfUnavailable, readPdfWorkerResult, validPdfDiagnostics } from "../packages/frontend/src/lib/micrositePdfDiagnostics";

const resourceId = v.id("companyResources");
const jobId = v.id("micrositePdfInspections");
const outcome = v.union(v.literal("passed"), v.literal("rejected"), v.literal("unavailable"));
const staffArgs = { sessionToken: v.string(), resourceId };

export const uploadLimit = query({
  args: { sessionToken: v.string() }, returns: v.number(),
  handler: async (ctx, { sessionToken }) => {
    await requireOwnerSession(ctx, sessionToken);
    return publicPdfInspectionMaxBytes();
  },
});

export const list = query({
  args: { sessionToken: v.string(), selected: v.optional(v.array(resourceId)) },
  returns: v.array(v.object({
    id: resourceId, title: v.string(), filename: v.string(), mime: v.string(), bytes: v.number(),
    eligible: v.boolean(), designated: v.boolean(), canRetry: v.boolean(),
    version: v.optional(v.string()), approval: v.optional(v.string()),
    state: v.union(v.literal("unchecked"), v.literal("checking"), outcome),
    reason: v.optional(pdfReason),
    inspectionPolicy: v.optional(v.string()), canReinspect: v.optional(v.boolean()),
    reinspectionPolicy: v.optional(v.union(v.literal(PDF_POLICY_V2),v.literal(PDF_POLICY_V3))),
  })),
  handler: async (ctx, { sessionToken, selected }) => {
    const owner = await requireOwnerSession(ctx, sessionToken);
    const rows = await ctx.db.query("companyResources").withIndex("by_company_status_updated",
      (q) => q.eq("companyId", owner.companyId).eq("status", "active")).order("desc").take(200);
    const listed = new Set(rows.map(({ _id }) => _id));
    for (const id of new Set(selected?.slice(0, PDF_LIMITS.entries))) {
      if (listed.has(id)) continue;
      const document = await ctx.db.get(id);
      if (document?.companyId === owner.companyId) rows.push(document);
    }
    const maxBytes = publicPdfInspectionMaxBytes();
    return Promise.all(rows.map(async (resource) => {
      const withinPolicy = eligibleResource(resource, owner.companyId);
      const approved = currentDesignation(resource);
      const candidatePolicy = resource.publicPdfCandidate?.policy;
      const candidate = candidatePolicy ? inspectionDesignation(resource, candidatePolicy) : undefined;
      const designation = approved?.approval ? approved : candidate ?? approved;
      const policy = (designation?.policy ?? (pdfV3Enabled() ? PDF_POLICY_V3 : pdfV2Enabled() ? PDF_POLICY_V2 : PDF_POLICY)) as PdfPolicy;
      const designated = withinPolicy && !!designation;
      const inspection = designated ? await fileInspection(ctx, resource, policy) : null;
      const eligible = withinPolicy && (resource.sizeBytes <= maxBytes || inspection !== null);
      const state = inspection?.status === "checking" && inspection.leaseUntil <= Date.now()
        ? "unavailable" as const : inspection?.status ?? "unchecked" as const;
      const reason = inspection?.status === "checking" && state === "unavailable" ? "CHECK_TIMEOUT" as const
        : pdfOwnerReason(state, inspection?.diagnostics);
      const reinspectionPolicy: typeof PDF_POLICY_V2 | typeof PDF_POLICY_V3 | undefined = state === "rejected" && !approved?.approval && resource.sizeBytes <= maxBytes
        ? pdfV3Enabled() && policy !== PDF_POLICY_V3 ? PDF_POLICY_V3
          : pdfV2Enabled() && policy === PDF_POLICY ? PDF_POLICY_V2 : undefined : undefined;
      return {
        id: resource._id, title: resource.title, filename: resource.originalFileName, mime: resource.mimeType,
        bytes: resource.sizeBytes, eligible, designated, state, canRetry: pdfPolicyEnabled(policy) && (!inspection || inspection.attempts < PDF_LIMITS.attempts),
        ...(reason ? { reason } : {}),
        inspectionPolicy: policy,
        canReinspect: !!reinspectionPolicy, ...(reinspectionPolicy ? { reinspectionPolicy } : {}),
        ...(designated && state === "passed" ? { version: designation?.key, approval: designation?.approval } : {}),
      };
    }));
  },
});

export const requestInspection = mutation({
  args: { ...staffArgs, designate: v.literal(true), policy: v.optional(v.union(v.literal(PDF_POLICY_V2), v.literal(PDF_POLICY_V3))) }, returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    await requireSubscriptionOperation(ctx, owner.companyId, "operational_configuration");
    const resource = await ctx.db.get(args.resourceId);
    if (!eligibleResource(resource, owner.companyId) ||
      (await ctx.db.system.get("_storage", resource.storageId))?.size !== resource.sizeBytes) throw new ConvexError("PDF_VERSION_UNAVAILABLE");
    const now = Date.now();
    const policy = args.policy ?? PDF_POLICY;
    if (currentDesignation(resource)?.approval && currentDesignation(resource)?.policy !== policy) throw new ConvexError("PDF_V2_UNAVAILABLE");
    if (policy !== PDF_POLICY && (!pdfPolicyEnabled(policy) || currentDesignation(resource)?.approval)) throw new ConvexError(policy === PDF_POLICY_V3 ? "PDF_V3_UNAVAILABLE" : "PDF_V2_UNAVAILABLE");
    const existing = inspectionDesignation(resource, policy);
    const designation = existing ?? { storageId: resource.storageId, key: crypto.randomUUID(), changesAt: now, policy, inspector: pdfInspector(policy) };
    if (!existing) {
      await ctx.db.patch(resource._id, policy !== PDF_POLICY ? { publicPdfCandidate: designation } : { publicDesignation: designation });
    }
    const current = await fileInspection(ctx, resource, policy);
    if (current?.status === "passed" || current?.status === "rejected" ||
      (current?.status === "checking" && current.leaseUntil > now && (policy === PDF_POLICY || current.designationKey === designation.key))) return null;
    if (resource.sizeBytes > publicPdfInspectionMaxBytes()) throw new ConvexError("PDF_SIZE_UNAVAILABLE");
    if ((current?.attempts ?? 0) >= PDF_LIMITS.attempts) throw new ConvexError("PDF_RETRY_LIMIT");
    const usage = await ctx.db.query("micrositePdfUsage").withIndex("by_key", (q) => q.eq("key", "global")).unique();
    const day = Math.floor(now / 86_400_000);
    const launches = (usage?.day === day ? usage.launches : 0) + 1;
    const active = await ctx.db.query("micrositePdfInspections").withIndex("by_status_lease",
      (q) => q.eq("status", "checking").gt("leaseUntil", now)).take(PDF_LIMITS.concurrent);
    if (usage?.suspended || launches > PDF_LIMITS.daily || active.length >= PDF_LIMITS.concurrent) throw new ConvexError("PDF_CHECK_CAPACITY");
    try {
      await checkRateLimit(ctx, { key: `public-pdf:${owner.companyId}`, limit: PDF_LIMITS.companyHourly, windowMs: 3_600_000 });
    } catch (error) {
      if (error instanceof ConvexError) throw new ConvexError("PDF_CHECK_CAPACITY");
      throw error;
    }
    if (usage) await ctx.db.patch(usage._id, { day, launches });
    else await ctx.db.insert("micrositePdfUsage", { key: "global", day, launches, suspended: false });
    const nonce = crypto.randomUUID();
    const run = { status: "checking" as const, nonce, leaseUntil: now + PDF_LIMITS.leaseMs, claimed: false,
      checkedAt: now, attempts: (current?.attempts ?? 0) + 1, diagnostics: undefined,
      ...(policy !== PDF_POLICY ? { designationKey: designation.key } : {}) };
    const id = current?._id ?? await ctx.db.insert("micrositePdfInspections", {
      ...run, companyId: owner.companyId, resourceId: resource._id, storageId: resource.storageId,
      policy, inspector: pdfInspector(policy),
    });
    if (current) await ctx.db.patch(id, run);
    await ctx.scheduler.runAfter(0, internal.micrositeResources.inspect, { jobId: id, nonce });
    await ctx.scheduler.runAfter(PDF_LIMITS.leaseMs, internal.micrositeResources.expireInspection, { jobId: id, nonce });
    return null;
  },
});

export const approve = mutation({
  args: { ...staffArgs, acknowledged: v.literal(true), expectedVersion: v.string(), policy: v.optional(v.union(v.literal(PDF_POLICY_V2), v.literal(PDF_POLICY_V3))) }, returns: v.string(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    await requireSubscriptionOperation(ctx, owner.companyId, "operational_configuration");
    const resource = await ctx.db.get(args.resourceId);
    const policy = args.policy ?? PDF_POLICY;
    const designation = resource && inspectionDesignation(resource, policy);
    if (!pdfPolicyEnabled(policy) && !designation?.approval) throw new ConvexError(policy === PDF_POLICY_V3 ? "PDF_V3_UNAVAILABLE" : "PDF_V2_UNAVAILABLE");
    if (!eligibleResource(resource, owner.companyId) || designation?.key !== args.expectedVersion ||
      (await fileInspection(ctx, resource, policy))?.status !== "passed" ||
      (await ctx.db.system.get("_storage", resource.storageId))?.size !== resource.sizeBytes) throw new ConvexError("PDF_VERSION_UNAVAILABLE");
    if (designation.approval) return designation.approval;
    const approval = crypto.randomUUID();
    if (policy !== PDF_POLICY && currentDesignation(resource)?.approval) throw new ConvexError("PDF_V2_UNAVAILABLE");
    await ctx.db.patch(resource._id, { publicDesignation: { ...designation, approval }, ...(policy !== PDF_POLICY ? { publicPdfCandidate: undefined } : {}) });
    return approval;
  },
});

export const revokeDesignation = mutation({
  args: staffArgs, returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    const resource = await ctx.db.get(args.resourceId);
    if (!resource || resource.companyId !== owner.companyId) throw new Error("Resource unavailable.");
    await ctx.db.patch(resource._id, { publicDesignation: undefined, publicPdfCandidate: undefined });
    return null;
  },
});

export const claimTransfer = internalMutation({
  args: { jobId, nonce: v.string(), policy: v.optional(v.string()), inspector: v.optional(v.string()) },
  returns: v.union(v.null(), v.object({ storageId: v.id("_storage"), bytes: v.number() })),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job || job.nonce !== args.nonce || job.status !== "checking" || job.claimed || job.leaseUntil <= Date.now() ||
      !supportedPdfIdentity(job.policy, job.inspector) ||
      (args.policy !== undefined && (args.policy !== job.policy || args.inspector !== job.inspector)) ||
      (job.policy !== PDF_POLICY && (args.policy !== job.policy || args.inspector !== job.inspector))) return null;
    const usage = await ctx.db.query("micrositePdfUsage").withIndex("by_key", (q) => q.eq("key", "global")).unique();
    const resource = await ctx.db.get(job.resourceId);
    if (usage?.suspended || !eligibleResource(resource, job.companyId) || resource.storageId !== job.storageId ||
      !inspectionDesignation(resource, job.policy) ||
      (job.policy !== PDF_POLICY && inspectionDesignation(resource, job.policy)?.key !== job.designationKey) ||
      (await ctx.db.system.get("_storage", job.storageId))?.size !== resource.sizeBytes) return null;
    await ctx.db.patch(job._id, { claimed: true });
    return { storageId: job.storageId, bytes: resource.sizeBytes };
  },
});

export const finish = internalMutation({
  args: { jobId, nonce: v.string(), status: outcome, diagnostics: v.optional(pdfDiagnostics), policy: v.optional(v.string()), inspector: v.optional(v.string()) }, returns: v.null(),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job || job.status !== "checking" || job.nonce !== args.nonce || job.leaseUntil <= Date.now()) return null;
    const resource = await ctx.db.get(job.resourceId);
    const current = eligibleResource(resource, job.companyId) && resource.storageId === job.storageId &&
      supportedPdfIdentity(job.policy, job.inspector) && !!inspectionDesignation(resource, job.policy) &&
      (job.policy === PDF_POLICY || inspectionDesignation(resource, job.policy)?.key === job.designationKey);
    const result = !current ? pdfUnavailable("version", "VERSION_CHANGED") : !job.claimed ? pdfUnavailable("transfer")
      : args.policy !== undefined && (args.policy !== job.policy || args.inspector !== job.inspector) ? pdfUnavailable()
      : job.policy !== PDF_POLICY && (args.policy !== job.policy || args.inspector !== job.inspector || args.diagnostics === undefined) ? pdfUnavailable()
      : args.diagnostics !== undefined && !validPdfDiagnostics(args.status, args.diagnostics) ? pdfUnavailable()
      : { status: args.status, diagnostics: args.diagnostics };
    await ctx.db.patch(job._id, { ...result, checkedAt: Date.now(), leaseUntil: 0, nonce: undefined });
    return null;
  },
});

export const expireInspection = internalMutation({
  args: { jobId, nonce: v.string() }, returns: v.null(),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (job?.status === "checking" && job.nonce === args.nonce && job.leaseUntil <= Date.now()) {
      await ctx.db.patch(job._id, { ...pdfUnavailable("lease", "CHECK_TIMEOUT"), nonce: undefined, checkedAt: Date.now(), leaseUntil: 0 });
    }
    return null;
  },
});

export const inspect = internalAction({
  args: { jobId, nonce: v.string() }, returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    let result: { status: Infer<typeof outcome>; diagnostics?: Infer<typeof pdfDiagnostics> } = pdfUnavailable();
    const controller = new AbortController();
    const identity = await ctx.runQuery(internal.micrositeResources.inspectionIdentity, args);
    if (!identity) return null;
    try {
      const target = new URL(process.env.MICROSITE_PDF_WORKER_URL ?? "");
      const key = process.env.MICROSITE_PDF_WORKER_KEY;
      if (target.protocol !== "https:" || target.pathname !== "/api/microsite-pdf-inspect" || !key || key.length < 32) throw new Error("Worker unavailable");
      const timer = setTimeout(() => controller.abort(), 55_000);
      try {
        const response = await fetch(target, {
          method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ ...args, ...(identity.policy !== PDF_POLICY ? identity : {}) }), redirect: "error", signal: controller.signal,
        });
        result = await readPdfWorkerResult(response, identity.policy as PdfPolicy);
        if (controller.signal.aborted) result = pdfUnavailable("worker", "CHECK_TIMEOUT");
      } finally { clearTimeout(timer); }
    } catch { result = pdfUnavailable("worker", controller.signal.aborted ? "CHECK_TIMEOUT" : "CHECK_UNAVAILABLE"); }
    await ctx.runMutation(internal.micrositeResources.finish, { ...args, ...result, ...(identity.policy !== PDF_POLICY ? identity : {}) });
    return null;
  },
});

export const inspectionIdentity = internalQuery({
  args: { jobId, nonce: v.string() }, returns: v.union(v.null(), v.object({ policy: v.string(), inspector: v.string() })),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    return job?.status === "checking" && job.nonce === args.nonce && job.leaseUntil > Date.now() &&
      supportedPdfIdentity(job.policy, job.inspector) ? { policy: job.policy, inspector: job.inspector } : null;
  },
});

export const setInspectionSuspension = internalMutation({
  args: { suspended: v.boolean() }, returns: v.null(),
  handler: async (ctx, { suspended }) => {
    const usage = await ctx.db.query("micrositePdfUsage").withIndex("by_key", (q) => q.eq("key", "global")).unique();
    if (usage) await ctx.db.patch(usage._id, { suspended });
    else await ctx.db.insert("micrositePdfUsage", { key: "global", day: -1, launches: 0, suspended });
    return null;
  },
});

export const forDelivery = internalMutation({
  args: { slug: v.string(), entryId: v.string(), key: v.string() },
  returns: v.union(v.null(), v.literal("limited"), v.object({ storageId: v.id("_storage"), bytes: v.number() })),
  handler: async (ctx, args) => {
    if (!validMiniSiteSlug(args.slug) || !resourceEntryId.test(args.entryId) || !resourceEntryId.test(args.key)) return null;
    const site = await ctx.db.query("companySites").withIndex("by_slug", (q) => q.eq("slug", args.slug)).first();
    if (!site || !isMiniSitePublished(site) || await restrictedOperations(ctx, site.companyId) || site.mediaDeliverySuspended ||
      !miniSiteSectionEnabled(site.sections, "resources") || !await ctx.db.get(site.companyId)) return null;
    const entry = site.resources?.find(({ id, enabled, approval }) => enabled && id === args.entryId && approval === args.key);
    const resource = entry && await approvedResource(ctx, site.companyId, entry);
    if (!resource) return null;
    const now = Date.now();
    const bucket = await ctx.db.query("micrositePdfDelivery").withIndex("by_company", (q) => q.eq("companyId", site.companyId)).unique();
    const fresh = !bucket || bucket.windowStart + 3_600_000 <= now;
    const bytes = (fresh ? 0 : bucket.bytes) + resource.sizeBytes;
    if (bytes > PDF_LIMITS.downloadBytesHourly) return "limited";
    if (bucket) await ctx.db.patch(bucket._id, { bytes, windowStart: fresh ? now : bucket.windowStart });
    else await ctx.db.insert("micrositePdfDelivery", { companyId: site.companyId, bytes, windowStart: now });
    return { storageId: resource.storageId, bytes: resource.sizeBytes };
  },
});
