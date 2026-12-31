import type { Infer } from "convex/values";
import type { workspaceValues } from "../../../../../convex/lib/proposalWorkspaceModel";
import { proposalEditableContent, type ProposalForm } from "./proposalEditorModel";

export function workspaceContent(form: ProposalForm, lines: any[], branded: boolean): Infer<typeof workspaceValues> {
  const cents = (text: string) => {
    if (!text.trim()) return undefined;
    if (!/^\d+(\.\d{1,2})?$/.test(text.trim())) throw Error("proposalWorkspace.errors.invalidContent");
    const amount = Math.round(Number(text) * 100);
    if (!Number.isSafeInteger(amount)) throw Error("proposalWorkspace.errors.invalidContent");
    return amount;
  };
  const { presentation, ...common } = proposalEditableContent(form, branded, cents);
  return {
    ...common, ...(branded ? { presentation } : {}), clientName: form.clientName || undefined,
    preliminaryEmail: form.preliminaryEmail || undefined,
    preliminaryPhone: form.preliminaryPhone || undefined, serviceType: form.serviceType as any || undefined,
    addOnLineItems: lines,
    billingIntention: form.billingIntention ? JSON.parse(form.billingIntention) : undefined,
  };
}
export function workspaceFingerprint(form: ProposalForm, lines: any[]) { return JSON.stringify([form, lines]); }
export function canContinueRecovered(outcome: { status: string; revision: number } | undefined, canonical: { revision: number; archived: boolean; independent: boolean; status: string } | null | undefined) {
  return outcome?.status === "recovered" && canonical?.revision === outcome.revision && !canonical.archived && canonical.independent && canonical.status === "draft";
}
