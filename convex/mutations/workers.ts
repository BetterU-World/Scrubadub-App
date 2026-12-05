import { requireSubscriptionOperation } from "../lib/subscriptionOperations";
import { internalMutation, mutation } from "../_generated/server";
import { v } from "convex/values";
import { logAudit } from "../lib/helpers";
import { requireActiveWorkerProfile, requireOwnerSession, requireOwnerOrManagerCapability } from "../lib/sessionAuth";
import { revokeAllSessionsForPrincipal } from "../lib/sessionRevocation";
import { writeSecurityEvent } from "../lib/securityEvents";
import { cleanerLimit, planDisplayName, tierToScrubPlan } from "../lib/plans";

const workerTypeValidator = v.union(
  v.literal("w2_employee"),
  v.literal("contractor_1099"),
  v.literal("maintenance_contractor"),
  v.literal("vendor")
);

const workerRoleValidator = v.union(
  v.literal("cleaner"),
  v.literal("manager"),
  v.literal("maintenance"),
  v.literal("inspector"),
  v.literal("team_lead")
);

const workerStatusValidator = v.union(
  v.literal("pending"),
  v.literal("active"),
  v.literal("inactive"),
  v.literal("archived")
);

const onboardingStatusValidator = v.union(
  v.literal("not_started"),
  v.literal("in_progress"),
  v.literal("blocked"),
  v.literal("complete"),
  v.literal("waived")
);

const jobEligibilityStatusValidator = v.union(
  v.literal("eligible"),
  v.literal("limited"),
  v.literal("ineligible"),
  v.literal("manual_review")
);

const documentTypeValidator = v.union(
  v.literal("contractor_agreement"),
  v.literal("employee_handbook_ack"),
  v.literal("w9_record"),
  v.literal("insurance_record"),
  v.literal("background_check_record"),
  v.literal("training_record"),
  v.literal("policy_ack"),
  v.literal("other")
);

const documentStatusValidator = v.union(
  v.literal("not_started"),
  v.literal("requested"),
  v.literal("received"),
  v.literal("reviewed"),
  v.literal("expired"),
  v.literal("waived")
);

const payProfileValidator = v.object({
  payType: v.optional(v.union(
    v.literal("hourly"),
    v.literal("per_job"),
    v.literal("salary"),
    v.literal("vendor_invoice"),
    v.literal("manual")
  )),
  defaultRateCents: v.optional(v.number()),
  currency: v.optional(v.string()),
  stripeConnectEnabled: v.optional(v.boolean()),
  stripeConnectUserFieldSource: v.optional(v.literal("users")),
  outsideAppPaymentNotes: v.optional(v.string()),
  taxDocsHandledOffPlatform: v.optional(v.boolean()),
});

type ExistingWorkerRole = "cleaner" | "maintenance" | "manager";

function isExistingWorkerRole(role: string): role is ExistingWorkerRole {
  return role === "cleaner" || role === "maintenance" || role === "manager";
}

function defaultWorkerTypeForRole(role: ExistingWorkerRole) {
  if (role === "maintenance") return "maintenance_contractor" as const;
  if (role === "manager") return "w2_employee" as const;
  return "contractor_1099" as const;
}

function defaultEligibilityForStatus(status: string) {
  return status === "active" ? "eligible" as const : "ineligible" as const;
}

const managerPermissionFields = {
  canSeeAllJobs: undefined,
  canCreateJobs: undefined,
  canAssignCleaners: undefined,
  canRequestRework: undefined,
  canApproveForms: undefined,
  canManageSchedule: undefined,
  canResolveRedFlags: undefined,
  canManageBusinessConfiguration: undefined,
  canManageClients: undefined,
  canManageSalesAndCommercial: undefined,
  canManageTeam: undefined,
  canViewFinancials: undefined,
  canManageInvoices: undefined,
  canManageDocuments: undefined,
  canViewAnalytics: undefined,
};

async function enforceCleanerLimitForRoleChange(ctx: any, companyId: any, target: any, nextRole: ExistingWorkerRole) {
  if (nextRole !== "cleaner" || target.role === "cleaner" || target.status !== "active") return;
  const company = await ctx.db.get(companyId);
  if (!company) throw new Error("Company not found");
  const plan = tierToScrubPlan(company.tier);
  const limit = cleanerLimit(plan);
  if (limit === null) return;
  const companyUsers = await ctx.db
    .query("users")
    .withIndex("by_companyId", (q: any) => q.eq("companyId", companyId))
    .collect();
  const activeCleaners = companyUsers.filter((user: any) => user.role === "cleaner" && user.status === "active").length;
  if (activeCleaners >= limit) {
    throw new Error(`Your ${planDisplayName(plan)} plan cleaner limit has been reached`);
  }
}

