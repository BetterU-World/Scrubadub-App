import { calculateProposalTotals } from "../../../../../convex/lib/proposalAddOnLineItems";

export type ProposalForm = {
  billingIntention: string;
  serviceType: string; preliminaryEmail: string; preliminaryPhone: string;
  title: string; clientName: string; businessName: string; propertyAddress: string;
  serviceFrequency: string; serviceFrequencyNotes: string; scopeOfWork: string;
  monthlyPrice: string; oneTimePrice: string; notes: string;
  documentLocale: string; exclusions: string; terms: string; validThrough: string;
};

export const EMPTY_PROPOSAL_FORM: ProposalForm = {
  billingIntention: "",
  serviceType: "", preliminaryEmail: "", preliminaryPhone: "",
  title: "", clientName: "", businessName: "", propertyAddress: "", serviceFrequency: "",
  serviceFrequencyNotes: "", scopeOfWork: "", monthlyPrice: "", oneTimePrice: "", notes: "",
  documentLocale: "en", exclusions: "", terms: "", validThrough: "",
};

export function proposalFormFromRecord(proposal: Record<string, any>): ProposalForm {
  return {
    billingIntention: proposal.billingIntention ? JSON.stringify(proposal.billingIntention) : "",
    serviceType: proposal.serviceType ?? "", preliminaryEmail: proposal.preliminaryEmail ?? "", preliminaryPhone: proposal.preliminaryPhone ?? "",
    title: proposal.title ?? "", clientName: proposal.clientName ?? "", businessName: proposal.businessName ?? "",
    propertyAddress: proposal.propertyAddress ?? "", serviceFrequency: proposal.serviceFrequency ?? "",
    serviceFrequencyNotes: proposal.serviceFrequencyNotes ?? "", scopeOfWork: proposal.scopeOfWork ?? "",
    monthlyPrice: proposal.monthlyPriceCents == null ? "" : String(proposal.monthlyPriceCents / 100),
    oneTimePrice: proposal.oneTimePriceCents == null ? "" : String(proposal.oneTimePriceCents / 100),
    notes: proposal.notes ?? "",
    documentLocale: proposal.presentation?.locale ?? "en",
    exclusions: proposal.presentation?.exclusions ?? "",
    terms: proposal.presentation?.terms ?? "",
    validThrough: proposal.presentation?.validThrough ?? "",
  };
}

export function proposalFormIsDirty(form: ProposalForm, saved: ProposalForm) {
  return (Object.keys(saved) as Array<keyof ProposalForm>).some((key) => form[key] !== saved[key]);
}

/** Shared form serialization for the request editor and independent workspace. */
export function proposalEditableContent(form: ProposalForm, branded: boolean, cents: (value: string) => number | undefined) {
  return {
    title: form.title, clientName: form.clientName, businessName: form.businessName || undefined,
    propertyAddress: form.propertyAddress || undefined, serviceFrequency: form.serviceFrequency as any || undefined,
    serviceFrequencyNotes: form.serviceFrequencyNotes || undefined, scopeOfWork: form.scopeOfWork || undefined,
    monthlyPriceCents: cents(form.monthlyPrice), oneTimePriceCents: cents(form.oneTimePrice), notes: form.notes || undefined,
    presentation: branded ? { locale: form.documentLocale === "es" ? "es" as const : "en" as const,
      exclusions: form.exclusions || undefined, terms: form.terms || undefined, validThrough: form.validThrough || undefined } : undefined,
  };
}

export function localProposalTotals(form: ProposalForm, savedAddOns: any[]) {
  const cents = (value: string) => {
    if (!value.trim()) return undefined;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) throw new Error("Invalid price");
    return Math.round(number * 100);
  };
  try {
    return calculateProposalTotals({ monthlyPriceCents: cents(form.monthlyPrice), oneTimePriceCents: cents(form.oneTimePrice), addOnLineItems: savedAddOns });
  } catch {
    return null;
  }
}
