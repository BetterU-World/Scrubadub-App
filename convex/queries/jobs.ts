import { restrictedOperations, existingWorkDecision } from "../lib/subscriptionOperations";
import { sharedJobAccess } from "../lib/sharedJobAuthorization";
import { query, type QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { v } from "convex/values";
import { hasManagerPermission } from "../lib/auth";
import { requireOwnerManagerCompany, requireStaffCompany, requireVerifiedStaffSession } from "../lib/sessionAuth";
import { withPerfLog } from "../lib/perfLog";
import { canSubmitFinalJob, getActiveTeamIdsForUser, isUserAssignedToJob } from "../lib/teams";
import { operationalAddOnSnapshots } from "../lib/acceptedProposalAddOnSnapshots";
import { isRoleCompatibleWithJobExecution } from "../lib/jobExecutionAuth";
import { deriveJobInspectionStatus } from "../lib/jobInspectionStatus";

function workerSafeJob(job: any) {
  const { activeQualityInspectionId: _qualityId, qualityInspectionSummary: _qualitySummary, residentialEpochId: _epoch, residentialSlot: _slot, acceptedProposalAddOnSnapshots, requiredAddOnSnapshots, sourceProposalId: _sourceProposalId,
    serviceContactSnapshot: _serviceContactSnapshot, customerChargeCents: _customerChargeCents,
    customerPricingStatus: _pricingStatus, customerPricingSource: _pricingSource,
    customerPricingRevision: _pricingRevision, customerPricingSnapshot: _pricingSnapshot,
    customerPriceOfferId: _priceOfferId, customerPriceProposalId: _priceProposalId,
    customerPriceProposalIssueId: _priceProposalIssueId, customerPriceConsent: _priceConsent,
    customerNoChargeReason: _noChargeReason, customerNoChargeRecordedByUserId: _noChargeActor,
    customerNoChargeRecordedAt: _noChargeAt, customerAddOnsFinalizedRevision: _addOnsRevision,
    customerAddOnsFinalizedAt: _addOnsAt, customerAddOnsFinalizedByUserId: _addOnsActor,
    property, ...safe } = job;
  const { contactName: _contactName, contactPhone: _contactPhone, contactEmail: _contactEmail, ...safeProperty } = property ?? {};
  return { ...safe, ...(property ? { property: safeProperty } : {}), requiredAddOns: (requiredAddOnSnapshots ?? operationalAddOnSnapshots(acceptedProposalAddOnSnapshots)).map((line: { snapshotId: string; name: string; quantity?: number; unitLabel?: string; executionRequirement?: "every_job" | "first_job" }) => ({ snapshotId: line.snapshotId, name: line.name, quantity: line.quantity, unitLabel: line.unitLabel, executionRequirement: line.executionRequirement })) };
}

async function isManagerPersonallyAssigned(ctx: any, job: any, userId: any) {
  return job.assignedManagerId === userId || await isUserAssignedToJob(ctx, job, userId);
}

async function teamNameForJob(ctx: QueryCtx, job: Doc<"jobs">) {
  const team = job.assignedTeamId ? await ctx.db.get(job.assignedTeamId) : null;
  return team?.companyId === job.companyId ? team.name : null;
}

// Hard cap for company-scoped job queries
const JOB_LIST_CAP = 2_000;

export const list = query({
  args: {
    companyId: v.id("companies"),
    userId: v.id("users"),
    sessionToken: v.string(),
    status: v.optional(v.string()),
    sort: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await withPerfLog(ctx, "jobs:list", async () => {
      const user = await requireVerifiedStaffSession(ctx, args.sessionToken, args.userId);
      if (user.companyId !== args.companyId) throw new Error("Access denied");

      const sort = args.sort || "created_desc";

      let jobs;
      if (args.status) {
        jobs = await ctx.db
          .query("jobs")
          .withIndex("by_companyId_status", (q) =>
            q.eq("companyId", args.companyId).eq("status", args.status as any)
          )
          .take(JOB_LIST_CAP);
      } else {
        jobs = await ctx.db
          .query("jobs")
          .withIndex("by_companyId_scheduledDate", (q) =>
            q.eq("companyId", args.companyId)
          )
          .take(JOB_LIST_CAP);
        jobs = jobs.filter((job) => job.status !== "cancelled");
      }

      if (user.role === "cleaner" || user.role === "maintenance") {
        const activeTeamIds = await getActiveTeamIdsForUser(ctx, user._id, args.companyId);
        jobs = jobs.filter(
          (j) =>
            j.cleanerIds.includes(user._id) ||
            (j.assignedTeamId && activeTeamIds.has(j.assignedTeamId))
        );
      } else if (user.role === "manager" && !hasManagerPermission(user, "canSeeAllJobs")) {
        const managerTeamIds = await getActiveTeamIdsForUser(ctx, user._id, args.companyId);
        jobs = jobs.filter(
          (j) =>
            j.cleanerIds.includes(user._id) ||
            j.assignedManagerId === user._id ||
            (j.assignedTeamId && managerTeamIds.has(j.assignedTeamId))
        );
      }

      // Apply sort — the dataset is already loaded via index scan, so this is
      // a lightweight in-memory sort over a single company's jobs.
      switch (sort) {
        case "created_desc":
          jobs.sort((a, b) => b._creationTime - a._creationTime);
          break;
        case "created_asc":
          jobs.sort((a, b) => a._creationTime - b._creationTime);
          break;
        case "updated_desc": {
          const latest = (j: (typeof jobs)[number]) =>
            Math.max(
              j._creationTime,
              j.completedAt ?? 0,
              j.approvedAt ?? 0,
              j.currentPauseStartedAt ?? 0,
              j.startedAt ?? 0,
              j.arrivedAt ?? 0,
              j.acceptedAt ?? 0,
              j.deniedAt ?? 0,
              j.cancelledAt ?? 0,
            );
          jobs.sort((a, b) => latest(b) - latest(a));
          break;
        }
        // "soonest" (default) — ascending scheduledDate.
        // Without status filter the index already provides this order;
        // with a status filter we need an explicit sort.
        default:
          jobs.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
          break;
      }

      // Batch-resolve properties and users to avoid N+1 lookups
      const propertyIds = [...new Set(jobs.map((j) => j.propertyId).filter(Boolean))];
      const propertyDocs = await Promise.all(propertyIds.map((id) => ctx.db.get(id!)));
      const propertyMap = new Map<string, NonNullable<(typeof propertyDocs)[number]>>();
      for (const p of propertyDocs) {
        if (p) propertyMap.set(p._id, p);
      }

      const userIds = [...new Set(jobs.flatMap((j) => [...j.cleanerIds, j.assignedManagerId].filter(Boolean)))];
      const userDocs = await Promise.all(userIds.map((id) => ctx.db.get(id as any)));
      const userMap = new Map<string, any>();
      for (const u of userDocs) {
        if (u) userMap.set(u._id, u);
      }

      const teamIds = [...new Set(jobs.map((j) => j.assignedTeamId).filter(Boolean))];
      const teamDocs = await Promise.all(teamIds.map((id) => ctx.db.get(id!)));
      const teamMap = new Map<string, any>();
      for (const t of teamDocs) {
        if (t?.companyId === args.companyId) teamMap.set(t._id, t);
      }

      return Promise.all(
        jobs.map(async (job) => {
          const property = job.propertyId ? propertyMap.get(job.propertyId) ?? null : null;
          const cleaners = job.cleanerIds
            .map((id) => {
              const user = userMap.get(id);
              return user?.companyId === job.companyId ? { _id: user._id, name: user.name } : null;
            })
            .filter(Boolean);

          // Check outgoing shared-job records for this job
          const sharedRecords = await ctx.db
            .query("sharedJobs")
            .withIndex("by_originalJobId", (q) => q.eq("originalJobId", job._id))
            .collect();
          const outgoing = sharedRecords.filter(
            (s) => s.fromCompanyId === args.companyId
          );
          const hasRejectedShare = outgoing.some((s) => s.status === "rejected");
          // True when the job has been shared to at least one partner (any status)
          const hasActiveShare = outgoing.length > 0;
          const incomingSharedRecord = job.sharedFromJobId
            ? await ctx.db
                .query("sharedJobs")
                .withIndex("by_copiedJobId", (q) => q.eq("copiedJobId", job._id))
                .first()
            : null;
          const partnerResponseStatus =
            incomingSharedRecord?.toCompanyId === args.companyId
              ? incomingSharedRecord.status
              : (["rejected", "pending", "accepted", "in_progress", "completed"] as const)
                  .find((status) => outgoing.some((record) => record.status === status)) ?? null;
          // Derive inspection status for badges
          const inspections = await ctx.db
            .query("managerInspections")
            .withIndex("by_jobId_kind", (q) => q.eq("jobId", job._id).eq("kind", undefined))
            .take(1);
          const inspectionStatus = deriveJobInspectionStatus(job, inspections.length);
          const sharedAccess = await sharedJobAccess(ctx, job);

          const assignedManager = job.assignedManagerId
            ? userMap.get(job.assignedManagerId) ?? null
            : null;

          const decorated = {
            ...job,
            sharedWorkAccess: sharedAccess,
            propertyName: property?.name ?? job.propertySnapshot?.name ?? "Unknown",
            propertyAddress: property?.address ?? job.propertySnapshot?.address ?? "",
            cleaners,
            hasRejectedShare,
            hasActiveShare,
            partnerResponseStatus,
            inspectionStatus,
            assignedManagerName: assignedManager?.name ?? null,
            assignedTeamName: job.assignedTeamId ? teamMap.get(job.assignedTeamId)?.name ?? null : null,
            assignmentType: job.assignedTeamId ? "team" : "individual",
          };
          return user.role === "owner" ? decorated : workerSafeJob(decorated);
        })
      );
    });
  },
});

export const get = query({
  args: { jobId: v.id("jobs"), userId: v.id("users"), sessionToken: v.string(), refreshKey: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await requireVerifiedStaffSession(ctx, args.sessionToken, args.userId);
    const job = await ctx.db.get(args.jobId);
    if (!job) return null;
    if (job.companyId !== user.companyId) throw new Error("Access denied");

    // Role visibility guards: workers must be directly assigned or active team members;
    // managers without canSeeAllJobs must be assigned manager or active team members.
    if (user.role === "cleaner" || user.role === "maintenance") {
      const workerTeamIds = await getActiveTeamIdsForUser(ctx, user._id, user.companyId);
      if (!job.cleanerIds.includes(user._id) && !(job.assignedTeamId && workerTeamIds.has(job.assignedTeamId))) return null;
    }
    if (user.role === "manager" && !hasManagerPermission(user, "canSeeAllJobs")) {
      const managerTeamIds = await getActiveTeamIdsForUser(ctx, user._id, user.companyId);
      if (!job.cleanerIds.includes(user._id) && job.assignedManagerId !== user._id && !(job.assignedTeamId && managerTeamIds.has(job.assignedTeamId))) return null;
    }

    const property = job.propertyId ? await ctx.db.get(job.propertyId) : null;
    const cleaners = await Promise.all(
      job.cleanerIds.map(async (id) => {
        const u = await ctx.db.get(id);
        return u?.companyId === job.companyId ? { _id: u._id, name: u.name, email: u.email } : null;
      })
    );

    const teamDoc = job.assignedTeamId ? await ctx.db.get(job.assignedTeamId) : null;
    const assignedTeam = teamDoc?.companyId === job.companyId ? teamDoc : null;
    const teamMemberships = assignedTeam
      ? await ctx.db
          .query("teamMembers")
          .withIndex("by_teamId", (q) => q.eq("teamId", job.assignedTeamId!))
          .filter((q) => q.eq(q.field("active"), true))
          .collect()
      : [];
    const teamUsers = await Promise.all(teamMemberships.map((m) => ctx.db.get(m.userId)));
    const assignedTeamMembers = teamMemberships.map((m, idx) => {
      const u = teamUsers[idx];
      return u?.companyId === job.companyId && m.companyId === job.companyId ? { _id: u._id, name: u.name, email: u.email, role: m.role, userRole: u.role } : null;
    }).filter(Boolean);

    const form = await ctx.db
      .query("forms")
      .withIndex("by_jobId", (q) => q.eq("jobId", args.jobId))
      .first();

    const redFlags = await ctx.db
      .query("redFlags")
      .withIndex("by_jobId", (q) => q.eq("jobId", args.jobId))
      .collect();

    // Resolve photo URLs for form photos so the owner can display them
    let photoUrls: string[] = [];
    if (form?.photoStorageIds && form.photoStorageIds.length > 0) {
      const urls = await Promise.all(
        form.photoStorageIds.map((id) => ctx.storage.getUrl(id))
      );
      photoUrls = urls.filter((u): u is string => u !== null);
    }

    // Resolve assigned manager name
    const assignedManager = job.assignedManagerId
      ? await ctx.db.get(job.assignedManagerId)
      : null;

    const restricted = await restrictedOperations(ctx, job.companyId);
    const continuation = await existingWorkDecision(ctx, job);
    const executorAdmitted = !restricted || job.subscriptionExecutionAdmission?.workerIds.includes(user._id) === true;
    const sharedAccess = await sharedJobAccess(ctx, job);
    const canCurrentUserExecute = continuation.allowed && executorAdmitted && sharedAccess.allowed &&
      job.timerStoppedAt === undefined &&
      isRoleCompatibleWithJobExecution(user.role, job.type) &&
      await isUserAssignedToJob(ctx, job, user._id);

    const decorated = {
      ...job,
      subscriptionCanStart: !restricted || (job.status === "rework_requested" && continuation.allowed && executorAdmitted),
      subscriptionCanContinue: continuation.allowed, subscriptionReviewRequired: !continuation.allowed,
      sharedWorkAccess: sharedAccess,
      property: property ?? null,
      cleaners: cleaners.filter(Boolean),
      form: form ? { ...form, photoUrls } : null,
      redFlags,
      assignedManagerName: assignedManager?.name ?? null,
      assignedTeamName: assignedTeam?.name ?? null,
      assignedTeam: assignedTeam ? { _id: assignedTeam._id, name: assignedTeam.name, active: assignedTeam.active } : null,
      assignedTeamMembers,
      assignmentType: job.assignedTeamId ? "team" : "individual",
      canCurrentUserExecute,
      canCurrentUserSubmit: canCurrentUserExecute && await canSubmitFinalJob(ctx, job, user),
    };
    if (user.role === "owner") return decorated;
    const safe = workerSafeJob(decorated);
    return user.role === "manager" && user.canCreateJobs
      ? { ...safe, serviceContactSnapshot: job.serviceContactSnapshot, customerChargeCents: job.customerChargeCents }
      : safe;
  },
});

export const getForCleaner = query({
  args: {
    cleanerId: v.id("users"),
    companyId: v.id("companies"),
    userId: v.id("users"),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    return await withPerfLog(ctx, "jobs:getForCleaner", async () => {
      const user = await requireStaffCompany(ctx, args.sessionToken, args.companyId, args.userId);
      if (user._id !== args.cleanerId) {
        throw new Error("Access denied");
      }
      if (!isRoleCompatibleWithJobExecution(user.role, "standard") && user.role !== "maintenance") {
        throw new Error("Assigned job execution access required");
      }

      const jobs = await ctx.db
        .query("jobs")
        .withIndex("by_companyId_scheduledDate", (q) =>
          q.eq("companyId", args.companyId)
        )
        .take(JOB_LIST_CAP);

      const activeTeamIds = await getActiveTeamIdsForUser(ctx, args.cleanerId, args.companyId);
      const myJobs = jobs.filter(
        (j) =>
          isRoleCompatibleWithJobExecution(user.role, j.type) &&
          (j.cleanerIds.includes(args.cleanerId) ||
            (j.assignedTeamId && activeTeamIds.has(j.assignedTeamId)))
      );

      return Promise.all(
        myJobs.map(async (job) => {
          const property = job.propertyId ? await ctx.db.get(job.propertyId) : null;
          const team = job.assignedTeamId ? await ctx.db.get(job.assignedTeamId) : null;
          return workerSafeJob({
            ...job,
            sharedWorkAccess: await sharedJobAccess(ctx, job),
            propertyName: property?.name ?? job.propertySnapshot?.name ?? "Unknown",
            propertyAddress: property?.address ?? job.propertySnapshot?.address ?? "",
            assignedTeamName: team?.companyId === job.companyId ? team.name : null,
            assignmentType: job.assignedTeamId ? "team" : "individual",
          });
        })
      );
    });
  },
});

export const getForManager = query({
  args: {
    companyId: v.id("companies"),
    userId: v.id("users"),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    return await withPerfLog(ctx, "jobs:getForManager", async () => {
      const user = await requireOwnerManagerCompany(ctx, args.sessionToken, args.companyId, args.userId);
      if (user.role !== "manager") throw new Error("Manager access required");

      const allJobs = await ctx.db
        .query("jobs")
        .withIndex("by_companyId_scheduledDate", (q) =>
          q.eq("companyId", args.companyId)
        )
        .take(JOB_LIST_CAP);

      // Manager visibility: all jobs if canSeeAllJobs, otherwise only assigned
      const canSeeAll = hasManagerPermission(user, "canSeeAllJobs");
      const managerTeamIds = canSeeAll ? new Set() : await getActiveTeamIdsForUser(ctx, user._id, args.companyId);
      const visibleJobs = canSeeAll
        ? allJobs
        : allJobs.filter(
            (j) =>
              (j.cleanerIds.includes(user._id) ||
                j.assignedManagerId === user._id ||
                (j.assignedTeamId && managerTeamIds.has(j.assignedTeamId)))
          );

      // Default projection order: newest canonical records first.
      visibleJobs.sort((a, b) => b._creationTime - a._creationTime);

      return Promise.all(
        visibleJobs.map(async (job) => {
          const property = job.propertyId ? await ctx.db.get(job.propertyId) : null;
          const cleaners = await Promise.all(
            job.cleanerIds.map(async (id) => {
              const u = await ctx.db.get(id);
              return u?.companyId === job.companyId ? { _id: u._id, name: u.name } : null;
            })
          );
          const form = await ctx.db
            .query("forms")
            .withIndex("by_jobId", (q) => q.eq("jobId", job._id))
            .first();
          // Derive inspection status (same logic as owner jobs list)
          const inspections = await ctx.db
            .query("managerInspections")
            .withIndex("by_jobId_kind", (q) => q.eq("jobId", job._id).eq("kind", undefined))
            .take(1);
          const inspectionStatus = deriveJobInspectionStatus(job, inspections.length);
          const sharedAccess = await sharedJobAccess(ctx, job);
          return workerSafeJob({
            ...job,
            sharedWorkAccess: sharedAccess,
            propertyName: property?.name ?? job.propertySnapshot?.name ?? "Unknown",
            propertyAddress: property?.address ?? job.propertySnapshot?.address ?? "",
            cleaners: cleaners.filter(Boolean),
            formStatus: form ? form.status : null,
            inspectionStatus,
            assignedTeamName: await teamNameForJob(ctx, job),
            assignmentType: job.assignedTeamId ? "team" : "individual",
            isAssignedToCurrentUser: await isManagerPersonallyAssigned(ctx, job, user._id),
            canCurrentUserExecute: sharedAccess.allowed &&
              job.timerStoppedAt === undefined &&
              isRoleCompatibleWithJobExecution(user.role, job.type) &&
              await isUserAssignedToJob(ctx, job, user._id),
          });
        })
      );
    });
  },
});

export const getCalendarJobs = query({
  args: {
    companyId: v.id("companies"),
    userId: v.id("users"),
    sessionToken: v.string(),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    return await withPerfLog(ctx, "jobs:getCalendarJobs", async () => {
      const user = await requireVerifiedStaffSession(ctx, args.sessionToken, args.userId);
      if (user.companyId !== args.companyId) throw new Error("Access denied");

      const jobs = await ctx.db
        .query("jobs")
        .withIndex("by_companyId_scheduledDate", (q) =>
          q.eq("companyId", args.companyId)
        )
        .take(JOB_LIST_CAP);

      let filtered = jobs.filter(
        (j) =>
          j.scheduledDate >= args.startDate &&
          j.scheduledDate <= args.endDate &&
          j.status !== "cancelled"
      );

      if (user.role === "cleaner" || user.role === "maintenance") {
        const workerTeamIds = await getActiveTeamIdsForUser(ctx, user._id, args.companyId);
        filtered = filtered.filter(
          (j) =>
            j.cleanerIds.includes(user._id) ||
            (j.assignedTeamId && workerTeamIds.has(j.assignedTeamId))
        );
      } else if (user.role === "manager" && !hasManagerPermission(user, "canSeeAllJobs")) {
        const managerTeamIds = await getActiveTeamIdsForUser(ctx, user._id, args.companyId);
        filtered = filtered.filter(
          (j) => j.cleanerIds.includes(user._id) || j.assignedManagerId === user._id || (j.assignedTeamId && managerTeamIds.has(j.assignedTeamId))
        );
      }

      return Promise.all(
        filtered.map(async (job) => {
          const property = job.propertyId ? await ctx.db.get(job.propertyId) : null;
          const cleaners = await Promise.all(
            job.cleanerIds.map(async (id) => {
              const u = await ctx.db.get(id);
              return u?.companyId === job.companyId ? { _id: u._id, name: u.name } : null;
            })
          );
          const team = job.assignedTeamId ? await ctx.db.get(job.assignedTeamId) : null;
          const incomingSharedRecord = job.sharedFromJobId
            ? await ctx.db
                .query("sharedJobs")
                .withIndex("by_copiedJobId", (q) => q.eq("copiedJobId", job._id))
                .first()
            : null;
          const outgoingSharedRecords = await ctx.db
            .query("sharedJobs")
            .withIndex("by_originalJobId", (q) => q.eq("originalJobId", job._id))
            .collect();
          const partnerResponseStatus =
            incomingSharedRecord?.toCompanyId === args.companyId
              ? incomingSharedRecord.status
              : (["rejected", "pending", "accepted", "in_progress", "completed"] as const)
                  .find((status) => outgoingSharedRecords.some(
                    (record) => record.fromCompanyId === args.companyId && record.status === status,
                  )) ?? null;
          const decorated = {
            ...job,
            sharedWorkAccess: await sharedJobAccess(ctx, job),
            propertyName: property?.name ?? job.propertySnapshot?.name ?? "Unknown",
            cleaners: cleaners.filter(Boolean),
            assignedTeamName: team?.companyId === job.companyId ? team.name : null,
            assignmentType: job.assignedTeamId ? "team" : "individual",
            partnerResponseStatus,
            isAssignedToCurrentUser: user.role === "manager"
              ? await isManagerPersonallyAssigned(ctx, job, user._id)
              : undefined,
          };
          return user.role === "owner" ? decorated : workerSafeJob(decorated);
        })
      );
    });
  },
});
