import { normalizeGuided, type GuidedInput } from "./guidedIntake";
import { publicEmail, publicText } from "./publicIntakeValidation";
import type { RequestedAddOnSelection } from "./companyAddOnSelection";

export type PublicSubmission = {
  guidedIntake?: GuidedInput;
  requesterName: string; requesterEmail: string; requesterPhone?: string;
  propertySnapshot?: { name?: string; address?: string; notes?: string };
  requestedDate?: string; requestedStart?: string; requestedEnd?: string; timeWindow?: string;
  notes?: string; requestedService?: string; requestedServiceId?: string; clientNotes?: string;
  requestedAddOns?: RequestedAddOnSelection[];
};

/** Pure original-input normalization. No dates, configuration, eligibility or catalog reads. */
export function normalizePublicSubmission(input: PublicSubmission) {
  const optional = (value: string | undefined, max: number) => publicText(value, max) || undefined;
  if ((input.requestedAddOns?.length ?? 0) > 20) throw Error("Too many add-ons");
  const addOns = (input.requestedAddOns ?? []).map(item => {
    if (item.selectionVersion.length > 100) throw Error("Invalid add-on version");
    return { companyAddOnId: item.companyAddOnId, selectionVersion: item.selectionVersion, quantity: item.quantity };
  }).sort((a, b) => String(a.companyAddOnId).localeCompare(String(b.companyAddOnId)));
  return {
    requesterName: publicText(input.requesterName, 200, true), requesterEmail: publicEmail(input.requesterEmail),
    requesterPhone: optional(input.requesterPhone, 80),
    propertySnapshot: { name: optional(input.propertySnapshot?.name, 200), address: optional(input.propertySnapshot?.address, 500), notes: optional(input.propertySnapshot?.notes, 2000) },
    requestedDate: optional(input.requestedDate, 100), requestedStart: optional(input.requestedStart, 100), requestedEnd: optional(input.requestedEnd, 100),
    timeWindow: optional(input.timeWindow, 100), notes: optional(input.notes, 2000), clientNotes: optional(input.clientNotes, 2000),
    requestedService: optional(input.requestedService, 200), requestedServiceId: optional(input.requestedServiceId, 100), requestedAddOns: addOns,
    ...(input.guidedIntake ? { guidedIntake: normalizeGuided(input.guidedIntake) } : {}),
  };
}

export function publicSubmissionIdentity(input: ReturnType<typeof normalizePublicSubmission>) {
  // Fixed field order above and sorted add-on selections give deterministic identity.
  // Store the bounded normalized input itself, not mutable service/add-on snapshots.
  const identity = JSON.stringify({ version: input.guidedIntake ? 2 : 1, input });
  if (new TextEncoder().encode(identity).length > 40_000) throw Error("Request is too large");
  return identity;
}

export function companyLocalDate(timezone: string, date = new Date()) {
  let formatter: Intl.DateTimeFormat;
  try { formatter = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }); }
  catch { formatter = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }); }
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function validatePublicSchedule(input: PublicSubmission, timezone: string) {
  if (input.requestedDate) {
    const value = input.requestedDate;
    const parsed = new Date(`${value}T00:00:00Z`);
    const max = new Date(); max.setUTCFullYear(max.getUTCFullYear() + 2);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ||
        value < companyLocalDate(timezone) || value > companyLocalDate(timezone, max)) throw Error("Enter a valid preferred date");
  }
  if (input.timeWindow && !["morning", "afternoon", "evening"].includes(input.timeWindow)) throw Error("Select a supported time window");
  for (const value of [input.requestedStart, input.requestedEnd]) if (value && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error("Enter a valid preferred time");
  if (input.requestedStart && input.requestedEnd && input.requestedStart >= input.requestedEnd) throw Error("Enter a valid preferred time");
}
