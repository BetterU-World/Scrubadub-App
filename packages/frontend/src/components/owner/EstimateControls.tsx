import { useTranslation } from "react-i18next";
import { calculateEstimate, MissingEstimateInput, validateEstimateDraft, type EstimateInput } from "../../../../../convex/lib/smartEstimatePricing";
import type { ProposalAddOnLine } from "../../../../../convex/lib/proposalAddOnLineItems";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { EstimateNumber } from "./SmartEstimateFields";

export function estimateFeedbackKey(error: unknown) {
  if (error instanceof MissingEstimateInput) return "inputsMissing";
  const message = error instanceof Error ? error.message : "";
  if (message.includes("below-minimum")) return "overrideReasonRequired";
  if (message.includes("monthly base")) return "commercialCadence";
  if (message.includes("one-time pricing only")) return "jobCadence";
  if (message.includes("billing destination")) return "billingDestinationMissing";
  if (message.includes("archived estimate walkthrough") || message.includes("eligible replacement")) return "archivedWalkthrough";
  if (message.includes("Too many priced add-ons")) return "jobLineLimit";
  if (message.includes("job billing constraints")) return "jobAmountLimit";
  if (message.includes("starting-at")) return "unfinishedAddOns";
  if (message.includes("draft changed") || message.includes("approval is stale") || message.includes("add-ons changed")) return "stale";
  return "operationFailed";
}

/** Shared client preview only. Saving, approval and application still validate on the server. */
export function estimatePreview(input: EstimateInput, lines: ProposalAddOnLine[] = [], override?: { baseCents: number; reason?: string }) {
  try {
    validateEstimateDraft(input, override);
    const recommendation = calculateEstimate(input, lines);
    return { recommendation, calculation: override ? calculateEstimate(input, lines, override) : recommendation };
  } catch (error) {
    return { error: estimateFeedbackKey(error) };
  }
}

export type EstimateProfile = { revisionId: Id<"smartPricingProfileRevisions">; name: string; defaults: EstimateInput };
export function applyEstimateProfile(previous: EstimateInput, defaults: EstimateInput): EstimateInput {
  return { ...defaults,
    areaHundredths: previous.areaHundredths ?? defaults.areaHundredths,
    bedrooms: previous.bedrooms ?? defaults.bedrooms,
    bathHalves: previous.bathHalves ?? defaults.bathHalves,
    laborMinutes: defaults.laborMinutes ?? previous.laborMinutes,
  };
}
export function EstimateProfileSelect({ profiles, value, savedName, onChange }: {
  profiles: EstimateProfile[]; value?: Id<"smartPricingProfileRevisions">; savedName?: string;
  onChange: (id: string) => void;
}) {
  const { t } = useTranslation();
  return <label className="block text-sm font-medium">{t("smartEstimates.profile")}
    <select className="input-field mt-1" value={value ?? ""} onChange={e => onChange(e.target.value)}>
      <option value="">{t("smartEstimates.manual")}</option>
      {value && !profiles.some(item => item.revisionId === value) && <option value={value}>{t("smartEstimates.savedProfile", { name: savedName ?? "" })}</option>}
      {profiles.map(profile => <option key={profile.revisionId} value={profile.revisionId}>{profile.name}</option>)}
    </select>
  </label>;
}

export function EstimatePriceAdjustment({ value, reason, onChange }: {
  value?: number; reason: string; onChange: (value: number | undefined, reason: string) => void;
}) {
  const { t } = useTranslation();
  return <div className="grid gap-3 sm:grid-cols-2">
    <EstimateNumber label="smartEstimates.fields.override" scale={100} value={value} onChange={amount => onChange(amount, reason)} />
    {value !== undefined && <label className="block text-sm font-medium">{t("smartEstimates.overrideReason")}
      <input className="input-field mt-1" value={reason} maxLength={1000} onChange={e => onChange(value, e.target.value)} />
    </label>}
  </div>;
}
