import { v, ConvexError, type Infer } from "convex/values";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { residentialSettings } from "./residentialRecurrenceModel";
import { requireOwnerManagerSession } from "./sessionAuth";
import { hasOwnerOrManagerPermission } from "./auth";
import { assertValidJobExecutionAssignees } from "./jobExecutionAuth";
import { assertTeamInCompany, getActiveTeamMembers } from "./teams";
import { civilDate } from "./residentialDates";
type Ctx = QueryCtx | MutationCtx;
const settingsValidator = v.object(residentialSettings);
type Settings = Infer<typeof settingsValidator>;
function fail(code: string): never {
  throw new ConvexError("residential.errors." + code);
}
export function permissions(actor: Doc<"users">) {
  if (
    actor.status !== "active" ||
    !["owner", "manager"].includes(actor.role) ||
    !hasOwnerOrManagerPermission(actor, "canManageSchedule") ||
    !hasOwnerOrManagerPermission(actor, "canCreateJobs")
  )
    fail("permission");
}
export async function actorFor(
  ctx: Ctx,
  args: { sessionToken: string; userId?: Id<"users"> },
) {
  const actor = await requireOwnerManagerSession(
    ctx,
    args.sessionToken,
    args.userId,
  );
  permissions(actor);
  return actor;
}
export async function owned(
  ctx: Ctx,
  actor: Doc<"users">,
  id: Id<"residentialSchedules">,
) {
  const row = await ctx.db.get(id);
  if (!row || row.companyId !== actor.companyId) fail("notFound");
  return row;
}
export async function validate(
  ctx: Ctx,
  actor: Doc<"users">,
  settings: Settings,
  onStage?: (
    stage:
      | "property"
      | "relationship"
      | "configuration"
      | "assignments"
      | "addOns",
  ) => void,
) {
  onStage?.("property");
  const property = (await ctx.db.get(
    settings.propertyId,
  )) as Doc<"properties"> | null;
  if (
    !property ||
    property.companyId !== actor.companyId ||
    !property.active ||
    property.type !== "residential"
  )
    fail("property");
  onStage?.("relationship");
  if (property.clientRelationshipId) {
    const client = await ctx.db.get(property.clientRelationshipId);
    if (
      !client ||
      client.companyId !== actor.companyId ||
      client.status !== "active"
    )
      fail("client");
  }
  onStage?.("configuration");
  try {
    civilDate(settings.startDate);
    if (settings.endDate) civilDate(settings.endDate);
  } catch {
    fail("dates");
  }
  if (settings.endDate && settings.endDate < settings.startDate) fail("dates");
  if (
    !Number.isInteger(settings.intervalWeeks) ||
    settings.intervalWeeks < 1 ||
    settings.intervalWeeks > 12 ||
    settings.daysOfWeek.length > 7 ||
    new Set(settings.daysOfWeek).size !== settings.daysOfWeek.length ||
    settings.daysOfWeek.some(
      (day: number) => !Number.isInteger(day) || day < 0 || day > 6,
    ) ||
    (settings.frequency === "weekly" && !settings.daysOfWeek.length)
  )
    fail("rule");
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(settings.startTime) ||
    !Number.isInteger(settings.durationMinutes) ||
    settings.durationMinutes < 15 ||
    settings.durationMinutes > 1440 ||
    (settings.notes?.length ?? 0) > 2000
  )
    fail("time");
  onStage?.("assignments");
  if (
    settings.cleanerIds.length > 10 ||
    new Set(settings.cleanerIds).size !== settings.cleanerIds.length
  )
    fail("assignment");
  if (
    actor.role === "manager" &&
    !actor.canAssignCleaners &&
    (settings.cleanerIds.length ||
      settings.assignedTeamId ||
      settings.assignedManagerId)
  )
    fail("assignment");
  await assertValidJobExecutionAssignees(
    ctx,
    actor.companyId!,
    settings.type,
    settings.cleanerIds,
  );
  if (settings.assignedTeamId) {
    await assertTeamInCompany(ctx, settings.assignedTeamId, actor.companyId!, {
      requireActive: true,
    });
    const members = await getActiveTeamMembers(ctx, settings.assignedTeamId);
    if (members.length > 25) fail("assignment");
  }
  if (settings.assignedManagerId) {
    const manager = (await ctx.db.get(
      settings.assignedManagerId,
    )) as Doc<"users"> | null;
    if (
      !manager ||
      manager.companyId !== actor.companyId ||
      manager.role !== "manager" ||
      manager.status !== "active"
    )
      fail("assignment");
  }
  onStage?.("addOns");
  if (
    settings.addOns.length > 10 ||
    new Set(settings.addOns.map((line: any) => line.addOnId)).size !==
      settings.addOns.length
  )
    fail("addOns");
  const operational: NonNullable<Doc<"jobs">["requiredAddOnSnapshots"]> = [];
  for (const line of settings.addOns) {
    const addOn = (await ctx.db.get(
      line.addOnId,
    )) as Doc<"companyAddOns"> | null;
    if (
      !addOn ||
      addOn.companyId !== actor.companyId ||
      !addOn.isActive ||
      addOn.archivedAt ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 10000
    )
      fail("addOns");
    operational.push({
      snapshotId: "residential:" + line.addOnId,
      sourceCompanyAddOnId: addOn._id,
      name: addOn.name,
      quantity: line.quantity,
      unitLabel: addOn.unitLabel,
      executionRequirement: "every_job",
    });
  }
  return { property, operational };
}
