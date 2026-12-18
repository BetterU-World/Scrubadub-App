import { requireSubscriptionOperation } from "./subscriptionOperations";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { v, type Infer } from "convex/values";
import { logAudit } from "./helpers";

export const clientTypeValidator = v.union(
  v.literal("residential"),
  v.literal("commercial"),
  v.literal("str"),
  v.literal("property_manager"),
  v.literal("marketplace")
);

const statusValidator = v.union(
  v.literal("active"),
  v.literal("inactive"),
  v.literal("archived")
);

export const relationshipFields = {
  displayName: v.string(),
  clientType: clientTypeValidator,
  businessName: v.optional(v.string()),
  primaryContactName: v.optional(v.string()),
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  notes: v.optional(v.string()),
  status: statusValidator,
};

const relationshipInput = v.object(relationshipFields);
type RelationshipInput = Infer<typeof relationshipInput>;

export function patchFromArgs(args: RelationshipInput) {
  return {
    displayName: cleanRequired(args.displayName, "Client", 200),
    clientType: args.clientType,
    businessName: cleanOptional(args.businessName, 200),
    primaryContactName: cleanOptional(args.primaryContactName, 200),
    email: cleanEmail(args.email),
    phone: cleanOptional(args.phone, 50),
    notes: cleanOptional(args.notes, 4000),
    status: args.status,
  };
}

// Both callers authorize client management and new operational work before inserting.
export async function createRelationshipForActor(
  ctx: MutationCtx,
  owner: Doc<"users"> & { companyId: Id<"companies"> },
  args: RelationshipInput & { originatingPropertyId?: Id<"properties"> },
) {
  const property = args.originatingPropertyId ? await ctx.db.get(args.originatingPropertyId) : null;
  if (args.originatingPropertyId && (!property || property.companyId !== owner.companyId)) throw new Error("Property not found");
  if (property?.clientRelationshipId) throw new Error("Property already has a client");
  const now = Date.now();
  const relationshipId = await ctx.db.insert("clientRelationships", {
    companyId: owner.companyId!,
    ...patchFromArgs(args),
    createdAt: now,
    updatedAt: now,
  });
  if (args.originatingPropertyId) {
    await ctx.db.patch(args.originatingPropertyId, { clientRelationshipId: relationshipId });
    await logAudit(ctx, { companyId: owner.companyId!, userId: owner._id, action: "update_property", entityType: "property", entityId: args.originatingPropertyId });
  }

  await logAudit(ctx, {
    companyId: owner.companyId!,
    userId: owner._id,
    action: "create_client_relationship",
    entityType: "clientRelationship",
    entityId: relationshipId,
  });

  return relationshipId;
}

// A change to a recurring property's client can invalidate its schedule snapshot.
// Fail closed if the bounded company lookup cannot rule out a dependency.
export async function canLinkQuickLocation(ctx: QueryCtx, property: Doc<"properties">) {
  if (!property.active || property.clientRelationshipId) return false;
  const [calendar, commercial, walkthrough, residential] = await Promise.all([
    ctx.db.query("calendarConnections").withIndex("by_propertyId", q => q.eq("propertyId", property._id)).first(),
    ctx.db.query("commercialSchedules").withIndex("by_property", q => q.eq("propertyId", property._id)).first(),
    ctx.db.query("walkthroughs").withIndex("by_property", q => q.eq("propertyId", property._id)).first(),
    ctx.db.query("residentialSchedules").withIndex("by_companyId", q => q.eq("companyId", property.companyId)).take(201),
  ]);
  return !calendar && !commercial && !walkthrough && residential.length <= 200 &&
    !residential.some(schedule => schedule.propertyId === property._id && schedule.status !== "ended");
}

function cleanOptional(value: string | undefined, max = 500) {
  const trimmed = value?.trim().slice(0, max);
  return trimmed || undefined;
}

function cleanEmail(value: string | undefined) {
  return cleanOptional(value, 200)?.toLowerCase();
}

function cleanRequired(value: string | undefined, fallback: string, max = 200) {
  return value?.trim().slice(0, max) || fallback;
}

function normalizeName(value: string | undefined) {
  return value?.toLowerCase().replace(/[^a-z0-9]/g, "") || "";
}

function clientTypeFromLead(leadType: string | undefined) {
  if (leadType === "commercial") return "commercial";
  if (leadType === "str_airbnb") return "str";
  return "residential";
}

async function findExistingRelationship(
  ctx: { db: any },
  companyId: Id<"companies">,
  email: string | undefined,
  businessName: string | undefined
) {
  const normalizedBusinessName = normalizeName(businessName);

  if (email) {
    const byEmail = await ctx.db
      .query("clientRelationships")
      .withIndex("by_companyId_email", (q: any) =>
        q.eq("companyId", companyId).eq("email", email)
      )
      .first();
    if (byEmail) return byEmail;
  }

  if (!normalizedBusinessName) return null;

  const companyRelationships = await ctx.db
    .query("clientRelationships")
    .withIndex("by_companyId", (q: any) => q.eq("companyId", companyId))
    .collect();

  return (
    companyRelationships.find(
      (relationship: any) =>
        normalizeName(relationship.businessName) === normalizedBusinessName ||
        normalizeName(relationship.displayName) === normalizedBusinessName
    ) ?? null
  );
}

export async function ensureClientRelationshipForLead(
  ctx: { db: any },
  request: any
) {
  const backfillLinkedProperty = async (clientRelationshipId: Id<"clientRelationships">) => {
    if (!request.propertyId) return;
    const property = await ctx.db.get(request.propertyId);
    if (
      property?.companyId === request.companyId &&
      !property.clientRelationshipId
    ) {
      await ctx.db.patch(property._id, { clientRelationshipId });
    }
  };

  if (request.clientRelationshipId) {
    const relationship = await ctx.db.get(request.clientRelationshipId);
    if (!relationship || relationship.companyId !== request.companyId) {
      throw new Error("Client relationship must belong to the lead's company");
    }
    await backfillLinkedProperty(relationship._id);
    return relationship._id;
  }

  const email = cleanEmail(request.requesterEmail);
  const businessName = cleanOptional(request.businessName, 200);
  const existing = await findExistingRelationship(
    ctx,
    request.companyId,
    email,
    businessName
  );

  if (existing) {
    await ctx.db.patch(request._id, {
      clientRelationshipId: existing._id,
    });
    await backfillLinkedProperty(existing._id);
    return existing._id;
  }

  const now = Date.now();
  await requireSubscriptionOperation(ctx, request.companyId, "new_operational_work");
  const relationshipId = await ctx.db.insert("clientRelationships", {
    companyId: request.companyId,
    displayName: businessName || cleanRequired(request.requesterName, "Client", 200),
    clientType: clientTypeFromLead(request.leadType),
    businessName,
    primaryContactName: cleanOptional(request.requesterName, 200),
    email,
    phone: cleanOptional(request.requesterPhone, 50),
    status: "active",
    sourceClientRequestId: request._id,
    createdAt: now,
    updatedAt: now,
  });

  await ctx.db.patch(request._id, {
    clientRelationshipId: relationshipId,
  });
  await backfillLinkedProperty(relationshipId);

  return relationshipId;
}
