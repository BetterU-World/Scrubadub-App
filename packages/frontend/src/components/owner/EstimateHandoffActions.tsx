import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type {
  TransferView,
  TransferResolution,
} from "../../../../../convex/lib/estimateProposalTransfer";
import type { ProposalAddOnLine } from "../../../../../convex/lib/proposalAddOnLineItems";
import { stablePricingFingerprint } from "../../../../../convex/lib/estimateProposalTransfer";
import { proposalAddOnLineAmount } from "../../../../../convex/lib/proposalAddOnLineItems";
import { DialogShell } from "@/components/ui/DialogShell";
import type { EstimateAuth } from "./SmartEstimateBuilder";
import { estimateFeedbackKey } from "./EstimateControls";

type Review = {
  view: TransferView;
  revisionId: Id<"smartEstimateRevisions">;
  proposalId: Id<"proposals">;
  resolutions: TransferResolution[];
};
export function EstimateHandoffActions({
  auth,
  estimateId,
  requestId,
  dirty,
  perService,
  quoteReady,
  onApplied,
  onAdopt,
}: {
  auth: EstimateAuth;
  estimateId: Id<"smartEstimates">;
  requestId: Id<"clientRequests">;
  dirty: boolean;
  perService: boolean;
  quoteReady: boolean;
  onApplied?: (revision: number) => void;
  onAdopt: (selectionId: string, line?: ProposalAddOnLine) => void;
}) {
  const { t, i18n } = useTranslation();
  const workspace = useQuery(api.queries.smartEstimatePreview.workspace, {
    ...auth,
    clientRequestId: requestId,
  });
  const approve = useMutation(api.mutations.smartEstimates.previewApprove),
    preview = useMutation(api.mutations.smartEstimates.previewTransfer),
    apply = useMutation(api.mutations.smartEstimates.previewApply);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string>(),
    [review, setReview] = useState<Review>(),
    [adopted, setAdopted] = useState(false);
  const money = (n?: number) =>
    n === undefined
      ? "—"
      : new Intl.NumberFormat(i18n.language, {
          style: "currency",
          currency: "USD",
        }).format(n / 100);
  const amount = (line?: ProposalAddOnLine) => {
    if (!line) return "—";
    const cents = proposalAddOnLineAmount(line);
    return cents === null ? t("estimateExtras.pending") : money(cents);
  };
  const lineDetails = (line: ProposalAddOnLine) => [
    line.name, t("estimateExtras.methods." + line.pricingMethod),
    money(line.unitPriceCents),
    line.pricingMethod === "per_unit" ? "× " + line.quantity + " " + line.unitLabel : undefined,
    t("workspace.basis." + line.billingCadence),
  ].filter(Boolean).join(" · ");
  async function approveQuote() {
    if (!workspace?.draft || dirty || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await approve({
        ...auth,
        estimateId,
        expectedDraftRevision: workspace.draft.draftRevision,
        snapshotVersion: 2,
        proposal: workspace.proposal
          ? {
              proposalId: workspace.proposal.id,
              expectedProposalRevision: workspace.proposal.updatedAt,
            }
          : undefined,
      });
      setAdopted(false);
    } catch (e) {
      setError("smartEstimates." + estimateFeedbackKey(e));
    } finally {
      setBusy(false);
    }
  }
  async function reviewChanges(
    previous?: Review,
    choices: TransferResolution[] = [],
  ) {
    if (!workspace?.approval || !workspace.proposal || dirty || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const revisionId = previous?.revisionId ?? workspace.approval.id,
        proposalId = previous?.proposalId ?? workspace.proposal.id;
      const view = await preview({
        ...auth,
        estimateId,
        revisionId,
        proposalId,
        expectedProposalRevision:
          previous?.view.proposalRevision ?? workspace.proposal.updatedAt,
        resolutions: choices,
      });
      setReview({ view, revisionId, proposalId, resolutions: choices });
    } catch (e) {
      setError("smartEstimates." + estimateFeedbackKey(e));
    } finally {
      setBusy(false);
    }
  }
  function resolve(
    selectionId: string,
    action: TransferResolution["action"],
    proposalLineId?: string,
  ) {
    if (!review) return;
    const choices = [
      ...review.resolutions.filter((r) => r.selectionId !== selectionId),
      { selectionId, action, proposalLineId },
    ];
    void reviewChanges(review, choices);
  }
  async function confirm() {
    if (!review || dirty || busy || review.view.conflicts) return;
    setBusy(true);
    setError(undefined);
    try {
      const revision = await apply({
        ...auth,
        estimateId,
        revisionId: review.revisionId,
        proposalId: review.proposalId,
        expectedProposalRevision: review.view.proposalRevision,
        expectedPreview: review.view.digest,
        resolutions: review.resolutions,
      });
      setReview(undefined);
      onApplied?.(revision);
    } catch (e) {
      setError("smartEstimates." + estimateFeedbackKey(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <button
        className="btn-secondary min-h-11"
        disabled={
          busy ||
          dirty ||
          !quoteReady ||
          !workspace?.draft ||
          workspace.walkthroughArchived
        }
        onClick={() => void approveQuote()}
      >
        {t("smartEstimates.approve")}
      </button>
      <button
        className="btn-secondary min-h-11"
        disabled={
          busy ||
          dirty ||
          perService ||
          !workspace?.approval ||
          workspace.approval.stale ||
          !workspace.proposal?.editable
        }
        onClick={() => void reviewChanges()}
      >
        {t("smartEstimates.apply")}
      </button>
      {!quoteReady && (
        <p className="text-sm">{t("estimateExtras.approvalHelp")}</p>
      )}
      {perService && <p className="text-sm">{t("workspace.perServiceHelp")}</p>}
      {adopted && (
        <p role="status" className="text-sm">
          {t("estimateExtras.adoptHelp")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-amber-800">
          {t(error)}
        </p>
      )}
      {review && (
        <DialogShell
          open
          title={t("estimateExtras.reviewTitle")}
          description={t("estimateExtras.reviewHelp")}
          pending={busy}
          className="max-w-3xl"
          onOpenChange={(open) => {
            if (!open && !busy) setReview(undefined);
          }}
        >
          <div className="space-y-4">
            {(["oneTimePriceCents", "monthlyPriceCents"] as const).map(
              (field) => (
                <p key={field}>
                  {t(
                    field === "oneTimePriceCents"
                      ? "workspace.basis.one_time"
                      : "workspace.basis.monthly",
                  )}
                  : {money(review.view.beforeBase[field])} →{" "}
                  {money(review.view.afterBase[field])}
                </p>
              ),
            )}
            <ul className="space-y-3">
              {review.view.changes.map((change) => (
                <li
                  key={change.selectionId}
                  className="rounded-lg border p-3 space-y-2"
                >
                  <p className="font-medium break-words">
                    {change.after?.name ?? change.before?.name}
                  </p>
                  <p>
                    {t("estimateExtras.actions." + change.action)} ·{" "}
                    {amount(change.before)} → {amount(change.after)}
                  </p>
                  <div className="space-y-1 break-words text-sm">
                    {change.before && <p>{lineDetails(change.before)}</p>}
                    {change.after && <p>→ {lineDetails(change.after)}</p>}
                  </div>
                  {change.action === "conflict" && (
                    <div className="space-y-2">
                      <p>{t("estimateExtras.conflict")}</p>
                      <div className="flex flex-wrap gap-2">
                        {change.reason === "request_match" ? (
                          <button
                            className="btn-secondary min-h-11"
                            disabled={busy || dirty}
                            onClick={() =>
                              resolve(
                                change.selectionId,
                                "adopt",
                                change.proposalLineId,
                              )
                            }
                          >
                            {t("estimateExtras.adoptRequested")}
                          </button>
                        ) : (
                          <>
                            {change.after && (
                              <button
                                className="btn-secondary min-h-11"
                                disabled={busy || dirty}
                                onClick={() =>
                                  resolve(change.selectionId, "restore")
                                }
                              >
                                {t("estimateExtras.restoreApproved")}
                              </button>
                            )}
                            {change.after && change.before && (
                              <button
                                className="btn-secondary min-h-11"
                                disabled={busy || dirty}
                                onClick={() => {
                                  if (
                                    stablePricingFingerprint(change.before) ===
                                    stablePricingFingerprint(change.after)
                                  ) {
                                    resolve(change.selectionId, "adopt");
                                    return;
                                  }
                                  onAdopt(change.selectionId, change.before);
                                  setReview(undefined);
                                  setAdopted(true);
                                }}
                              >
                                {t(
                                  stablePricingFingerprint(change.before) ===
                                    stablePricingFingerprint(change.after)
                                    ? "estimateExtras.adoptReviewed"
                                    : "estimateExtras.adoptProposal",
                                )}
                              </button>
                            )}
                            {change.after && !change.before && (
                              <button
                                className="btn-secondary min-h-11"
                                disabled={busy || dirty}
                                onClick={() => {
                                  onAdopt(change.selectionId);
                                  setReview(undefined);
                                  setAdopted(true);
                                }}
                              >
                                {t("estimateExtras.removeFromEstimate")}
                              </button>
                            )}
                            {!change.after && (
                              <>
                                <button
                                  className="btn-secondary min-h-11"
                                  disabled={busy || dirty}
                                  onClick={() =>
                                    resolve(change.selectionId, "remove")
                                  }
                                >
                                  {t("estimateExtras.removeProposal")}
                                </button>
                                <button
                                  className="btn-secondary min-h-11"
                                  disabled={busy || dirty}
                                  onClick={() =>
                                    resolve(change.selectionId, "keep_manual")
                                  }
                                >
                                  {t("estimateExtras.keepManual")}
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  {change.action !== "conflict" &&
                    change.before &&
                    change.after &&
                    change.action !== "unchanged" && (
                      <p className="text-xs">
                        {t("estimateExtras.valuesReviewed")}
                      </p>
                    )}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3">
              <button
                className="btn-primary min-h-11"
                disabled={busy || dirty || review.view.conflicts > 0}
                onClick={() => void confirm()}
              >
                {t("estimateExtras.confirmApply")}
              </button>
              <button
                className="btn-secondary min-h-11"
                disabled={busy}
                onClick={() => setReview(undefined)}
              >
                {t("common.cancel")}
              </button>
            </div>
            {error && <p role="alert">{t(error)}</p>}
          </div>
        </DialogShell>
      )}
    </div>
  );
}