function nextProfileOnboardingStatus(items: Array<{ required?: boolean; status: string }>) {
  const requiredItems = items.filter((item) => item.required !== false);
  if (requiredItems.length === 0) return "complete";
  if (requiredItems.some((item) => item.status === "blocked")) return "blocked";
  if (requiredItems.every((item) => item.status === "complete" || item.status === "waived")) {
    return "complete";
  }
  return "in_progress";
}

function cleanOptionalString(value: string | undefined, max = 4000) {
  const trimmed = value?.trim().slice(0, max);
  return trimmed || undefined;
}

function cleanPayProfile(payProfile: any | undefined) {
  if (!payProfile) return undefined;
  return {
    ...payProfile,
    currency: payProfile.currency?.trim().toLowerCase() || "usd",
    stripeConnectUserFieldSource: payProfile.stripeConnectUserFieldSource ?? "users",
    taxDocsHandledOffPlatform: payProfile.taxDocsHandledOffPlatform ?? true,
    outsideAppPaymentNotes: cleanOptionalString(payProfile.outsideAppPaymentNotes, 1000),
  };
}

async function getExistingProfileForUser(ctx: any, userId: any) {
  const profiles = await ctx.db
    .query("workerProfiles")
    .withIndex("by_userId", (q: any) => q.eq("userId", userId))
    .take(2);
  if (profiles.length > 1) throw new Error("Worker profile requires owner review");
  const profile = profiles[0];
  if (!profile) return null;
  const user = await ctx.db.get(userId);
  if (!user || profile.companyId !== user.companyId) throw new Error("Worker profile requires owner review");
  return profile;
}

async function requireOwnedProfile(ctx: any, owner: any, workerProfileId: any) {
  const profile = await ctx.db.get(workerProfileId);
  if (!profile || profile.companyId !== owner.companyId) {
    throw new Error("Worker profile not found");
  }
  // Validate the referenced user and uniqueness before any write or revocation.
  await getExistingProfileForUser(ctx, profile.userId);
  return profile;
}

async function requireCompanyWorkerUser(ctx: any, owner: any, workerUserId: any) {
  const target = await ctx.db.get(workerUserId);
  if (!target || target.companyId !== owner.companyId) {
    throw new Error("Worker user not found");
  }
  if (!isExistingWorkerRole(target.role)) {
    throw new Error("Worker profiles can only be created for cleaners, maintenance workers, and managers");
  }
  return target;
}

async function insertDefaultProfile(ctx: any, user: any, workerType?: any) {
  if (!user.companyId || !isExistingWorkerRole(user.role)) {
    throw new Error("Worker user must be a company cleaner, maintenance worker, or manager");
  }
  const now = Date.now();
  return await ctx.db.insert("workerProfiles", {
    companyId: user.companyId,
    userId: user._id,
    workerType: workerType ?? defaultWorkerTypeForRole(user.role),
    workerStatus: user.status,
    primaryRole: user.role,
    eligibleRoles: [user.role],
    onboardingStatus: "in_progress",
    jobEligibilityStatus: defaultEligibilityForStatus(user.status),
    payProfile: {
      currency: "usd",
      stripeConnectUserFieldSource: "users",
      taxDocsHandledOffPlatform: true,
    },
    createdAt: now,
    updatedAt: now,
  });
}

export const ensureWorkerProfileForUser = internalMutation({
  args: {
    userId: v.id("users"),
    workerType: v.optional(workerTypeValidator),
  },
  handler: async (ctx, args) => {
    const db: any = ctx.db;
    const user = await db.get(args.userId);
    if (!user || !user.companyId || !isExistingWorkerRole(user.role)) return null;

    const existing = await getExistingProfileForUser({ ...ctx, db }, user._id);
    if (existing) return existing._id;

    return await insertDefaultProfile({ ...ctx, db }, user, args.workerType);
  },
});

