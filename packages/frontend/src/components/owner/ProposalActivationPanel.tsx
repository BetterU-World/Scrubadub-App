import { FinancialContractSummary } from "./ProposalBillingIntention";
import { RecurringFinancialPanel } from "./RecurringFinancialPanel";
import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { FunctionArgs } from "convex/server";
import { ServiceAgreementCard } from "./ServiceAgreementCard";

export function ProposalActivationPanel({ auth, proposalId, restricted = false }: {
  auth: { userId: Id<"users">; sessionToken: string }; proposalId: Id<"proposals">; restricted?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const plan = useQuery(api.proposalActivation.plan, { ...auth, proposalId });
  const commit = useMutation(api.proposalActivation.commit);
  const [intent, setIntent] = useState<"one_time" | "commercial" | "agreement" | "recurring">();
  const [scheduleId, setScheduleId] = useState(""), [accountId, setAccountId] = useState("");
  const [property, setProperty] = useState(""), [date, setDate] = useState(""), [time, setTime] = useState("09:00"), [duration, setDuration] = useState("60");
  const [jobType, setJobType] = useState<FunctionArgs<typeof api.proposalActivation.commit>["jobType"]>();
  const [createProperty, setCreateProperty] = useState(false), [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pending = useRef<FunctionArgs<typeof api.proposalActivation.commit>>();
  const inFlight = useRef(false);
  if (plan === undefined) return <p role="status">{t("common.loading")}</p>;
  if (!plan) return <section className="card"><p role="status">{t("proposalActivation.errors.reviewRequired")}</p></section>;
  const action = plan.actions.find(a => a.intent === intent);
  const chosenProperty = property || (plan.properties.length === 1 ? plan.properties[0].id : "");
  const chosenJobType = jobType || plan.jobTypes[0];
  const reviewKey = JSON.stringify([plan.digest, intent, chosenProperty, chosenJobType, createProperty, date, time, duration, scheduleId, accountId]);
  const confirmed = confirmation === reviewKey;
  const needsExistingSchedule = intent === "recurring" && !!plan.recurringSchedules?.length;
  const missingSchedule = needsExistingSchedule ? !scheduleId : (intent === "one_time" || intent === "recurring" && !scheduleId) && ((!chosenProperty && !createProperty) || !date || !time || !Number.isInteger(Number(duration)) || Number(duration) < 30 || Number(duration) > 1440 || intent === "recurring" && !!plan.recurringAccounts?.length && !accountId);
  const disabled = busy || restricted || !action?.allowed || !!action.result || (!pending.current && (!confirmed || !!missingSchedule));
  const money = new Intl.NumberFormat(i18n.language, { style: "currency", currency: "USD" }).format(plan.amountCents / 100);
  const hasAgreement = plan.actions.some(a => a.result?.agreementId);
  async function activate() {
    if (disabled || inFlight.current || !intent) return;
    pending.current ??= { ...auth, proposalId, intent,
      ...(intent === "recurring" ? { scheduleId: scheduleId ? scheduleId as any : undefined, createSchedule: !scheduleId, commercialAccountId: accountId ? accountId as Id<"commercialAccounts"> : undefined, propertyId: chosenProperty as Id<"properties">, scheduledDate: date, startTime: time, durationMinutes: Number(duration) } : {}), expectedDigest: plan!.digest, confirmed: true,
      ...(intent === "one_time" ? { propertyId: createProperty ? undefined : chosenProperty as Id<"properties">, createProperty,
        scheduledDate: date, startTime: time, durationMinutes: Number(duration), jobType: chosenJobType } : {}) };
    inFlight.current = true; setBusy(true); setError("");
    try { await commit(pending.current); pending.current = undefined; setConfirmation(""); }
    catch (e: any) {
      const key = typeof e?.data === "string" && e.data.startsWith("proposalActivation.errors.") ? e.data : "";
      if (key) { pending.current = undefined; setConfirmation(""); }
      setError(t(key || "proposalActivation.errors.uncertain"));
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <section className="card min-w-0 space-y-4 break-words" aria-labelledby="proposal-activation-title">
    <h2 id="proposal-activation-title" className="font-semibold">{t("proposalActivation.title")}</h2>
    <p>{t("proposalActivation.inherited")}</p>
    <dl className="space-y-2"><div><dt className="font-medium">{t("proposalWorkspace.customer")}</dt><dd>{plan.customerName}</dd></div>
      <div><dt className="font-medium">{t("common.address")}</dt><dd>{plan.address}</dd></div>
      <div><dt className="font-medium">{t("proposals.scopeOfWork")}</dt><dd className="whitespace-pre-wrap">{plan.publicScope}</dd></div>
      <div><dt className="font-medium">{t("proposalActivation.billing")}</dt><dd>{plan.basis === "per_service" ? t("recurringBilling.per_service") : t(`proposalActivation.basis.${plan.basis}`, { amount: money })}</dd></div></dl>
    {plan.financialContract && <FinancialContractSummary contract={plan.financialContract} />}
    {plan.basis === "one_time" && <p>{t("proposalActivation.serviceBilling")}</p>}
    {plan.basis === "fixed_monthly" && <p>{t("proposalActivation.monthlyBilling")}</p>}
    <p className="text-sm text-gray-600">{t("proposalActivation.noSideEffects")}</p>
    <div className="space-y-3">{plan.actions.map(a => <div key={a.intent}>
      {a.result ? <div className="space-y-2"><p role="status">{t("proposalActivation.completed")}</p>
        {a.result.recurringContextId && <><p>{t("recurringOperations.activated")}</p><RecurringFinancialPanel auth={auth} contextId={a.result.recurringContextId} /></>}
        {a.result.jobId && <Link className="btn-primary inline-flex min-h-11 items-center" href={`/jobs/${a.result.jobId}`}>{t("proposalActivation.openJob")}</Link>}
        {a.result.accountId && <Link className="btn-primary inline-flex min-h-11 items-center" href={`/commercial-accounts/${a.result.accountId}`}>{t("proposalActivation.openAccount")}</Link>}
        {a.result.agreementId && <a className="btn-secondary inline-flex min-h-11 items-center" href="#activation-agreement">{t("proposalActivation.openAgreement")}</a>}
      </div> : <><button className="btn-secondary min-h-11 whitespace-normal" disabled={!a.allowed || restricted || busy || !!pending.current}
        onClick={() => { setIntent(a.intent); setConfirmation(""); setError(""); }}>{t(a.intent === "recurring" ? "recurringOperations.activate" : `proposalActivation.actions.${a.intent}`)}</button>
        {a.reason && <p className="mt-1 text-sm" role="status">{t(["propertyRequired", "billingTimezone", "inventoryReview", "accountRequired", "historyReview"].includes(a.reason) ? `recurringOperations.blockers.${a.reason}` : `proposalActivation.errors.${a.reason}`)}</p>}</>}
    </div>)}</div>
    {action && !action.result && <div className="space-y-3 rounded-lg border p-3">
      <h3 className="font-medium">{t("proposalActivation.review")}</h3>
      <fieldset disabled={busy || !!pending.current} className="min-w-0 space-y-3">
        {intent === "recurring" && <><label className="block">{t("recurringOperations.schedule")}<select className="input-field min-h-11 w-full" value={scheduleId} onChange={e => setScheduleId(e.target.value)}><option value="">{t(needsExistingSchedule ? "common.select" : "recurringOperations.createSchedule")}</option>{plan.recurringSchedules?.map(s => <option value={s.id} key={s.id}>{s.title} · {s.startDate} {s.startTime} · {s.durationMinutes} {t("proposalActivation.minutes")}</option>)}</select></label>
          {!!plan.recurringAccounts?.length && !scheduleId && <label className="block">{t("recurringOperations.account")}<select className="input-field min-h-11 w-full" value={accountId} onChange={e => setAccountId(e.target.value)}><option value="">{t("common.select")}</option>{plan.recurringAccounts.map(a => <option value={a.id} key={a.id}>{a.title}</option>)}</select></label>}
          {scheduleId && <p>{t("recurringOperations.associate")}</p>}</>}
        {(intent === "one_time" || intent === "recurring" && !scheduleId && !needsExistingSchedule) && <>
          {intent === "one_time" && <label className="block">{t("proposalActivation.jobType")}<select className="input-field w-full min-h-11" value={chosenJobType} onChange={e => setJobType(plan.jobTypes.find(type => type === e.target.value))}>{plan.jobTypes.map(type => <option key={type} value={type}>{t(`jobTypes.${type}`)}</option>)}</select></label>}
          <label className="block">{t("proposalActivation.property")}<select className="input-field w-full min-h-11" value={chosenProperty} disabled={createProperty}
            onChange={e => setProperty(e.target.value)}><option value="">{t("common.select")}</option>{plan.properties.map(p => <option value={p.id} key={p.id}>{p.name} · {p.address}</option>)}</select></label>
          {plan.canCreateProperty && <label className="flex min-h-11 items-start gap-2"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" checked={createProperty} onChange={e => setCreateProperty(e.target.checked)} />{t("proposalActivation.createProperty")}</label>}
          <div className="grid min-w-0 gap-3 sm:grid-cols-2"><label className="block min-w-0">{t("proposalActivation.date")}<input className="input-field min-h-11 w-full min-w-0" type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
            <label className="block min-w-0">{t("proposalActivation.time")}<input className="input-field min-h-11 w-full min-w-0" type="time" value={time} onChange={e => setTime(e.target.value)} /></label></div>
          <label className="block">{t("proposalActivation.duration")}<input className="input-field min-h-11 w-full" type="number" min={30} max={1440} step={1} value={duration} onChange={e => setDuration(e.target.value)} /></label>
          <p>{plan.timezone} · {date} {time} · {duration} {t("proposalActivation.minutes")}</p>
        </>}
        <p>{t(intent === "recurring" ? "recurringOperations.creates" : `proposalActivation.creates.${intent}`)}{intent === "one_time" && createProperty && ` ${t("proposalActivation.creates.property")}`}</p>
        {missingSchedule && <p role="status">{t("proposalActivation.errors.schedule")}</p>}
        <label className="flex min-h-11 items-start gap-2"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" checked={confirmed} onChange={e => setConfirmation(e.target.checked ? reviewKey : "")} />{t("proposalActivation.confirm")}</label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {!confirmed && !pending.current && <p role="status">{t("proposalActivation.errors.confirmation")}</p>}
      <button className="btn-primary min-h-11 w-full whitespace-normal sm:w-auto" disabled={disabled} onClick={() => void activate()}>{t(pending.current ? "estimateDrafts.retry" : "proposalActivation.activate")}</button>
    </div>}
    {hasAgreement && <div id="activation-agreement" className="scroll-mt-28"><ServiceAgreementCard proposalId={proposalId} canCreate={false} hideWhenMissing /></div>}
  </section>;
}
