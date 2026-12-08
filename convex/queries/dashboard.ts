import { query } from "../_generated/server";
import { v } from "convex/values";
import { requireOwnerSession } from "../lib/sessionAuth";
import { withPerfLog } from "../lib/perfLog";

export const getStats = query({
  args: { companyId: v.id("companies"), userId: v.id("users"), sessionToken: v.string() },
  handler: async (ctx, args) => {
    return await withPerfLog(ctx, "dashboard:getStats", async () => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    if (owner.companyId !== args.companyId) throw new Error("Access denied");

    const properties = await ctx.db
      .query("properties")
      .withIndex("by_companyId", (q) => q.eq("companyId", args.companyId))
      .collect();

    const employees = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", args.companyId))
      .collect();

    const today = new Date().toISOString().split("T")[0];

    const allJobs = await ctx.db
      .query("jobs")
      .withIndex("by_companyId_scheduledDate", (q) =>
        q.eq("companyId", args.companyId)
      )
      .collect();

    const activeJobs = allJobs.filter(
      (j) => j.status !== "cancelled" && j.status !== "approved"
    );

    const upcomingJobs = allJobs
      .filter(
        (j) =>
          j.scheduledDate >= today &&
          j.status !== "cancelled" &&
          j.status !== "approved"
      )
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
      .slice(0, 5);

    const enrichedJobs = await Promise.all(
      upcomingJobs.map(async (job) => {
        const property = job.propertyId ? await ctx.db.get(job.propertyId) : null;
        return {
          ...job,
          propertyName: property?.name ?? job.propertySnapshot?.name ?? "Unknown Property",
        };
      })
    );

    const openRedFlags = await ctx.db
      .query("redFlags")
      .withIndex("by_companyId_status", (q) =>
        q.eq("companyId", args.companyId).eq("status", "open")
      )
      .collect();

    const awaitingApprovalCount = allJobs.filter(
      (j) => j.status === "submitted"
    ).length;

    const openMaintenanceCount = allJobs.filter(
      (j) =>
        j.type === "maintenance" &&
        j.status !== "approved" &&
        j.status !== "cancelled"
    ).length;

    return {
      propertyCount: properties.filter((p) => p.active).length,
      employeeCount: employees.filter((e) => e.status === "active").length,
      activeJobCount: activeJobs.length,
      totalJobCount: allJobs.length,
      openRedFlagCount: openRedFlags.length,
      awaitingApprovalCount,
      exceptionReviewCount:allJobs.filter(j=>j.status==="exception_review").length,
      exceptionReviewJobs:allJobs.filter(j=>j.status==="exception_review").slice(0,20).map(j=>({_id:j._id,status:j.status,scheduledDate:j.scheduledDate,disposition:j.exceptionDisposition})),
      openMaintenanceCount,
      upcomingJobs: enrichedJobs,
      recentRedFlags: openRedFlags.slice(0, 5),
    };
    });
  },
});
