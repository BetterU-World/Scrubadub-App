import { ReportedFactReview } from "./ReportedFactReview";
import { WalkthroughPhotos } from "./WalkthroughPhotos";
import { EstimateAddOnEditor } from "./EstimateAddOnEditor";
import { EstimateQuoteBreakdown } from "./EstimateQuoteBreakdown";
import { EstimateHandoffActions } from "./EstimateHandoffActions";
import { previewEstimateQuote } from "../../../../../convex/lib/smartEstimatePricing";
import { salesCreationLinks } from "@/lib/salesWorkspacePrefill";
import { WalkthroughIntelligenceFields } from "./WalkthroughIntelligenceFields";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, usePaginatedQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import type { Infer } from "convex/values";
import type { FunctionArgs } from "convex/server";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type {
  WorkView,
  Observations,
  workEstimate,
} from "../../../../../convex/lib/estimatingWorkspaceModel";
import { meaningfulObservation } from "../../../../../convex/lib/estimatingWorkspaceModel";
import { laborMinutesFromVisit } from "../../../../../convex/lib/smartEstimatePricing";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { PageHeader } from "@/components/ui/PageHeader";
import { SmartEstimateFields, EstimateNumber } from "./SmartEstimateFields";
import {
  estimatePreview,
  EstimateProfileSelect,
  EstimatePriceAdjustment,
  applyEstimateProfile,
} from "./EstimateControls";
import type { EstimateAuth } from "./SmartEstimateBuilder";

type Selector = {
  estimateId?: Id<"smartEstimates">;
  walkthroughId?: Id<"walkthroughs">;
  requestId?: Id<"clientRequests">;
};
type Estimate = Infer<typeof workEstimate>;
const onlySelector = (row: Selector): Selector => ({
  estimateId: row.estimateId,
  walkthroughId: row.walkthroughId,
  requestId: row.requestId,
});
type Result = Awaited<
  ReturnType<
    ReturnType<typeof useMutation<typeof api.mutations.smartEstimates.saveWork>>
  >