export const backfillCompanyWorkerProfiles = mutation({
  args: { userId: v.id("users"), sessionToken: v.string() },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const db: any = ctx.db;
    const users = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", owner.companyId))
      .collect();

    let created = 0;
    let skippedExisting = 0;
    let skippedNonWorker = 0;
    for (const user of users) {
      if (!isExistingWorkerRole(user.role)) {
        skippedNonWorker += 1;
        continue;
      }
      const existing = await getExistingProfileForUser({ ...ctx, db }, user._id);
      if (existing) {
        skippedExisting += 1;
        continue;
      }
      await insertDefaultProfile({ ...ctx, db }, user);
      created += 1;
    }

    await logAudit(ctx, {
      companyId: owner.companyId,
      userId: owner._id,
      action: "backfill_worker_profiles",
      entityType: "workerProfile",
      entityId: owner.companyId,
      details: JSON.stringify({ created, skippedExisting, skippedNonWorker }),
    });

    return { created, skippedExisting, skippedNonWorker };
  },
});

export const changeOperationalRole = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    workerUserId: v.id("users"),
    role: v.union(v.literal("cleaner"), v.literal("maintenance"), v.literal("manager")),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, owner.companyId!, "operational_configuration");
    const db: any = ctx.db;
    const target = await db.get(args.workerUserId);
    if (!target || target.companyId !== owner.companyId) throw new Error("Worker user not found");
    if (!isExistingWorkerRole(target.role)) {
      throw new Error("Only cleaners, maintenance workers, and managers can change operational roles");
    }
    if (target._id === owner._id || target.role === "owner") throw new Error("Owner roles cannot be changed here");
    if (target.role === args.role) return { changed: false, previousRole: target.role, role: target.role };

    await enforceCleanerLimitForRoleChange(ctx, owner.companyId, target, args.role);
    const now = Date.now();
    const existingProfile = await getExistingProfileForUser({ ...ctx, db }, target._id);
    const userPatch: Record<string, unknown> = { role: args.role };
    if (args.role === "manager") {
      for (const key of Object.keys(managerPermissionFields)) userPatch[key] = false;
    } else {
      Object.assign(userPatch, managerPermissionFields);
    }
    await db.patch(target._id, userPatch);

    let workerProfileId;
    if (existingProfile) {
      const eligibleRoles = Array.from(new Set([...existingProfile.eligibleRoles, args.role]));
      await db.patch(existingProfile._id, {
        primaryRole: args.role,
        eligibleRoles,
        updatedAt: now,
      });
      workerProfileId = existingProfile._id;
    } else {
      workerProfileId = await db.insert("workerProfiles", {
        companyId: owner.companyId,
        userId: target._id,
        workerType: defaultWorkerTypeForRole(args.role),
        workerStatus: target.status,
        primaryRole: args.role,
        eligibleRoles: [target.role, args.role],
        onboardingStatus: "in_progress",
        jobEligibilityStatus: defaultEligibilityForStatus(target.status),
        payProfile: {
          currency: "usd",
          stripeConnectUserFieldSource: "users",
          taxDocsHandledOffPlatform: true,
        },
        createdAt: now,
        updatedAt: now,
      });
    }

    await logAudit(ctx, {
      companyId: owner.companyId,
      userId: owner._id,
      action: "change_worker_operational_role",
      entityType: "user",
      entityId: target._id,
      details: JSON.stringify({ previousRole: target.role, role: args.role, workerProfileId }),
    });

    return { changed: true, previousRole: target.role, role: args.role, workerProfileId };
  },
});

