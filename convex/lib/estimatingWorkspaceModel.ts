import { guidedSnapshot, requestFactUse } from "./guidedIntake";
import { privatePhoto } from "./walkthroughMediaModel";
import { estimateAddOnSelection } from "./estimateAddOns";
import { v, type Infer } from "convex/values";
import {
  estimateBaseValidator,
  estimateOverrideValidator,
} from "./smartEstimatePricing";
import { estimateProspect } from "./estimateDraftModel";

import { serviceType } from "./walkthroughTypes";
import {
  roomValidator,
  photoValidator,
  structuredResponseValidator,
} from "./walkthroughFields";
export const workReferencesValidator = v.object({
  propertyId: v.optional(v.id("properties")),
  clientRelationshipId: v.optional(v.id("clientRelationships")),
});
export const serviceContext = v.object({
  title: v.optional(v.string()),
  // Same classifications as walkthroughs. Intensity is scope, not a new business category.
  serviceType: v.optional(serviceType),
  frequency: v.optional(
    v.union(
      v.literal("one_time"),
      v.literal("weekly"),
      v.literal("biweekly"),
      v.literal("monthly"),
      v.literal("quarterly"),
      v.literal("custom"),
    ),
  ),
  quoteBasis: v.union(
    v.literal("one_time"),
    v.literal("per_service"),
    v.literal("monthly"),
  ),
});
export const workSelector = {
  estimateId: v.optional(v.id("smartEstimates")),
  walkthroughId: v.optional(v.id("walkthroughs")),
  requestId: v.optional(v.id("clientRequests")),
};
export const workEstimate = v.object({
  customerFactUse: v.optional(requestFactUse),
  addOnSelections: v.optional(v.array(estimateAddOnSelection)),
  input: estimateBaseValidator,
  override: v.optional(estimateOverrideValidator),
  profileRevisionId: v.optional(v.id("smartPricingProfileRevisions")),
  prospect: v.optional(estimateProspect),
  context: serviceContext,
  propertyId: v.optional(v.id("properties")),
  clientRelationshipId: v.optional(v.id("clientRelationships")),
});
export const observation = v.object({
  customerFactUse: v.optional(requestFactUse),
  privatePhotos: v.optional(v.array(privatePhoto)),
  walkthroughType: v.optional(serviceType),
  contactName: v.optional(v.string()),
  contactEmail: v.optional(v.string()),
  address: v.optional(v.string()),
  fieldSetVersion: v.optional(v.string()),
  structuredResponses: v.optional(v.array(structuredResponseValidator)),
  title: v.string(),
  scopeNotes: v.optional(v.string()),
  proposalReadyScopeText: v.optional(v.string()),
  riskNotes: v.optional(v.string()),
  supplyNotes: v.optional(v.string()),
  accessNotes: v.optional(v.string()),
  staffingNotes: v.optional(v.string()),
  proposalNotes: v.optional(v.string()),
  squareFootage: v.optional(v.number()),
  bedrooms: v.optional(v.number()),
  bathrooms: v.optional(v.number()),
  estimatedHours: v.optional(v.number()),
  recommendedCleanerCount: v.optional(v.number()),
  serviceFrequencyRecommendation: v.optional(v.string()),
  rooms: v.optional(v.array(roomValidator)),
  photos: v.optional(v.array(photoValidator)),
});
export const workResult = v.object({
  occupiedEstimateId: v.optional(v.id("smartEstimates")),
  ...workSelector,
  estimateRevision: v.optional(v.number()),
  walkthroughRevision: v.optional(v.number()),
  status: v.union(
    v.literal("saved"),
    v.literal("recovered"),
    v.literal("conflict"),
    v.literal("occupied"),
  ),
});
const fact = v.optional(
  v.object({
    value: v.number(),
    source: v.union(v.literal("property"), v.literal("walkthrough"), v.literal("customer_reported")),
    alternative: v.optional(
      v.object({
        value: v.number(),
        source: v.union(v.literal("property"), v.literal("walkthrough"), v.literal("customer_reported")),
      }),
    ),
  }),
);
export const workView = v.object({
  reportedIntake: v.optional(guidedSnapshot),
  reportedRequestId: v.optional(v.id("clientRequests")),
  requestedAddOns: v.optional(v.array(estimateAddOnSelection)),
  attachmentRequired: v.optional(v.boolean()),
  ...workSelector,
  estimateRevision: v.optional(v.number()),
  walkthroughRevision: v.optional(v.number()),
  estimate: v.optional(workEstimate),
  observations: v.optional(observation),
  archived: v.boolean(),
  propertyId: v.optional(v.id("properties")),
  clientRelationshipId: v.optional(v.id("clientRelationships")),
  facts: v.object({ areaHundredths: fact, bedrooms: fact, bathHalves: fact }),
  propertyBaseline: v.optional(
    v.object({
      address: v.string(),
      squareFootage: v.optional(v.number()),
      baths: v.optional(v.number()),
    }),
  ),
});
export type WorkView = Infer<typeof workView>;
export type Observations = Infer<typeof observation>;
export function meaningfulObservation(value: Observations) {
  return !!(
    value.customerFactUse?.fields.length ||
    value.scopeNotes?.trim() ||
    value.riskNotes?.trim() ||
    value.accessNotes?.trim() ||
    value.supplyNotes?.trim() ||
    value.staffingNotes?.trim() ||
    value.proposalNotes?.trim() ||
    value.rooms?.some(
      (r) => r.name.trim() || r.notes?.trim() || r.condition?.trim(),
    ) ||
    !!value.privatePhotos?.length ||
    value.photos?.some((p) => p.url.trim()) ||
    (value.estimatedHours ?? 0) > 0 ||
    (value.recommendedCleanerCount ?? 0) > 0 ||
    value.structuredResponses?.some(
      (r) =>
        r.booleanValue !== undefined ||
        r.numberValue !== undefined ||
        !!r.textValue?.trim() ||
        !!r.stringValues?.length,
    )
  );
}
export function cleanObservations(
  value: Observations,
  previous?: Observations | null,
): Observations {
  if (
    value.proposalReadyScopeText &&
    value.proposalReadyScopeText.trim() !== value.scopeNotes?.trim()
  )
    throw Error("Confirmed proposal scope must match scope notes");
  if (
    (value.rooms &&
      value.rooms.length > Math.max(100, previous?.rooms?.length ?? 0)) ||
    (value.photos &&
      value.photos.length > Math.max(30, previous?.photos?.length ?? 0))
  )
    throw Error("Too many observations");
  for (const [key, entry] of Object.entries(value)) {
    if (
      typeof entry === "number" &&
      (!Number.isFinite(entry) || entry < 0 || entry > 1e9)
    )
      throw Error(`Invalid ${key}`);
    if (
      typeof entry === "string" &&
      entry.length > (key === "title" ? 200 : 4000)
    )
      throw Error("Observation is too long");
  }
  for (const room of value.rooms ?? []) {
    if (
      room.name.length > 200 ||
      room.roomType.length > 100 ||
      (room.notes?.length ?? 0) > 4000 ||
      (room.condition?.length ?? 0) > 1000 ||
      (room.estimatedMinutes !== undefined &&
        (!Number.isFinite(room.estimatedMinutes) ||
          room.estimatedMinutes < 0 ||
          room.estimatedMinutes > 1e6))
    )
      throw Error("Invalid room");
  }
  if ((value.privatePhotos?.length ?? 0) > 30 ||
      value.privatePhotos?.some(p => (p.caption?.length ?? 0) > 1000 || (p.area?.length ?? 0) > 120))
    throw Error("Invalid photo descriptions");
  for (const photo of value.photos ?? []) {
    // Keep historical references editable without endorsing their URL scheme.
    // The UI only links new HTTPS references, never executes stored strings.
    const retained = previous?.photos?.some((p) => p.url === photo.url);
    const url = retained ? null : new URL(photo.url);
    if (
      (!retained && url?.protocol !== "https:") ||
      photo.url.length > 2000 ||
      (photo.caption?.length ?? 0) > 1000
    )
      throw Error("Use an HTTPS photo reference");
  }
  if (
    (value.structuredResponses?.length ?? 0) > 200 ||
    new Set(value.structuredResponses?.map((r) => r.key)).size !==
      (value.structuredResponses?.length ?? 0)
  )
    throw Error("Invalid observation fields");
  for (const response of value.structuredResponses ?? []) {
    if (
      response.key.length > 100 ||
      response.groupKey.length > 100 ||
      (response.textValue?.length ?? 0) > 4000 ||
      (response.stringValues?.length ?? 0) > 50 ||
      response.stringValues?.some((s) => s.length > 200) ||
      (response.numberValue !== undefined &&
        (!Number.isFinite(response.numberValue) ||
          response.numberValue < 0 ||
          response.numberValue > 1e6))
    )
      throw Error("Invalid observation field value");
  }
  return {
    ...value,
    title: value.title.trim() || "Walkthrough",
    scopeNotes: value.scopeNotes?.trim() || undefined,
    proposalReadyScopeText: value.proposalReadyScopeText?.trim() || undefined,
  };
}
export function observationFrom(row: Observations): Observations {
  return Object.fromEntries(
    Object.keys(observation.fields).map((key) => [
      key,
      row[key as keyof Observations],
    ]),
  ) as Observations;
}
