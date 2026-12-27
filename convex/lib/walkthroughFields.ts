import { v } from "convex/values";
import { serviceType as walkthroughTypeValidator } from "./walkthroughTypes";
export const roomValidator = v.object({
  name: v.string(),
  roomType: v.string(),
  notes: v.optional(v.string()),
  condition: v.optional(v.string()),
  estimatedMinutes: v.optional(v.number()),
});

export const photoValidator = v.object({
  url: v.string(),
  caption: v.optional(v.string()),
  uploadedAt: v.optional(v.number()),
});

export const structuredResponseValidator = v.object({
  key: v.string(),
  groupKey: v.string(),
  valueType: v.union(
    v.literal("text"),
    v.literal("number"),
    v.literal("boolean"),
    v.literal("select"),
    v.literal("multi_select"),
  ),
  textValue: v.optional(v.string()),
  numberValue: v.optional(v.number()),
  booleanValue: v.optional(v.boolean()),
  stringValues: v.optional(v.array(v.string())),
});

export const walkthroughFields = {
  propertyId: v.optional(v.id("properties")),
  commercialAccountId: v.optional(v.id("commercialAccounts")),
  proposalId: v.optional(v.id("proposals")),
  title: v.string(),
  walkthroughType: walkthroughTypeValidator,
  scheduledDate: v.optional(v.string()),
  scheduledStartTime: v.optional(v.string()),
  scheduledEndTime: v.optional(v.string()),
  assignedManagerId: v.optional(v.id("users")),
  appointmentStatus: v.optional(
    v.union(
      v.literal("draft"),
      v.literal("scheduled"),
      v.literal("completed"),
      v.literal("cancelled"),
    ),
  ),
  schedulingNotes: v.optional(v.string()),
  contactName: v.optional(v.string()),
  contactEmail: v.optional(v.string()),
  contactPhone: v.optional(v.string()),
  address: v.optional(v.string()),
  squareFootage: v.optional(v.number()),
  bedrooms: v.optional(v.number()),
  bathrooms: v.optional(v.number()),
  serviceFrequencyRecommendation: v.optional(v.string()),
  estimatedHours: v.optional(v.number()),
  recommendedCleanerCount: v.optional(v.number()),
  estimatedMonthlyValueCents: v.optional(v.number()),
  rooms: v.optional(v.array(roomValidator)),
  scopeNotes: v.optional(v.string()),
  proposalReadyScopeText: v.optional(v.string()),
  supplyNotes: v.optional(v.string()),
  accessNotes: v.optional(v.string()),
  riskNotes: v.optional(v.string()),
  staffingNotes: v.optional(v.string()),
  proposalNotes: v.optional(v.string()),
  photos: v.optional(v.array(photoValidator)),
  fieldSetVersion: v.optional(v.string()),
  structuredResponses: v.optional(v.array(structuredResponseValidator)),
};

export const linkedPropertyFactsValidator = v.object({
  address: v.string(),
  squareFootage: v.optional(v.number()),
  beds: v.optional(v.number()),
  baths: v.optional(v.number()),
  amenities: v.array(v.string()),
  accessInstructions: v.optional(v.string()),
  pillowCount: v.optional(v.number()),
  sheetSets: v.optional(v.number()),
  towelCount: v.optional(v.number()),
  restroomCount: v.optional(v.number()),
  trashCanCount: v.optional(v.number()),
});