export const upsertWorkerProfile = mutation({
  returns: v.id("workerProfiles"),
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    workerUserId: v.id("users"),
    workerType: v.optional(workerTypeValidator),
    workerStatus: v.optional(workerStatusValidator),
    primaryRole: v.optional(workerRoleValidator),
    eligibleRoles: v.optional(v.array(workerRoleValidator)),
    onboardingStatus: v.optional(onboardingStatusValidator),
    jobEligibilityStatus: v.optional(jobEligibilityStatusValidator),
    payProfile: v.optional(payProfileValidator),
    manualComplianceNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, owner.companyId!, "operational_configuration");
    const db: any = ctx.db;
    const target = await requireCompanyWorkerUser({ ...ctx, db }, owner, args.workerUserId);
    const existing = await getExistingProfileForUser({ ...ctx, db }, target._id);
    const now = Date.now();

    if (!existing) {
      const profileId = await db.insert("workerProfiles", {
        companyId: owner.companyId,
        userId: target._id,
        workerType: args.workerType ?? defaultWorkerTypeForRole(target.role),
        workerStatus: args.workerStatus ?? target.status,
        primaryRole: args.primaryRole ?? target.role,
        eligibleRoles: args.eligibleRoles ?? [target.role],
        onboardingStatus: args.onboardingStatus ?? "in_progress",
        jobEligibilityStatus: args.jobEligibilityStatus ?? defaultEligibilityForStatus(target.status),
        payProfile: cleanPayProfile(args.payProfile) ?? {
          currency: "usd",
          stripeConnectUserFieldSource: "users",
          taxDocsHandledOffPlatform: true,
        },
        manualComplianceNotes: cleanOptionalString(args.manualComplianceNotes),
        createdAt: now,
        updatedAt: now,
      });
      const workerStatus = args.workerStatus ?? target.status;
      if (workerStatus !== "active") {
        await revokeAllSessionsForPrincipal(ctx, { principalType: "staff", userId: target._id }, now, "worker_profile_disabled");
        await writeSecurityEvent(ctx, {
          eventType: "account_disabled", principalType: "staff", staffUserId: target._id,
          companyId: owner.companyId, outcome: "success",
          metadata: { previousStatus: "missing", newStatus: workerStatus, source: "worker_profile" },
        });
      }
      return profileId;
    }

    const patch: Record<string, unknown> = { updatedAt: now };
    if (args.workerType !== undefined) patch.workerType = args.workerType;
    if (args.workerStatus !== undefined) patch.workerStatus = args.workerStatus;
    if (args.primaryRole !== undefined) patch.primaryRole = args.primaryRole;
    if (args.eligibleRoles !== undefined) patch.eligibleRoles = args.eligibleRoles;
    if (args.onboardingStatus !== undefined) patch.onboardingStatus = args.onboardingStatus;
    if (args.jobEligibilityStatus !== undefined) patch.jobEligibilityStatus = args.jobEligibilityStatus;
    if (args.payProfile !== undefined) patch.payProfile = cleanPayProfile(args.payProfile);
    if (args.manualComplianceNotes !== undefined) {
      patch.manualComplianceNotes = cleanOptionalString(args.manualComplianceNotes);
    }

    await db.patch(existing._id, patch);
    if (args.workerStatus !== undefined && args.workerStatus !== existing.workerStatus) {
      if (args.workerStatus !== "active") {
        await revokeAllSessionsForPrincipal(ctx, { principalType: "staff", userId: target._id }, now, "worker_profile_disabled");
      } else if (existing.workerStatus === "inactive" || existing.workerStatus === "archived") {
        await revokeAllSessionsForPrincipal(ctx, { principalType: "staff", userId: target._id }, now, "worker_profile_reactivated");
      }
      await writeSecurityEvent(ctx, {
        eventType: args.workerStatus === "active" ? "account_reactivated" : "account_disabled",
        principalType: "staff", staffUserId: target._id, companyId: owner.companyId, outcome: "success",
        metadata: { previousStatus: existing.workerStatus, newStatus: args.workerStatus, source: "worker_profile" },
      });
    }
    return existing._id;
  },
});

export const updateWorkerProfile = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    workerProfileId: v.id("workerProfiles"),
    workerType: v.optional(workerTypeValidator),
    primaryRole: v.optional(workerRoleValidator),
    eligibleRoles: v.optional(v.array(workerRoleValidator)),
    onboardingStatus: v.optional(onboardingStatusValidator),
    payProfile: v.optional(payProfileValidator),
    manualComplianceNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, owner.companyId!, "operational_configuration");
    const db: any = ctx.db;
    const profile = await requireOwnedProfile({ ...ctx, db }, owner, args.workerProfileId);

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (args.workerType !== undefined) patch.workerType = args.workerType;
    if (args.primaryRole !== undefined) patch.primaryRole = args.primaryRole;
    if (args.eligibleRoles !== undefined) patch.eligibleRoles = args.eligibleRoles;
    if (args.onboardingStatus !== undefined) patch.onboardingStatus = args.onboardingStatus;
    if (args.payProfile !== undefined) patch.payProfile = cleanPayProfile(args.payProfile);
    if (args.manualComplianceNotes !== undefined) {
      patch.manualComplianceNotes = cleanOptionalString(args.manualComplianceNotes);
    }

    await db.patch(args.workerProfileId, patch);
  },
});

