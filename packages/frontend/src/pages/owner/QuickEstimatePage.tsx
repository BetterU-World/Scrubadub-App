import { EstimatingWorkspace } from "@/components/owner/EstimatingWorkspace";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useTranslation } from "react-i18next";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api } from "../../../../../convex/_generated/api";
import type { EstimateInput } from "../../../../../convex/lib/smartEstimatePricing";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { PageHeader } from "@/components/ui/PageHeader";
import { SmartEstimateFields } from "@/components/owner/SmartEstimateFields";
import { EstimatePriceAdjustment, EstimateProfileSelect, applyEstimateProfile, estimatePreview, type EstimateProfile } from "@/components/owner/EstimateControls";
import type { EstimateAuth } from "@/components/owner/SmartEstimateBuilder";

type SaveArgs = FunctionArgs<typeof api.mutations.smartEstimates.saveQuick>;
type Saved = FunctionReturnType<typeof api.mutations.smartEstimates.saveQuick>;

export function QuickEstimatePage() { return <EstimatingWorkspace />; }

function LegacyQuickEstimatePage() {
  const { user, sessionToken } = useAuth();
  const { restricted } = useWorkspaceRestriction();
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  const auth = user && sessionToken ? { userId: user._id, sessionToken } : null;
  const allowed = useQuery(api.queries.smartEstimatePreview.quickAccess, auth ?? "skip");
  const profiles = useQuery(api.queries.smartEstimatePreview.profiles, allowed && !restricted && auth ? auth : "skip");
  const save = useMutation(api.mutations.smartEstimates.saveQuick);
  const savePrivate = useMutation(api.mutations.smartEstimates.createPrivate);
  if (!auth || allowed === undefined) return <PageLoader />;
  if (!allowed || restricted) return <section className="card" role="status">
    <h1 className="text-xl font-semibold">{t("quickEstimate.unavailable")}</h1>
    <p className="my-3">{t("quickEstimate.unavailableHelp")}</p>
    <Link href="/" className="btn-secondary inline-flex min-h-11 items-center">{t("quickEstimate.back")}</Link>
  </section>;
  return <QuickEstimateForm key={auth.userId} auth={auth} profiles={profiles ?? []}
    profilesLoading={profiles === undefined} save={save} onSaved={result => navigate(`/requests/${result.requestId}?estimate=1`)}
    savePrivate={savePrivate} onPrivateSaved={id => navigate(`/estimates/saved/${id}`)} />;
}