>;
export function workFingerprint(value: unknown) {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => a.localeCompare(b)),
        )
      : item,
  );
}
export function workHref(row: Selector) {
  return row.estimateId
    ? `/estimates/saved/${row.estimateId}`
    : row.walkthroughId
      ? `/walkthroughs/${row.walkthroughId}`
      : "/estimates/quick";
}
export function EstimatingWorkspace({
  estimateId,
  walkthroughId,
  requestId,
  startWalkthrough = false,
  onClose,
  proposalDirty = false,
  onApplied,
  onDirtyChange,
}: Selector & {
  startWalkthrough?: boolean;
  onClose?: () => void;
  proposalDirty?: boolean;
  onApplied?: (revision: number) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { user, sessionToken } = useAuth();
  const { restricted } = useWorkspaceRestriction();
  const { t } = useTranslation();
  const auth = user && sessionToken ? { userId: user._id, sessionToken } : null;
  const allowed = useQuery(
    api.queries.smartEstimatePreview.quickAccess,
    auth ?? "skip",
  );
  const [, navigate] = useLocation();
  const [selector, setSelector] = useState<Selector>({
    estimateId,
    walkthroughId,
    requestId,
  });
  const [savedResult, setSavedResult] = useState<Result>();
  const row = useQuery(
    api.mutations.smartEstimates.getWork,
    auth && allowed ? { ...auth, ...selector } : "skip",
  );
  const [generation, setGeneration] = useState(0);
  if (!auth || allowed === undefined) return <PageLoader />;
  if (!allowed || restricted)
    return (
      <section className="card" role="status">
        <h1>{t("quickEstimate.unavailable")}</h1>
        <Link href="/">{t("quickEstimate.back")}</Link>
      </section>
    );
  if (
    !row ||
    (savedResult &&
      ((savedResult.estimateRevision ?? 0) > (row.estimateRevision ?? 0) ||
        (savedResult.walkthroughRevision ?? 0) >
          (row.walkthroughRevision ?? 0)))
  )
    return <PageLoader />;
  return (
    <WorkspaceEditor
      key={generation}
      auth={auth}
      row={row}
      startWalkthrough={startWalkthrough}
      onClose={onClose}
      proposalDirty={proposalDirty}
      onApplied={onApplied}
      onDirtyChange={onDirtyChange}
      onSaved={(result) => {
        setSelector(onlySelector(result));
        setSavedResult(result);
        setGeneration((n) => n + 1);
        if (!requestId && !estimateId && !walkthroughId)
          navigate(workHref(result), { replace: true });
      }}
    />
  );
}
export function WorkspaceEditor({
  auth,
  row,
  startWalkthrough = false,
  onSaved,
  onClose,
  proposalDirty = false,
  onApplied,
  onDirtyChange,
}: {
  auth: EstimateAuth;
  row: WorkView;
  startWalkthrough?: boolean;
  onSaved: (result: Result) => void;
  onClose?: () => void;
  proposalDirty?: boolean;
  onApplied?: (revision: number) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { restricted } = useWorkspaceRestriction();
  const [, navigate] = useLocation();
  const [estimate, setEstimate] = useState<Estimate>(
    row.estimate ?? {
      addOnSelections: [],
      input: { strategy: "flat", cadence: "one_time" },
      context: {
        quoteBasis: "one_time",
        serviceType: row.observations?.walkthroughType,
        title: row.observations?.title,
      },
      prospect: row.observations
        ? {
            name: row.observations.contactName,
            email: row.observations.contactEmail,
            address: row.observations.address,
          }
        : undefined,
      propertyId: row.propertyId,
      clientRelationshipId: row.clientRelationshipId,
    },
  );
  const [enabled, setEnabled] = useState(
    !!row.estimate || (!startWalkthrough && !row.walkthroughId),
  );
  const [mediaBusy, setMediaBusy] = useState(false);
  const [observations, setObservationsState] = useState<Observations>(
    row.observations ?? { title: "" },
  );
  const [showObservations, setShowObservations] = useState(startWalkthrough);
  const [baseline, setBaseline] = useState(
    workFingerprint({ estimate: row.estimate, observations: row.observations }),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string>(),
    [outcome, setOutcome] = useState<Result>();
  const [linking, setLinking] = useState(false),
    [request, setRequest] = useState("new");
  const [attachId, setAttachId] = useState(
    row.attachmentRequired ? (row.walkthroughId ?? "") : "",
  );
  const attachmentVersion = useRef<{ id: string; revision?: number }>();
  const [cleaners, setCleaners] = useState(
      row.observations?.recommendedCleanerCount ?? 1,
    ),
    [visitMinutes, setVisitMinutes] = useState(
      Math.round((row.observations?.estimatedHours ?? 1) * 60),
    );
  const [keyboard, setKeyboard] = useState(false);
  const [propertyCorrection, setPropertyCorrection] = useState(
    row.propertyBaseline,
  );
  const identity = useRef<Selector>(onlySelector(row)),
    revisions = useRef({
      estimate: row.estimateRevision,
      walkthrough: row.walkthroughRevision,
    });
  const pending = useRef<{
    key: string;
    action: "save" | "archive" | "associate" | "attach";
    estimate?: number;
    walkthrough?: number;
    submitted?: boolean;
    committedEstimate?: number;
    committedWalkthrough?: number;
    targetWalkthroughId?: Id<"walkthroughs">;
  }>();
  const inFlight = useRef(false),
    notice = useRef<HTMLElement>(null);
  const save = useMutation(api.mutations.smartEstimates.saveWork),
    archive = useMutation(api.mutations.smartEstimates.archiveWork),
    associate = useMutation(api.mutations.smartEstimates.associateWork);
  const correctProperty = useMutation(
    api.mutations.smartEstimates.correctWorkProperty,
  );
  const profiles = useQuery(api.queries.smartEstimatePreview.profiles, auth);
  const customers = useQuery(
    api.queries.clientRelationships.listForSelect,
    auth,
  );
  const canManageClients = user?.role === "owner" || !!user?.canManageClients;
  const properties = useQuery(
    api.queries.properties.list,
    canManageClients && user?.companyId
      ? { ...auth, companyId: user.companyId }
      : "skip",
  );
  const requests = usePaginatedQuery(
    api.queries.smartEstimatePreview.associationRequests,
    linking ? auth : "skip",
    { initialNumItems: 25 },
  );
  const walkthroughs = usePaginatedQuery(
    api.mutations.smartEstimates.listWork,
    linking && !identity.current.walkthroughId
      ? { ...auth, kind: "walkthroughs", archived: false }
      : "skip",
    { initialNumItems: 25 },
  );
  const canonical = useQuery(
    api.mutations.smartEstimates.getWork,
    outcome && outcome.status !== "saved"
      ? {
          ...auth,
          estimateId: outcome.estimateId,
          walkthroughId: outcome.walkthroughId,
          requestId: outcome.requestId,
        }
      : "skip",
  );
  const snapshot = {
    estimate: enabled ? estimate : undefined,
    observations:
      row.observations || meaningfulObservation(observations)
        ? observations
        : undefined,
  };
  const dirty = workFingerprint(snapshot) !== baseline;
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  const preview = estimatePreview(estimate.input, [], estimate.override);
  let quote: ReturnType<typeof previewEstimateQuote> | undefined;
  try { quote = previewEstimateQuote(estimate.input, estimate.addOnSelections ?? [], estimate.context.quoteBasis, estimate.override); } catch {}
  const money = (cents: number) =>
    new Intl.NumberFormat(i18n.language, {
      style: "currency",
      currency: "USD",
    }).format(cents / 100);
  const price =
    enabled && quote?.baseComplete ? (quote.totals[estimate.context.quoteBasis].pendingCount ? t("estimateExtras.atLeast") + " " : "") + money(quote.totals[estimate.context.quoteBasis].lowerBoundCents) : "—";
  useEffect(() => {
    if (outcome || error) notice.current?.focus();
  }, [outcome, error]);
  useEffect(() => {
    const beforeLeave = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    const resize = () =>
      setKeyboard(
        !!window.visualViewport && window.visualViewport.height < 560,
      );
    window.addEventListener("beforeunload", beforeLeave);
    window.visualViewport?.addEventListener("resize", resize);
    resize();
    return () => {
      window.removeEventListener("beforeunload", beforeLeave);
      window.visualViewport?.removeEventListener("resize", resize);
    };
  }, [dirty]);
  const blocked = !!outcome && outcome.status !== "saved";
  const canContinue =
    outcome?.status === "recovered" &&
    pending.current?.action === "save" &&
    canonical &&
    !canonical.archived &&
    outcome.estimateRevision === pending.current.committedEstimate &&
    outcome.walkthroughRevision === pending.current.committedWalkthrough &&
    canonical.estimateRevision === outcome.estimateRevision &&
    canonical.walkthroughRevision === outcome.walkthroughRevision;
  function changeObservations(value: Observations | ((old: Observations) => Observations)) {
    setObservationsState(old => { const next = typeof value === "function" ? value(old) : value; const use = next.customerFactUse;
      const fields = use?.fields.filter(f => {const n = f === "areaHundredths" ? next.squareFootage === undefined ? undefined : Math.round(next.squareFootage * 100) : f === "bathHalves" ? next.bathrooms === undefined ? undefined : Math.round(next.bathrooms * 2) : next.bedrooms; return n === row.reportedIntake?.propertyFacts[f];});
      return {...next, customerFactUse: use && fields?.length ? {...use, fields} : undefined}; });
  }
  function changeEstimate(values: Estimate) {
    const use = values.customerFactUse;
    const fields = use?.fields.filter(f => values.input[f] === row.reportedIntake?.propertyFacts[f]);
    setEstimate({ ...values, customerFactUse: use && fields?.length ? { ...use, fields } : undefined });
    setEnabled(true);
    if (!pending.current) setError(undefined);
  }
  function enrich(values: Estimate) {
    setEstimate(values);
    if (!pending.current) setError(undefined);
    if (!enabled)
      changeObservations((previous) => ({
        ...previous,
        walkthroughType: values.context.serviceType,
        title: values.context.title ?? previous.title,
        contactName: values.prospect?.name,
        contactEmail: values.prospect?.email,
        address: values.prospect?.address,
        serviceFrequencyRecommendation:
          values.context.frequency ?? previous.serviceFrequencyRecommendation,
      }));
  }
  function continueEditing() {
    if (!canContinue || !canonical || !outcome) return;
    identity.current = onlySelector(outcome);
    revisions.current = {
      estimate: outcome.estimateRevision,
      walkthrough: outcome.walkthroughRevision,
    };
    setBaseline(
      workFingerprint({
        estimate: canonical.estimate,
        observations: canonical.observations,
      }),
    );
    pending.current = undefined;
    setOutcome(undefined);
    setError(undefined);
  }
  async function persist(action: "save" | "archive" | "associate" | "attach") {
    if (inFlight.current || restricted || blocked || mediaBusy) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    pending.current ??= {
      key: crypto.randomUUID(),
      action,
      ...revisions.current,
    };
    const op = pending.current;
    if (
      op.action === "attach" &&
      !op.targetWalkthroughId &&
      attachId &&
      attachmentVersion.current?.id === attachId
    ) {
      op.targetWalkthroughId = attachId as Id<"walkthroughs">;
      op.walkthrough = attachmentVersion.current.revision;
    }
    try {
      const base = {
        ...auth,
        ...identity.current,
        operationKey: op.key,
        expectedEstimateRevision: op.estimate,
        expectedWalkthroughRevision: op.walkthrough,
      };
      let result: Result;
      if (op.action === "archive")
        result = await archive({ ...base, archived: !row.archived });
      else if (op.action === "associate") {
        const target: FunctionArgs<
          typeof api.mutations.smartEstimates.associateWork
        >["target"] =
          request === "new"
            ? {
                kind: "new",
                customer: estimate.clientRelationshipId
                  ? {
                      kind: "existing",
                      relationshipId: estimate.clientRelationshipId,
                      propertyId: estimate.propertyId,
                    }
                  : {
                      kind: "prospect",
                      name: estimate.prospect?.name ?? "",
                      email: estimate.prospect?.email ?? "",
                    },
                address: estimate.prospect?.address,
                leadType: estimate.prospect?.leadType ?? "residential",
              }
            : { kind: "existing", requestId: request as Id<"clientRequests"> };
        result = await associate({ ...base, target });
      } else if (op.action === "attach") {
        if (!op.targetWalkthroughId || op.walkthrough === undefined)
          throw Error("Choose walkthrough");
        // Use the revision reviewed when the candidate was selected, never a reactive rebase.
        result = await save({
          ...base,
          walkthroughId: op.targetWalkthroughId,
          expectedWalkthroughRevision: op.walkthrough,
          attach: true,
        });
      } else {
        const estimateValues =
          enabled &&
          (!identity.current.estimateId ||
            workFingerprint(estimate) !== workFingerprint(row.estimate))
            ? estimate
            : undefined;
        const observationValues =
          (row.observations || meaningfulObservation(observations)) &&
          workFingerprint(observations) !== workFingerprint(row.observations)
            ? {
                ...observations,
                title: observations.title || t("walkthroughs.title"),
              }
            : undefined;
        if (!op.submitted) {
          // A recovered response may include later canonical edits. Only the
          // exact revision pair produced by this submission can be continued.
          op.committedEstimate = identity.current.estimateId
            ? (op.estimate ?? 0) +
              (estimateValues ||
              (observationValues && !identity.current.walkthroughId)
                ? 1
                : 0)
            : estimateValues
              ? 1
              : undefined;
          op.committedWalkthrough = identity.current.walkthroughId
            ? (op.walkthrough ?? 0) + (observationValues ? 1 : 0)
            : observationValues
              ? 1
              : undefined;
          op.submitted = true;
        }
        result = await save({
          ...base,
          references: !enabled
            ? {
                propertyId: estimate.propertyId,
                clientRelationshipId: estimate.clientRelationshipId,
              }
            : undefined,
          estimate: estimateValues,
          observations: observationValues,
        });
      }
      if (result.status === "saved") {
        pending.current = undefined;
        onSaved(result);
      } else setOutcome(result);
    } catch {
      setError("workspace.saveFailed");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const attachCandidate = useQuery(
    api.mutations.smartEstimates.getWork,
    attachId
      ? { ...auth, walkthroughId: attachId as Id<"walkthroughs"> }
      : "skip",
  );
  useEffect(() => {
    if (!attachId) attachmentVersion.current = undefined;
    else if (attachCandidate && attachmentVersion.current?.id !== attachId)
      attachmentVersion.current = {
        id: attachId,
        revision: attachCandidate.walkthroughRevision,
      };
  }, [attachId, attachCandidate]);
  const creationLinks = salesCreationLinks({
    name: estimate.prospect?.name,
    email: estimate.prospect?.email,
    address: estimate.prospect?.address,
    area:
      estimate.input.areaHundredths === undefined
        ? undefined
        : estimate.input.areaHundredths / 100,
    baths:
      estimate.input.bathHalves === undefined
        ? undefined
        : estimate.input.bathHalves / 2,
    relationshipId: estimate.clientRelationshipId,
  });
  const title =
    estimate.context.title ||
    observations.title ||
    t(startWalkthrough ? "workspace.start" : "quickEstimate.title");
  const saved =
    !!identity.current.estimateId || !!identity.current.walkthroughId;
  const disabled =
    busy ||
    blocked ||
    restricted ||
    row.archived ||
    row.attachmentRequired ||
    (!!pending.current && pending.current.action !== "save");
  const summary = (
    <>
      <p className="text-sm font-semibold">
        {t("estimateExtras.quotePrice")} ·{" "}
        {t(`workspace.basis.${estimate.context.quoteBasis}`)}
      </p>
      <output
        className="block break-words text-3xl font-bold"
        aria-live="polite"
      >
        {price}
      </output>
      <div className="mt-2 text-gray-600">
        {quote ? <EstimateQuoteBreakdown quote={quote} basis={estimate.context.quoteBasis} /> : t("workspace.incomplete")}
      </div>
    </>
  );
  return (
    <div className="estimating-workspace mx-auto max-w-6xl">
      <style>{`.estimating-workspace .mobile-save{position:sticky;bottom:var(--mobile-bottom-occlusion,72px);z-index:20}.estimating-workspace:has(input:focus,textarea:focus,select:focus) .mobile-save{position:static}@media(min-width:1024px){.estimating-workspace .mobile-save{display:none}}@media(max-height:560px){.estimating-workspace .mobile-save{position:static}}`}</style>
      <PageHeader
        title={title}
        description={t("workspace.intro")}
        back={{ href: "/estimates/saved", label: t("workspace.savedWork") }}
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span className="badge bg-primary-50 text-primary-800">
          {t(
            identity.current.requestId
              ? "estimateDrafts.linked"
              : "workspace.private",
          )}
        </span>
        <span role="status" className="text-sm">
          {t(
            dirty
              ? "workspace.unsaved"
              : saved
                ? "workspace.saved"
                : "workspace.notSaved",
          )}
        </span>
        {onClose && (
          <button
            className="btn-secondary min-h-11"
            onClick={() => {
              if (!dirty || window.confirm(t("workspace.leave"))) onClose();
            }}
          >
            {t("common.close")}
          </button>
        )}
      </div>
      {(error || blocked) && (
        <section
          role={error ? "alert" : "status"}
          ref={notice}
          tabIndex={-1}
          className="mb-5 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4"
        >
          <p>
            {t(
              error ??
                (outcome?.status === "recovered"
                  ? "estimateDrafts.recovered"
                  : "estimateDrafts.conflict"),
            )}
          </p>
          <p>{t("workspace.retained")}</p>
          {error && pending.current && (
            <button
              className="btn-secondary min-h-11"
              disabled={busy}
              onClick={() => void persist(pending.current?.action ?? "save")}
            >
              {t("estimateDrafts.retry")}
            </button>
          )}
          {outcome && (
            <>
              <Link
                href={workHref(
                  "occupiedEstimateId" in outcome && outcome.occupiedEstimateId
                    ? { estimateId: outcome.occupiedEstimateId }
                    : outcome,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex min-h-11 items-center"
              >
                {t("workspace.review")}
              </Link>
              <button
                className="btn-secondary min-h-11"
                disabled={!canonical}
                onClick={() =>
                  canonical &&
                  onSaved({
                    ...outcome,
                    estimateRevision: canonical.estimateRevision,
                    walkthroughRevision: canonical.walkthroughRevision,
                    status: "saved",
                  })
                }
              >
                {t("estimateDrafts.useSaved")}
              </button>
              {canContinue && (
                <button
                  className="btn-primary min-h-11"
                  onClick={continueEditing}
                >
                  {t("estimateDrafts.continueEditing")}
                </button>
              )}
            </>
          )}
        </section>
      )}
      {row.attachmentRequired && (
        <section className="card mb-4 space-y-3">
          <p>{t("workspace.attachBeforeEditing")}</p>
          <button
            className="btn-primary min-h-11"
            disabled={busy || blocked || restricted || !attachCandidate}
            onClick={() => void persist("attach")}
          >
            {t("workspace.attachWalkthrough")}
          </button>
        </section>
      )}
      <ReportedFactReview row={row} estimate={estimate} observations={observations} disabled={!!disabled} onEstimate={changeEstimate} onObservations={value=>{changeObservations(value);setShowObservations(true)}} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-4">
          <section className="card space-y-5">
            <h2 className="text-lg font-semibold">
              {t("workspace.calculator")}
            </h2>
            <fieldset disabled={disabled} className="space-y-4 min-w-0">
              <label className="block text-sm font-medium">
                {t("workspace.serviceType")}
                <select
                  className="input-field mt-1"
                  value={estimate.context.serviceType ?? ""}
                  onChange={(e) => {
                    const serviceType = e.target
                      .value as Estimate["context"]["serviceType"];
                    enrich({
                      ...estimate,
                      context: {
                        ...estimate.context,
                        serviceType: serviceType || undefined,
                      },
                    });
                  }}
                >
                  <option value="">{t("workspace.optional")}</option>
                  {[
                    "residential",
                    "str",
                    "commercial",
                    "move_in_out",
                    "post_construction",
                    "inspection",
                    "custom",
                  ].map((type) => (
                    <option key={type} value={type}>
                      {t(`walkthroughs.types.${type}`)}
                    </option>
                  ))}
                </select>
              </label>
              <SmartEstimateFields
                calculator
                facts={row.facts}
                input={estimate.input}
                onChange={(input, reportedField) => changeEstimate({ ...estimate, input, customerFactUse: reportedField && row.reportedRequestId ? { requestId: row.reportedRequestId, fields: [...new Set([...(estimate.customerFactUse?.fields ?? []), reportedField])] } : estimate.customerFactUse })}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium">
                  {t("workspace.quoteBasis")}
                  <select
                    className="input-field mt-1"
                    value={estimate.context.quoteBasis}
                    onChange={(e) => {
                      const quoteBasis = e.target
                        .value as Estimate["context"]["quoteBasis"];
                      changeEstimate({
                        ...estimate,
                        context: { ...estimate.context, quoteBasis },
                        input: {
                          ...estimate.input,
                          cadence:
                            quoteBasis === "monthly" ? "monthly" : "one_time",
                        },
                      });
                    }}
                  >
                    {["one_time", "per_service", "monthly"].map((basis) => (
                      <option value={basis} key={basis}>
                        {t(`workspace.basis.${basis}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-medium">
                  {t("proposals.serviceFrequency")}
                  <select
                    className="input-field mt-1"
                    value={estimate.context.frequency ?? ""}
                    onChange={(e) =>
                      enrich({
                        ...estimate,
                        context: {
                          ...estimate.context,
                          frequency:
                            (e.target
                              .value as Estimate["context"]["frequency"]) ||
                            undefined,
                        },
                      })
                    }
                  >
                    <option value="">{t("workspace.optional")}</option>
                    {[
                      "one_time",
                      "weekly",
                      "biweekly",
                      "monthly",
                      "quarterly",
                      "custom",
                    ].map((frequency) => (
                      <option key={frequency} value={frequency}>
                        {t(`workspace.frequency.${frequency}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="text-xs text-gray-600">
                {t("workspace.frequencyHelp")}
              </p>
              {estimate.input.strategy === "hourly" && (
                <div className="rounded-xl bg-primary-50 p-4 space-y-3">
                  <h3 className="font-semibold">{t("workspace.laborPlan")}</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <EstimateNumber
                      label="workspace.cleaners"
                      scale={1}
                      value={cleaners}
                      onChange={(n) => setCleaners(n ?? 0)}
                    />
                    <EstimateNumber
                      label="workspace.visitMinutes"
                      scale={1}
                      value={visitMinutes}
                      onChange={(n) => setVisitMinutes(n ?? 0)}
                    />
                  </div>
                  <button
                    className="btn-secondary min-h-11"
                    onClick={() => {
                      try {
                        changeEstimate({
                          ...estimate,
                          input: {
                            ...estimate.input,
                            laborMinutes: laborMinutesFromVisit(
                              cleaners,
                              visitMinutes,
                            ),
                          },
                        });
                      } catch {
                        setError("workspace.laborInvalid");
                      }
                    }}
                  >
                    {t("workspace.useLaborPlan")}
                  </button>
                  <p className="text-xs">{t("smartEstimates.laborHelp")}</p>
                  {observations.estimatedHours !== undefined &&
                    observations.recommendedCleanerCount !== undefined && (
                      <button
                        className="btn-secondary min-h-11"
                        onClick={() => {
                          try {
                            const visit = Math.round(
                                observations.estimatedHours! * 60,
                              ),
                              count = observations.recommendedCleanerCount!;
                            changeEstimate({
                              ...estimate,
                              input: {
                                ...estimate.input,
                                laborMinutes: laborMinutesFromVisit(
                                  count,
                                  visit,
                                ),
                              },
                            });
                            setCleaners(count);
                            setVisitMinutes(visit);
                          } catch {
                            setError("workspace.laborInvalid");
                          }
                        }}
                      >
                        {t("smartEstimates.useWalkthroughLabor")}
                      </button>
                    )}
                </div>
              )}
              <details>
                <summary className="cursor-pointer min-h-11 py-3 font-medium">
                  {t("workspace.advanced")}
                </summary>
                <div className="space-y-4 pt-3">
                  <EstimateProfileSelect
                    profiles={profiles ?? []}
                    value={estimate.profileRevisionId}
                    onChange={(id) => {
                      const profile = profiles?.find(
                        (p) => p.revisionId === id,
                      );
                      if (
                        profile &&
                        !window.confirm(t("workspace.profileConfirm"))
                      )
                        return;
                      changeEstimate({
                        ...estimate,
                        profileRevisionId: profile?.revisionId,
                        input: profile
                          ? {
                              ...applyEstimateProfile(
                                estimate.input,
                                profile.defaults,
                              ),
                              cadence: estimate.input.cadence,
                            }
                          : estimate.input,
                      });
                    }}
                  />
                  <EstimateNumber
                    label="smartEstimates.fields.minimumCents"
                    scale={100}
                    value={estimate.input.minimumCents}
                    onChange={(minimumCents) =>
                      changeEstimate({
                        ...estimate,
                        input: { ...estimate.input, minimumCents },
                      })
                    }
                  />
                  <EstimatePriceAdjustment
                    value={estimate.override?.baseCents}
                    reason={estimate.override?.reason ?? ""}
                    onChange={(baseCents, reason) =>
                      changeEstimate({
                        ...estimate,
                        override:
                          baseCents === undefined
                            ? undefined
                            : { baseCents, reason },
                      })
                    }
                  />
                </div>
              </details>
            </fieldset>
          </section>
          <EstimateAddOnEditor auth={auth} value={estimate.addOnSelections ?? []} basis={estimate.context.quoteBasis} disabled={!!disabled} requested={row.requestedAddOns} onChange={addOnSelections => changeEstimate({...estimate,addOnSelections})} />
          {quote && <div className="card lg:hidden"><EstimateQuoteBreakdown quote={quote} basis={estimate.context.quoteBasis} /></div>}
          <details
            className="card"
            open={showObservations}
            onToggle={(e) => {
              if (e.currentTarget.open) setShowObservations(true);
            }}
          >
            <summary className="min-h-11 cursor-pointer font-semibold">
              {t("workspace.observations")} ·{" "}
              {observations.scopeNotes?.slice(0, 60) ||
                `${observations.rooms?.length ?? 0} ${t("walkthroughs.rooms")}`}
            </summary>
            <fieldset disabled={disabled} className="mt-4 space-y-4 min-w-0">
              <p className="text-sm text-gray-600">
                {t("workspace.observationHelp")}
              </p>
              {!!row.estimate && !row.observations && (
                <button
                  className="btn-secondary min-h-11"
                  onClick={() =>
                    changeObservations({
                      ...observations,
                      squareFootage:
                        estimate.input.areaHundredths === undefined
                          ? undefined
                          : estimate.input.areaHundredths / 100,
                      bedrooms: estimate.input.bedrooms,
                      bathrooms:
                        estimate.input.bathHalves === undefined
                          ? undefined
                          : estimate.input.bathHalves / 2,
                    })
                  }
                >
                  {t("workspace.adoptFacts")}
                </button>
              )}
              {(["squareFootage", "bedrooms", "bathrooms"] as const).map(
                (key) => (
                  <label className="block text-sm font-medium" key={key}>
                    {t(`walkthroughs.fields.${key}`)}
                    <input
                      className="input-field mt-1"
                      type="number"
                      min="0"
                      step={
                        key === "bathrooms"
                          ? ".5"
                          : key === "squareFootage"
                            ? ".01"
                            : "1"
                      }
                      value={observations[key] ?? ""}
                      onChange={(e) =>
                        changeObservations({
                          ...observations,
                          [key]:
                            e.target.value === ""
                              ? undefined
                              : Number(e.target.value),
                        })
                      }
                    />
                  </label>
                ),
              )}
              <label className="block text-sm font-medium">
                {t("workspace.workingTitle")}
                <input
                  className="input-field mt-1"
                  maxLength={200}
                  value={observations.title}
                  onChange={(e) =>
                    changeObservations({ ...observations, title: e.target.value })
                  }
                />
              </label>
              {(
                [
                  "scopeNotes",
                  "riskNotes",
                  "supplyNotes",
                  "accessNotes",
                  "staffingNotes",
                  "proposalNotes",
                ] as const
              ).map((key) => (
                <label className="block text-sm font-medium" key={key}>
                  {t(`walkthroughs.fields.${key}`)}
                  <textarea
                    className="input-field mt-1"
                    rows={2}
                    maxLength={4000}
                    value={observations[key] ?? ""}
                    onChange={(e) =>
                      changeObservations({
                        ...observations,
                        [key]: e.target.value || undefined,
                        ...(key === "scopeNotes"
                          ? { proposalReadyScopeText: undefined }
                          : {}),
                      })
                    }
                  />
                </label>
              ))}
              <div className="grid gap-3 sm:grid-cols-2">
                <EstimateNumber
                  label="walkthroughs.fields.estimatedHours"
                  scale={60}
                  value={
                    observations.estimatedHours === undefined
                      ? undefined
                      : Math.round(observations.estimatedHours * 60)
                  }
                  onChange={(n) =>
                    changeObservations({
                      ...observations,
                      estimatedHours: n === undefined ? undefined : n / 60,
                    })
                  }
                />
                <EstimateNumber
                  label="walkthroughs.fields.recommendedCleanerCount"
                  scale={1}
                  value={observations.recommendedCleanerCount}
                  onChange={(recommendedCleanerCount) =>
                    changeObservations({
                      ...observations,
                      recommendedCleanerCount,
                    })
                  }
                />
              </div>
              <label className="flex min-h-11 items-start gap-2 text-sm">
                <input
                  className="mt-1"
                  type="checkbox"
                  checked={
                    !!observations.proposalReadyScopeText &&
                    observations.proposalReadyScopeText ===
                      observations.scopeNotes?.trim()
                  }
                  disabled={!observations.scopeNotes?.trim()}
                  onChange={(e) =>
                    changeObservations({
                      ...observations,
                      proposalReadyScopeText: e.target.checked
                        ? observations.scopeNotes?.trim()
                        : undefined,
                    })
                  }
                />
                {t("walkthroughs.scopeProposalReadyConfirm")}
              </label>
              <WalkthroughIntelligenceFields
                value={observations}
                onChange={changeObservations}
                linkedProperty={!!row.propertyId}
              />
              <button
                className="btn-secondary min-h-11"
                onClick={() =>
                  changeObservations({
                    ...observations,
                    rooms: [
                      ...(observations.rooms ?? []),
                      { name: "", roomType: "" },
                    ],
                  })
                }
              >
                {t("walkthroughs.addRoom")}
              </button>
              {observations.rooms?.map((room, index) => (
                <div key={index} className="rounded-lg border p-3 space-y-3">
                  <label className="block text-sm">
                    {t("common.name")}
                    <input
                      className="input-field"
                      value={room.name}
                      onChange={(e) =>
                        changeObservations({
                          ...observations,
                          rooms: observations.rooms!.map((r, i) =>
                            i === index ? { ...r, name: e.target.value } : r,
                          ),
                        })
                      }
                    />
                  </label>
                  {(["condition", "notes"] as const).map((key) => (
                    <label key={key} className="block text-sm">
                      {t(`workspace.room.${key}`)}
                      <input
                        className="input-field"
                        value={room[key] ?? ""}
                        onChange={(e) =>
                          changeObservations({
                            ...observations,
                            rooms: observations.rooms!.map((r, i) =>
                              i === index ? { ...r, [key]: e.target.value } : r,
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                  <button
                    className="btn-secondary min-h-11"
                    onClick={() =>
                      changeObservations({
                        ...observations,
                        rooms: observations.rooms!.filter(
                          (_, i) => i !== index,
                        ),
                      })
                    }
                  >
                    {t("workspace.remove")}
                  </button>
                </div>
              ))}
              <WalkthroughPhotos
                auth={auth}
                walkthroughId={identity.current.walkthroughId}
                value={observations.privatePhotos ?? []}
                savedIds={row.observations?.privatePhotos?.map(p => p.mediaId)}
                disabled={!!disabled}
                onBusyChange={setMediaBusy}
                onChange={privatePhotos => changeObservations(current => ({ ...current, privatePhotos }))}
              />
              {!!observations.photos?.length && (<details>
                <summary className="min-h-11 cursor-pointer py-3 font-medium">
                  {t("walkthroughs.photos")} ·{" "}
                  {observations.photos?.length ?? 0}
                </summary>
                <p className="text-xs text-gray-600 mb-3">
                  {t("walkthroughPhotos.historicalHelp")}
                </p>
                {observations.photos?.map((photo, index) => (
                  <div
                    key={index}
                    className="mt-3 space-y-2 rounded-lg border p-3"
                  >
                    <label className="block text-sm">
                      {t("workspace.photoUrl")}
                      <input
                        className="input-field"
                        type="url"
                        value={photo.url}
                        onChange={(e) =>
                          changeObservations({
                            ...observations,
                            photos: observations.photos!.map((p, i) =>
                              i === index ? { ...p, url: e.target.value } : p,
                            ),
                          })
                        }
                      />
                    </label>
                    <label className="block text-sm">
                      {t("workspace.caption")}
                      <input
                        className="input-field"
                        value={photo.caption ?? ""}
                        onChange={(e) =>
                          changeObservations({
                            ...observations,
                            photos: observations.photos!.map((p, i) =>
                              i === index
                                ? { ...p, caption: e.target.value }
                                : p,
                            ),
                          })
                        }
                      />
                    </label>
                    <button
                      className="btn-secondary min-h-11"
                      onClick={() =>
                        changeObservations({
                          ...observations,
                          photos: observations.photos!.filter(
                            (_, i) => i !== index,
                          ),
                        })
                      }
                    >
                      {t("workspace.remove")}
                    </button>
                  </div>
                ))}
              </details>)}
            </fieldset>
          </details>
          <details className="card">
            <summary className="min-h-11 cursor-pointer font-semibold">
              {t("workspace.customerLocation")} ·{" "}
              {estimate.prospect?.name ||
                estimate.prospect?.address ||
                t("workspace.optional")}
            </summary>
            <fieldset disabled={disabled} className="mt-4 space-y-3">
              <label className="block text-sm">
                {t("workspace.workingTitle")}
                <input
                  className="input-field"
                  maxLength={200}
                  value={estimate.context.title ?? ""}
                  onChange={(e) =>
                    enrich({
                      ...estimate,
                      context: {
                        ...estimate.context,
                        title: e.target.value || undefined,
                      },
                    })
                  }
                />
              </label>
              <label className="block text-sm">
                {t("quickEstimate.customer")}
                <select
                  className="input-field"
                  value={estimate.clientRelationshipId ?? ""}
                  onChange={(e) =>
                    enrich({
                      ...estimate,
                      clientRelationshipId:
                        (e.target.value as Id<"clientRelationships">) ||
                        undefined,
                      propertyId: undefined,
                    })
                  }
                >
                  <option value="">{t("quickEstimate.prospect")}</option>
                  {customers?.map((c) => (
                    <option value={c._id} key={c._id}>
                      {c.displayName}
                    </option>
                  ))}
                </select>
              </label>
              {canManageClients && (
                <label className="block text-sm">
                  {t("properties.title")}
                  <select
                    className="input-field"
                    value={estimate.propertyId ?? ""}
                    onChange={(e) =>
                      enrich({
                        ...estimate,
                        propertyId:
                          (e.target.value as Id<"properties">) || undefined,
                      })
                    }
                  >
                    <option value="">{t("workspace.observedAddress")}</option>
                    {properties
                      ?.filter(
                        (p) =>
                          !p.clientRelationshipId ||
                          p.clientRelationshipId ===
                            estimate.clientRelationshipId,
                      )
                      .map((p) => (
                        <option value={p._id} key={p._id}>
                          {p.name} · {p.address}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label className="block text-sm">
                {t("quickEstimate.locationType")}
                <select
                  className="input-field"
                  value={estimate.prospect?.leadType ?? "residential"}
                  onChange={(e) =>
                    enrich({
                      ...estimate,
                      prospect: {
                        ...estimate.prospect,
                        leadType: e.target.value as
                          | "residential"
                          | "str_airbnb"
                          | "commercial",
                      },
                    })
                  }
                >
                  {(["residential", "str_airbnb", "commercial"] as const).map(
                    (type) => (
                      <option value={type} key={type}>
                        {t(`leadTypes.${type}`)}
                      </option>
                    ),
                  )}
                </select>
              </label>
              {(["name", "email", "address"] as const).map((key) => (
                <label key={key} className="block text-sm">
                  {t(`workspace.prospect.${key}`)}
                  <input
                    className="input-field"
                    maxLength={key === "address" ? 500 : 200}
                    value={estimate.prospect?.[key] ?? ""}
                    onChange={(e) =>
                      enrich({
                        ...estimate,
                        prospect: {
                          ...estimate.prospect,
                          [key]: e.target.value || undefined,
                        },
                      })
                    }
                  />
                </label>
              ))}
              {canManageClients && (
                <div className="flex flex-wrap gap-3">
                  <Link
                    className="underline min-h-11 inline-flex items-center"
                    target="_blank"
                    rel="noopener noreferrer"
                    href={creationLinks.client}
                  >
                    {t("workspace.createClient")}
                  </Link>
                  <Link
                    className="underline min-h-11 inline-flex items-center"
                    target="_blank"
                    rel="noopener noreferrer"
                    href={creationLinks.property}
                  >
                    {t("workspace.createProperty")}
                  </Link>
                </div>
              )}
              <p className="text-xs text-gray-600">
                {t("workspace.creationHelp")}
              </p>
              {canManageClients &&
                row.propertyBaseline &&
                propertyCorrection && (
                  <details>
                    <summary className="min-h-11 cursor-pointer py-3 font-medium">
                      {t("workspace.correctProperty")}
                    </summary>
                    <p className="text-xs">
                      {t("workspace.correctPropertyHelp")}
                    </p>
                    <label>
                      {t("workspace.prospect.address")}
                      <input
                        className="input-field"
                        value={propertyCorrection.address}
                        onChange={(e) =>
                          setPropertyCorrection({
                            ...propertyCorrection,
                            address: e.target.value,
                          })
                        }
                      />
                    </label>
                    {(["squareFootage", "baths"] as const).map((key) => (
                      <label className="block" key={key}>
                        {t(
                          key === "baths"
                            ? "properties.baths"
                            : "properties.squareFootage",
                        )}
                        <input
                          className="input-field"
                          type="number"
                          min="0"
                          step={key === "baths" ? ".5" : ".01"}
                          value={propertyCorrection[key] ?? ""}
                          onChange={(e) =>
                            setPropertyCorrection({
                              ...propertyCorrection,
                              [key]:
                                e.target.value === ""
                                  ? undefined
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </label>
                    ))}
                    <button
                      type="button"
                      className="btn-secondary min-h-11"
                      disabled={busy || blocked || restricted}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await correctProperty({
                            ...auth,
                            ...identity.current,
                            expected: row.propertyBaseline!,
                            values: propertyCorrection,
                          });
                          setError(undefined);
                        } catch {
                          setError("workspace.propertyConflict");
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {t("workspace.correctProperty")}
                    </button>
                  </details>
                )}
            </fieldset>
          </details>
          {saved && (
            <section className="card space-y-3">
              <h2 className="font-semibold">{t("workspace.next")}</h2>
              <Link
                className="btn-secondary min-h-11 inline-flex items-center"
                href={workHref(identity.current)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("workspace.review")}
              </Link>
              {(!identity.current.requestId ||
                (!!identity.current.estimateId &&
                  !identity.current.walkthroughId)) && (
                <button
                  className="btn-secondary min-h-11"
                  disabled={dirty || busy || blocked || row.archived}
                  onClick={() => setLinking(!linking)}
                >
                  {t(
                    identity.current.requestId
                      ? "workspace.attachWalkthrough"
                      : "workspace.linkRequest",
                  )}
                </button>
              )}
              {identity.current.requestId && (
                <Link
                  className="btn-secondary min-h-11 inline-flex items-center"
                  href={`/requests/${identity.current.requestId}`}
                >
                  {t("workspace.requestAndAppointment")}
                </Link>
              )}
              <button
                className="btn-secondary min-h-11"
                disabled={busy || blocked || dirty}
                onClick={() => void persist("archive")}
              >
                {t(row.archived ? "workspace.restore" : "workspace.archive")}
              </button>
              {linking && (
                <div className="space-y-3 border-t pt-3">
                  {!identity.current.requestId && (
                    <>
                      <p className="text-sm">{t("workspace.linkHelp")}</p>
                      <label className="block">
                        {t("workspace.request")}
                        <select
                          className="input-field"
                          value={request}
                          onChange={(e) => setRequest(e.target.value)}
                        >
                          <option value="new">
                            {t("estimateDrafts.newRequest")}
                          </option>
                          {requests.results
                            .filter((r) => !r.archived)
                            .map((r) => (
                              <option value={r.id} key={r.id}>
                                {r.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      {requests.status === "CanLoadMore" && (
                        <button
                          className="btn-secondary min-h-11"
                          onClick={() => requests.loadMore(25)}
                        >
                          {t("estimateDrafts.more")}
                        </button>
                      )}
                      <button
                        className="btn-primary min-h-11"
                        disabled={busy || dirty || blocked}
                        onClick={() => void persist("associate")}
                      >
                        {t("workspace.linkRequest")}
                      </button>
                    </>
                  )}
                  {!identity.current.walkthroughId &&
                    !!identity.current.estimateId && (
                      <>
                        <label className="block">
                          {t("workspace.attachWalkthrough")}
                          <select
                            className="input-field"
                            value={attachId}
                            onChange={(e) => setAttachId(e.target.value)}
                          >
                            <option value="">{t("workspace.optional")}</option>
                            {walkthroughs.results.map((w) => (
                              <option
                                value={w.walkthroughId}
                                key={w.walkthroughId}
                              >
                                {w.title}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          className="btn-secondary min-h-11"
                          disabled={!attachCandidate || busy || dirty}
                          onClick={() => void persist("attach")}
                        >
                          {t("workspace.attachWalkthrough")}
                        </button>
                      </>
                    )}
                </div>
              )}
              {identity.current.requestId && identity.current.estimateId && (
                <EstimateHandoffActions
                  auth={auth}
                  estimateId={identity.current.estimateId}
                  requestId={identity.current.requestId}
                  dirty={dirty || blocked || proposalDirty}
                  onApplied={onApplied}
                  perService={estimate.context.quoteBasis === "per_service" || !!estimate.addOnSelections?.some(s=>s.chargeBasis === "per_service")}
                  quoteReady={!!quote?.baseComplete && !quote.unresolvedCount}
                  onAdopt={(id,line)=>{const current=estimate.addOnSelections??[];changeEstimate({...estimate,addOnSelections:line?current.map(s=>s.line.lineItemId===id?{...s,line:{...line,lineItemId:id},chargeBasis:line.billingCadence,firstService:line.billingCadence==="one_time"?s.firstService:undefined}:s):current.filter(s=>s.line.lineItemId!==id)});}}
                />
              )}
            </section>
          )}
        </div>
        <aside className="card hidden space-y-3 lg:sticky lg:top-4 lg:block">
          {summary}
          <button
            className="btn-primary min-h-11 w-full"
            disabled={disabled || mediaBusy || (!dirty && saved)}
            onClick={() => void persist("save")}
          >
            {t(busy ? "common.saving" : "workspace.save")}
          </button>
          {preview.error && (
            <p className="text-sm" role="status">
              {t(
                preview.error === "inputsMissing"
                  ? "workspace.incomplete"
                  : `smartEstimates.${preview.error}`,
              )}
            </p>
          )}
        </aside>
      </div>
      <section
        aria-label={t("workspace.priceAndSave")}
        className={`mobile-save mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary-200 bg-white p-4 shadow-lg ${keyboard ? "!static" : ""}`}
      >
        <div className="min-w-0 flex-1">
          <p className="text-xs">
            {t("estimateExtras.quotePrice")} ·{" "}
            {t(`workspace.basis.${estimate.context.quoteBasis}`)}
          </p>
          <output className="text-xl font-bold">{price}</output>
        </div>
        <button
          className="btn-primary min-h-11"
          disabled={disabled || mediaBusy || (!dirty && saved)}
          onClick={() => void persist("save")}
        >
          {t(busy ? "common.saving" : "workspace.save")}
        </button>
        <p className="w-full text-xs text-gray-600">
          {quote?.unresolvedCount ? t("estimateExtras.provisional") : t("estimateExtras.periodHelp")}
        </p>
      </section>
    </div>
  );
}