export const setWorkerStatus = mutation({
  returns: v.null(),
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    workerProfileId: v.id("workerProfiles"),
    workerStatus: workerStatusValidator,
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    if (args.workerStatus === "active") await requireSubscriptionOperation(ctx, owner.companyId, "operational_configuration");
    const db: any = ctx.db;
    const profile = await requireOwnedProfile({ ...ctx, db }, owner, args.workerProfileId);
    const worker = await db.get(profile.userId);
    if (worker.role === "owner") throw new Error("Owner account lifecycle is independent of worker profiles");
    await db.patch(args.workerProfileId, {
      workerStatus: args.workerStatus,
      updatedAt: Date.now(),
    });
    if (args.workerStatus !== profile.workerStatus) {
      if (args.workerStatus !== "active") {
        await revokeAllSessionsForPrincipal(ctx, { principalType: "staff", userId: profile.userId }, Date.now(), "worker_profile_disabled");
      } else if (profile.workerStatus === "inactive" || profile.workerStatus === "archived") {
        await revokeAllSessionsForPrincipal(ctx, { principalType: "staff", userId: profile.userId }, Date.now(), "worker_profile_reactivated");
      }
      await writeSecurityEvent(ctx, {
        eventType: args.workerStatus === "active" ? "account_reactivated" : "account_disabled",
        principalType: "staff", staffUserId: profile.userId, companyId: owner.companyId, outcome: "success",
        metadata: { previousStatus: profile.workerStatus, newStatus: args.workerStatus, source: "worker_profile" },
      });
    }
  },
});

export const updateWorkerEligibility = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    workerProfileId: v.id("workerProfiles"),
    jobEligibilityStatus: jobEligibilityStatusValidator,
    eligibleRoles: v.optional(v.array(workerRoleValidator)),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    if (args.eligibleRoles?.length || args.jobEligibilityStatus === "eligible") await requireSubscriptionOperation(ctx, owner.companyId, "operational_configuration");
    const db: any = ctx.db;
    await requireOwnedProfile({ ...ctx, db }, owner, args.workerProfileId);
    await db.patch(args.workerProfileId, {
      jobEligibilityStatus: args.jobEligibilityStatus,
      ...(args.eligibleRoles !== undefined ? { eligibleRoles: args.eligibleRoles } : {}),
      updatedAt: Date.now(),
    });
  },
});

/** Delegated team administration is deliberately limited to this one capability. */
export const setFastModeEligibility = mutation({
  args: {
    sessionToken: v.string(),
    userId: v.optional(v.id("users")),
    workerUserId: v.id("users"),
    eligible: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageTeam");
    if (args.eligible) await requireSubscriptionOperation(ctx, actor.companyId, "operational_configuration");
    const target = await ctx.db.get(args.workerUserId);
    if (!target || target.companyId !== actor.companyId || target.role !== "cleaner" || target.status !== "active") {
      throw new Error("Active company cleaner required");
    }
    let profile = await getExistingProfileForUser(ctx, target._id);
    if (profile && (profile.companyId !== actor.companyId || profile.workerStatus !== "active")) {
      throw new Error("Active company cleaner required");
    }
    if (!profile) {
      const id = await insertDefaultProfile(ctx, target);
      profile = await ctx.db.get(id);
    }
    if (!profile) throw new Error("Worker profile not found");
    if ((profile.fastModeEligible === true) === args.eligible) return null;
    await ctx.db.patch(profile._id, { fastModeEligible: args.eligible, updatedAt: Date.now() });
    await logAudit(ctx, {
      companyId: actor.companyId!, userId: actor._id, action: "set_fast_mode_eligibility",
      entityType: "workerProfile", entityId: profile._id,
      details: JSON.stringify({ workerUserId: target._id, eligible: args.eligible }),
    });
    return null;
  },
});

export const upsertWorkerDocumentStatus = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    workerProfileId: v.id("workerProfiles"),
    documentType: documentTypeValidator,
    status: documentStatusValidator,
    required: v.optional(v.boolean()),
    handledOffPlatform: v.optional(v.boolean()),
    expiresAt: v.optional(v.number()),
    reviewedAt: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, owner.companyId!, "operational_configuration");
    const db: any = ctx.db;
    const profile = await requireOwnedProfile({ ...ctx, db }, owner, args.workerProfileId);
    const now = Date.now();

    const existing = await db
      .query("workerDocuments")
      .withIndex("by_workerProfileId_documentType", (q: any) =>
        q.eq("workerProfileId", args.workerProfileId).eq("documentType", args.documentType)
      )
      .first();

    const patch = {
      companyId: profile.companyId,
      workerProfileId: profile._id,
      userId: profile.userId,
      documentType: args.documentType,
      status: args.status,
      required: args.required ?? existing?.required ?? true,
      handledOffPlatform: args.handledOffPlatform ?? existing?.handledOffPlatform ?? true,
      expiresAt: args.expiresAt,
      reviewedAt: args.reviewedAt ?? (args.status === "reviewed" ? now : existing?.reviewedAt),
      reviewedByUserId: args.status === "reviewed" ? owner._id : existing?.reviewedByUserId,
      notes: cleanOptionalString(args.notes),
      updatedAt: now,
    };

    if (existing) {
      await db.patch(existing._id, patch);
      return existing._id;
    }

    return await db.insert("workerDocuments", {
      ...patch,
      createdAt: now,
    });
  },
});