/** Transient state only; Phase 01B can change persistence without replacing these controls. */
export function QuickEstimateForm({ auth, profiles, profilesLoading = false, save, onSaved, savePrivate, onPrivateSaved }: {
  auth: EstimateAuth; profiles: EstimateProfile[]; profilesLoading?: boolean;
  save: (args: SaveArgs) => Promise<Saved>; onSaved: (result: Saved) => void;
  savePrivate?: (args: FunctionArgs<typeof api.mutations.smartEstimates.createPrivate>) => Promise<FunctionReturnType<typeof api.mutations.smartEstimates.createPrivate>>;
  onPrivateSaved?: (id: Id<"smartEstimates">) => void;
}) {
  const { t, i18n } = useTranslation();
  const [input, setInput] = useState<EstimateInput>({ strategy: "flat", cadence: "one_time" });
  const [overrideCents, setOverrideCents] = useState<number>();
  const [reason, setReason] = useState("");
  const [profileRevisionId, setProfileRevisionId] = useState<Id<"smartPricingProfileRevisions">>();
  const [intake, setIntake] = useState(false);
  const [customer, setCustomer] = useState("prospect");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [leadType, setLeadType] = useState<SaveArgs["leadType"]>("residential");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [recovery, setRecovery] = useState<Saved>();
  const saving = useRef(false);
  const saveKey = useRef<string>();
  const privateKey = useRef<string>();
  const [privateRecovery, setPrivateRecovery] = useState<Id<"smartEstimates">>();
  const intakeHeading = useRef<HTMLHeadingElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const errorRegion = useRef<HTMLParagraphElement>(null);
  const recoveryRegion = useRef<HTMLElement>(null);
  const customers = useQuery(api.queries.clientRelationships.listForSelect, intake ? auth : "skip");
  const override = overrideCents === undefined ? undefined : { baseCents: overrideCents, reason: reason || undefined };
  const preview = estimatePreview(input, [], override);
  const money = (value: number) => new Intl.NumberFormat(i18n.language, { style: "currency", currency: "USD" }).format(value / 100);
  useEffect(() => { if (intake) intakeHeading.current?.focus(); }, [intake]);
  useEffect(() => { if (error) errorRegion.current?.focus(); }, [error]);
  useEffect(() => { if (recovery) recoveryRegion.current?.focus(); }, [recovery]);
  useEffect(() => { if (privateRecovery) recoveryRegion.current?.focus(); }, [privateRecovery]);

  async function persistPrivate() {
    if (!savePrivate || saving.current || recovery || privateRecovery || saveKey.current) return;
    saving.current = true; setBusy(true); setError(undefined);
    privateKey.current ??= crypto.randomUUID();
    try {
      const result = await savePrivate({ ...auth, input, override, profileRevisionId, operationKey: privateKey.current,
        prospect: { name: name || undefined, email: email || undefined, address: address || undefined, leadType } });
      if (result.status === "saved") onPrivateSaved?.(result.id);
      else setPrivateRecovery(result.id);
    } catch { setError("estimateDrafts.failed"); }
    finally { saving.current = false; setBusy(false); }
  }

  function cancelIntake() {
    setIntake(false); setError(undefined);
    requestAnimationFrame(() => saveButton.current?.focus());
  }
  async function persist(event: FormEvent) {
    event.preventDefault();
    if (saving.current || recovery || privateKey.current || !preview.calculation) return;
    saving.current = true; setBusy(true); setError(undefined);
    try {
      saveKey.current ??= crypto.randomUUID();
      const result = await save({ ...auth, input, override, profileRevisionId, idempotencyKey: saveKey.current,
        leadType, address: address.trim() || undefined,
        customer: customer === "prospect" ? { kind: "prospect", name, email }
          : { kind: "existing", relationshipId: customer as Id<"clientRelationships"> },
      });
      if (result.recovered) setRecovery(result);
      else onSaved(result);
    } catch (cause) {
      const code = cause instanceof ConvexError && typeof cause.data === "string" ? cause.data : "";
      const supported = ["contactRequired", "customerUnavailable", "locationPermission", "locationUnavailable", "locationTypeMismatch", "addressTooLong", "resumeRequired", "invalidSaveKey"];
      setError(supported.some(key => code === `quickEstimate.${key}`) ? code : "quickEstimate.saveFailed");
    } finally { saving.current = false; setBusy(false); }
  }
  return <div className="mx-auto min-w-0 max-w-3xl">
    <PageHeader title={t("quickEstimate.title")} description={t("quickEstimate.intro")}
      back={{ href: "/requests", label: t("navigation.backToRequests") }} />
    {savePrivate && <Link href="/estimates/saved" className="mb-4 inline-flex min-h-11 items-center underline">{t("estimateDrafts.title")}</Link>}
    {privateRecovery && <section ref={recoveryRegion} tabIndex={-1} role="status" className="mb-5 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <h2 className="font-semibold">{t("estimateDrafts.recovered")}</h2><p>{t("estimateDrafts.retained")}</p>
      <Link href={`/estimates/saved/${privateRecovery}`} target="_blank" rel="noopener noreferrer" className="btn-secondary inline-flex min-h-11 items-center">{t("estimateDrafts.review")}</Link>
    </section>}
    {recovery && <section ref={recoveryRegion} tabIndex={-1} role="status" aria-labelledby="quick-estimate-recovery"
      className="mb-5 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      <h2 id="quick-estimate-recovery" className="font-semibold">{t("quickEstimate.recoveredTitle")}</h2>
      <p className="text-sm">{t("quickEstimate.recoveredHelp")}</p>
      <Link href={`/requests/${recovery.requestId}?estimate=1`} target="_blank" rel="noopener noreferrer"
        className="btn-primary inline-flex min-h-11 items-center justify-center whitespace-normal text-center">
        {t("quickEstimate.reviewRecovered")}
      </Link>
    </section>}
    <div className="card min-w-0 space-y-5">
      <fieldset disabled={busy} className="min-w-0 space-y-5">
        <SmartEstimateFields input={input} onChange={setInput} />
        <details><summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">{t("quickEstimate.savedRates")}</summary>
          {profilesLoading ? <p role="status">{t("smartEstimates.loading")}</p> : <EstimateProfileSelect profiles={profiles} value={profileRevisionId}
            onChange={id => {
              const profile = profiles.find(item => item.revisionId === id);
              setProfileRevisionId(profile?.revisionId);
              if (profile) setInput(previous => applyEstimateProfile(previous, profile.defaults));
            }} />}
        </details>
        <details><summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">{t("quickEstimate.adjustPrice")}</summary>
          <EstimatePriceAdjustment value={overrideCents} reason={reason} onChange={(value, text) => { setOverrideCents(value); setReason(text); }} />
        </details>
      </fieldset>
      <section aria-label={t("quickEstimate.total")} className="rounded-xl bg-primary-50 p-4">
        <p className="text-sm font-medium">{t("quickEstimate.total")} · {t(input.cadence === "monthly" ? "smartEstimates.monthly" : "smartEstimates.oneTime")}</p>
        <output className="my-2 block break-words text-3xl font-bold" aria-live="polite" aria-atomic="true">
          {preview.calculation ? money(preview.calculation.approvedBaseCents) : "—"}
        </output>
        {preview.calculation && override && <p className="text-sm">{t("smartEstimates.recommended")}: {money(preview.calculation.recommendedBaseCents)}</p>}
        <p className="text-sm">{t("quickEstimate.addOnsNotIncluded")}</p>
        {preview.error && <p role="status" className="mt-3 text-sm text-amber-900">{t(`smartEstimates.${preview.error}`)}</p>}
      </section>
      {savePrivate && !recovery && !privateRecovery && <div className="space-y-2">
        <button type="button" className="btn-primary min-h-11 w-full sm:w-auto" disabled={busy || !!saveKey.current} onClick={() => void persistPrivate()}>{t("estimateDrafts.save")}</button>
        <p className="text-sm text-gray-600">{t("estimateDrafts.saveHelp")}</p>
        {error && !intake && <p ref={errorRegion} tabIndex={-1} role="alert" className="text-sm text-red-800">{t(error)}</p>}
      </div>}
      {!intake ? <div className="space-y-2">
        <button ref={saveButton} type="button" disabled={!preview.calculation || busy || !!privateKey.current} className="btn-primary min-h-11 w-full sm:w-auto" onClick={() => setIntake(true)}>{t("quickEstimate.save")}</button>
        <p className="text-xs text-gray-600">{t("quickEstimate.unsaved")}</p>
      </div> : <form onSubmit={persist} className="space-y-4 border-t pt-5" aria-labelledby="quick-estimate-customer">
        <h2 ref={intakeHeading} id="quick-estimate-customer" tabIndex={-1} className="text-lg font-semibold">{t(recovery ? "quickEstimate.unsavedReference" : "quickEstimate.saveHeading")}</h2>
        {!recovery && <p className="text-sm text-gray-600">{t("quickEstimate.saveHelp")}</p>}
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <label className="block text-sm font-medium">{t("quickEstimate.customer")}
            <select className="input-field mt-1" value={customer} onChange={e => setCustomer(e.target.value)}>
              <option value="prospect">{t("quickEstimate.prospect")}</option>
              {customers?.map(item => <option key={item._id} value={item._id} disabled={!item.email?.trim()}>{item.displayName}{item.email?.trim() ? ` · ${item.email}` : ` · ${t("quickEstimate.emailMissing")}`}</option>)}
            </select>
          </label>
          {customers === undefined && <p role="status" className="text-sm">{t("smartEstimates.loading")}</p>}
          {customers?.some(item => !item.email?.trim()) && <p className="text-sm text-gray-600">{t("quickEstimate.emailMissingHelp")}</p>}
          {customer === "prospect" && <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">{t("quickEstimate.name")}
              <input className="input-field mt-1" autoComplete="name" value={name} onChange={e => setName(e.target.value)} required maxLength={200} pattern=".*\S.*" />
            </label>
            <label className="block text-sm font-medium">{t("quickEstimate.email")}
              <input className="input-field mt-1" type="email" inputMode="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={200} />
            </label>
          </div>}
          <label className="block text-sm font-medium">{t("quickEstimate.locationType")}
            <select className="input-field mt-1" value={leadType} onChange={e => setLeadType(e.target.value as SaveArgs["leadType"])}>
              {(["residential", "str_airbnb", "commercial"] as const).map(type => <option key={type} value={type}>{t(`leadTypes.${type}`)}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">{t("quickEstimate.address")}
            <input className="input-field mt-1" value={address} onChange={e => setAddress(e.target.value)} autoComplete="street-address" maxLength={500} />
          </label>
        </fieldset>
        {error && <p ref={errorRegion} tabIndex={-1} role="alert" className="text-sm text-red-800">{t(error)}</p>}
        {!recovery && !privateRecovery && <div className="flex flex-col gap-3 sm:flex-row">
          <button type="submit" className="btn-primary min-h-11" disabled={busy || !preview.calculation}>{t(busy ? "common.saving" : "quickEstimate.confirmSave")}</button>
          <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={cancelIntake}>{t("common.cancel")}</button>
        </div>}
      </form>}
    </div>
  </div>;
}
