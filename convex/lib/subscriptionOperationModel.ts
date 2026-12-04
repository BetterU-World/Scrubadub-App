import { v } from "convex/values";
export const executionAdmission = v.object({
  startedAt: v.number(), assignmentRevision: v.number(), scheduledDate: v.string(), jobType: v.string(),
  propertyId: v.optional(v.id("properties")), managerId: v.optional(v.id("users")), teamId: v.optional(v.id("teams")),
  workerIds: v.array(v.id("users")), originSequence: v.number(),
});