export const upsertWorkerOnboardingItem = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    workerProfileId: v.id("workerProfiles"),
    itemKey: v.string(),
    title: v.string(),
    status: onboardingStatusValidator,
    required: v.optional(v.boolean()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, owner.companyId!, "operational_configuration");
    const db: any = ctx.db;
    const profile = await requireOwnedProfile({ ...ctx, db }, owner, args.workerProfileId);
    const now = Date.now();
    const itemKey = args.itemKey.trim().slice(0, 120);
    if (!itemKey) throw new Error("Item key is required");
    const title = args.title.trim().slice(0, 200);
    if (!title) throw new Error("Title is required");

    const existing = await db
      .query("workerOnboardingItems")
      .withIndex("by_workerProfileId_itemKey", (q: any) =>
        q.eq("workerProfileId", args.workerProfileId).eq("itemKey", itemKey)
      )
      .first();

    const patch = {
      companyId: profile.companyId,
      workerProfileId: profile._id,
      userId: profile.userId,
      itemKey,
      title,
      status: args.status,
      required: args.required ?? existing?.required ?? true,
      completedAt: args.status === "complete" ? existing?.completedAt ?? now : existing?.completedAt,
      completedByUserId: args.status === "complete" ? owner._id : existing?.completedByUserId,
      notes: cleanOptionalString(args.notes),
      updatedAt: now,
    };

    if (existing) {
      await db.patch(existing._id, patch);
      return existing._id;
    }

    return await db.insert("workerOnboardingItems", {
      ...patch,
      createdAt: now,
    });
  },
});

export const completeWorkerOnboardingItem = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    onboardingItemId: v.id("workerOnboardingItems"),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, owner.companyId!, "operational_configuration");
    const db: any = ctx.db;
    const item = await db.get(args.onboardingItemId);
    if (!item || item.companyId !== owner.companyId) {
      throw new Error("Onboarding item not found");
    }

    await db.patch(args.onboardingItemId, {
      status: "complete",
      completedAt: item.completedAt ?? Date.now(),
      completedByUserId: owner._id,
      notes: args.notes !== undefined ? cleanOptionalString(args.notes) : item.notes,
      updatedAt: Date.now(),
    });
  },
});

export const completeMyOnboardingItem = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    onboardingItemId: v.id("workerOnboardingItems"),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user: sessionUser } = await requireActiveWorkerProfile(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, sessionUser.companyId!, "operational_configuration");
    const db: any = ctx.db;
    const item = await db.get(args.onboardingItemId);
    if (!item || item.userId !== sessionUser._id) {
      throw new Error("Onboarding item not found");
    }

    if (item.status !== "not_started" && item.status !== "in_progress") {
      throw new Error("This onboarding item cannot be completed by the worker");
    }

    const profile = await db.get(item.workerProfileId);
    if (!profile || profile.userId !== sessionUser._id || profile.companyId !== sessionUser.companyId) {
      throw new Error("Worker profile not found");
    }

    const now = Date.now();
    await db.patch(item._id, {
      status: "complete",
      completedAt: item.completedAt ?? now,
      completedByUserId: sessionUser._id,
      updatedAt: now,
    });

    const items = await db
      .query("workerOnboardingItems")
      .withIndex("by_workerProfileId", (q: any) => q.eq("workerProfileId", item.workerProfileId))
      .collect();
    const nextItems = items.map((existing: any) =>
      existing._id === item._id
        ? {
            ...existing,
            status: "complete",
          }
        : existing
    );

    await db.patch(item.workerProfileId, {
      onboardingStatus: nextProfileOnboardingStatus(nextItems),
      updatedAt: now,
    });
  },
});
