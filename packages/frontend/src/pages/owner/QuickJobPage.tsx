import { QuickClientSection, emptyClient, quickClientInput } from "@/components/owner/QuickClientSection";
import { AssignmentControls } from "@/components/AssignmentControls";
import { assignmentPayload } from "@/lib/jobAssignment";
import { FormEvent, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { OwnerGuideLink } from "@/components/owner/OwnerGuideLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { useFeedback } from "@/components/ui/FeedbackProvider";
import { JobCreationModeSelector } from "@/components/owner/JobCreationModeSelector";

const jobTypes = ["standard", "deep_clean", "turnover", "move_in_out", "post_construction", "maintenance"] as const;

export function QuickJobPage() {
  const { user, sessionToken } = useAuth();
  const { t } = useTranslation();
  const feedback = useFeedback();
  const [, navigate] = useLocation();
  const canManage = user?.role === "owner" || user?.canManageClients === true;
  const canAssign = user?.role === "owner" || user?.canAssignCleaners === true;
  const properties = useQuery(api.queries.properties.list, user?.companyId ? { companyId: user.companyId, userId: user._id, sessionToken } : "skip");
  const assignees = useQuery(api.queries.employees.getJobAssignees, user?.companyId && canAssign ? { companyId: user.companyId, userId: user._id, sessionToken } : "skip");
  const maintenanceWorkers = useQuery(api.queries.employees.getMaintenanceWorkers, user?.companyId && canAssign ? { companyId: user.companyId, userId: user._id, sessionToken } : "skip");
  const teams = useQuery(api.queries.teams.listActiveForAssignment, user?.companyId && canAssign ? { companyId: user.companyId, userId: user._id, sessionToken } : "skip");
  const create = useMutation(api.mutations.jobs.createQuick);
  const [addingLocation, setAddingLocation] = useState(false);
  const empty = properties !== undefined && !properties.some(p => p.active);
  const newLocation = canManage && (addingLocation || empty);
  const [selfAssign, setSelfAssign] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    page.current?.scrollIntoView?.({ block: "start" });
  }, []);
  const saving = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [propertyId, setPropertyId] = useState("");
  const [address, setAddress] = useState("");
  const [name, setName] = useState("");
  const [propertyType, setPropertyType] = useState<"residential" | "commercial" | "vacation_rental" | "office">("residential");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [updateContact, setUpdateContact] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [duration, setDuration] = useState(120);
  const [type, setType] = useState<typeof jobTypes[number]>("standard");
  const [workerIds, setWorkerIds] = useState<string[]>([]);
  const [teamId, setTeamId] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const matching = (properties ?? []).filter(p => p.active && `${p.name} ${p.address} ${p.contactName ?? ""}`.toLowerCase().includes(search.toLowerCase()));

  const selected = properties?.find(p => p.active && p._id === propertyId);
  const [clientDraft, setClientDraft] = useState(emptyClient);
  const linked = newLocation ? null : selected?.clientRelationship ?? null;
  const locationKey = newLocation ? "new" : propertyId + ":" + (selected?.clientRelationshipId ?? "");
  const staleClient = (clientDraft.locationKey && clientDraft.locationKey !== locationKey) ||
    (clientDraft.amount && linked && linked.status !== "active");
  const canSelfAssign = user?.role === "owner" && type !== "maintenance";

  function fillContact(property?: typeof selected) {
    setContactName(property?.contactName ?? "");
    setContactPhone(property?.contactPhone ?? "");
    setContactEmail(property?.contactEmail ?? "");
    setUpdateContact(false);
  }

  function switchLocation(createNew: boolean) {
    if (createNew === newLocation) return;
    setClientDraft(emptyClient);
    setAddingLocation(createNew);
    fillContact(createNew ? undefined : selected);
  }

  function showError(message: string) {
    setError(message);
    requestAnimationFrame(() => errorRef.current?.focus());
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving.current) return;
    if (!user?.companyId || (!newLocation && !selected)) { showError(t("quick.chooseLocation")); return; }
    if (staleClient) { showError(t("quickBilling.changed")); return; }
    const billing = quickClientInput(clientDraft, linked, !newLocation);
    if (billing.error) { showError(t(billing.error)); return; }
    saving.current = true;
    setBusy(true); setError("");
    try {
      const id = await create({
        userId: user._id, sessionToken, companyId: user.companyId,
        ...billing.payload,
        ...(newLocation ? { newProperty: { address, name: name || undefined, type: propertyType } } : { propertyId: propertyId as Id<"properties"> }),
        contact: { name: contactName || undefined, phone: contactPhone || undefined, email: contactEmail || undefined },
        updatePropertyContact: !newLocation && canManage && updateContact,
        ...(canSelfAssign && selfAssign ? { selfAssign: true } : {}),
        ...assignmentPayload(canAssign, workerIds, teamId),
        cleanerIds: canAssign ? [...new Set(workerIds)] as Id<"users">[] : [],
        type, scheduledDate: date, startTime: time || undefined, durationMinutes: duration, notes: notes || undefined,
      });
      if (user.role === "owner") feedback.success(t("jobs.jobScheduled"));
      navigate(`/jobs/${id}`, {
        state: user.role === "owner" && type !== "maintenance" ? { ownerFirstWin: "schedule", ownerId: user._id } : undefined,
      });
    } catch (cause) {
      saving.current = false;
      const message = cause instanceof Error ? cause.message : "";
      if (message.includes("Client email already recorded")) showError(t("quickBilling.duplicate"));
      else if (/Location client changed|Location requires client review|Active client relationship required/.test(message)) showError(t("quickBilling.changed"));
      else showError(t("quick.saveFailed"));
    }
    finally { setBusy(false); }
  };

  return <div ref={page} className="max-w-2xl mx-auto min-w-0 scroll-mt-20">
    <PageHeader title={t("quick.quickJob")} back={{ href: "/jobs", label: t("navigation.backToJobs") }} />
    <JobCreationModeSelector mode="quick" />
    <form onSubmit={submit} className="card min-w-0 space-y-6 [&_input]:scroll-mb-24 [&_select]:scroll-mb-24 [&_button]:scroll-mb-24">
      <section className="space-y-3">
        <h2 className="font-semibold">{t("quick.where")}</h2>
        {canManage && properties && !empty && <div className="flex gap-2 flex-wrap">
          <button type="button" aria-pressed={!newLocation} className={newLocation ? "btn-secondary" : "btn-primary"} onClick={() => switchLocation(false)}>{t("quick.existingLocation")}</button>
          <button type="button" aria-pressed={newLocation} className={newLocation ? "btn-primary" : "btn-secondary"} onClick={() => switchLocation(true)}>{t("quick.newLocation")}</button>
        </div>}
        {newLocation ? <>
          <p className="text-sm text-gray-600">{t("quick.saveLocation")}</p>
          <label className="block text-sm">{t("quick.address")}
            <input className="input-field mt-1" value={address} onChange={e => setAddress(e.target.value)} pattern=".*\S.*" required />
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-sm">{t("quick.propertyType")}
              <select className="input-field mt-1" value={propertyType} onChange={e => setPropertyType(e.target.value as typeof propertyType)}>
                {(["residential", "commercial", "vacation_rental", "office"] as const).map(value => <option key={value} value={value}>{t(`properties.propertyTypes.${value}`)}</option>)}
              </select>
            </label>
            <label className="text-sm">{t("quick.locationName")}
              <input className="input-field mt-1" value={name} onChange={e => setName(e.target.value)} />
            </label>
          </div>
        </> : <>
          <input type="search" className="input-field" aria-label={t("quick.searchLocations")} placeholder={t("quick.searchLocations")} value={search} onChange={e => setSearch(e.target.value)} />
          {properties && !matching.length && <p role="status" className="text-sm">{t("quick.noMatches")}</p>}
          {selected && <p className="text-sm font-medium break-words" role="status">{t("quick.selected")} {selected.name} · {selected.address}</p>}
          <div className="max-h-56 overflow-y-auto divide-y rounded-lg border-gray-200">
            {matching.map(p => <button type="button" key={p._id} aria-pressed={propertyId === p._id}
              onClick={() => { if (propertyId !== p._id) { setClientDraft(emptyClient); setPropertyId(p._id); fillContact(p); } }}
              className={`w-full text-left p-3 break-words hover:bg-gray-50 focus-visible:outline-offset-[-2px] ${propertyId === p._id ? "bg-primary-50" : ""}`}>
              <span className="font-medium">{propertyId === p._id && "✓ "}{p.name}</span>
              <span className="ml-2 text-xs">{t(`quick.${p.managementStatus ?? "managed"}`)}</span>
              <span className="block text-sm text-gray-600">{p.address}{p.contactName ? ` · ${p.contactName}` : ""}</span>
            </button>)}
          </div>
        </>}
      </section>
      <section className="border-t pt-5 space-y-3">
        <h2 className="font-semibold">{t("quick.when")}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <label className="text-sm col-span-2 sm:col-span-1 min-w-0">{t("jobForm.date")}<input className="input-field mt-1 min-w-0" type="date" value={date} onChange={e => setDate(e.target.value)} required /></label>
          <label className="text-sm min-w-0">{t("quick.time")}<input className="input-field mt-1 min-w-0" type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
          <label className="text-sm min-w-0">{t("jobForm.duration")}<input className="input-field mt-1" type="number" min={1} value={duration} onChange={e => setDuration(Number(e.target.value))} required /></label>
        </div>
        <label className="block text-sm">{t("jobForm.jobType")}
          <select className="input-field mt-1" value={type} onChange={e => {
            setType(e.target.value as typeof type);
            if (e.target.value === "maintenance") { setSelfAssign(false); setClientDraft(emptyClient); }
          }}>{jobTypes.map(value => <option key={value} value={value}>{t(`jobTypes.${value}`)}</option>)}</select>
        </label>
      </section>
      {canAssign && <section className="border-t pt-5 space-y-3">
        <h2 className="font-semibold">{t("quick.who")}</h2>
        {canSelfAssign && <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer ${selfAssign ? "border-primary-600 bg-primary-50" : "border-gray-300"}`}>
          <input type="checkbox" className="h-5 w-5 shrink-0 mt-0.5" checked={selfAssign} onChange={e => setSelfAssign(e.target.checked)} />
          <span className="font-medium">{t("quick.self")}<span className="block text-sm font-normal text-gray-600">{t("quick.selfHelp")}</span></span>
        </label>}
        {!selfAssign && !workerIds.length && !teamId && <p className="text-sm text-gray-600">{t("quick.later")}</p>}
        <details open={!!teamId || workerIds.length > 0 || !canSelfAssign}>
          <summary className="cursor-pointer py-3 min-h-11 font-medium text-primary-700">{t("quick.staff")}</summary>
          <AssignmentControls teams={teams ?? []} workers={(type === "maintenance" ? maintenanceWorkers : assignees) ?? []}
            previousWorkers={[...(assignees ?? []), ...(maintenanceWorkers ?? [])]}
            selectedWorkerIds={workerIds} teamId={teamId} onTeamChange={setTeamId} onWorkersChange={setWorkerIds} maintenance={type === "maintenance"} />
        </details>
      </section>}
      {staleClient ? <div role="alert">
        <p>{t("quickBilling.changed")}</p>
        <button type="button" className="btn-secondary mt-2" onClick={() => setClientDraft(emptyClient)}>{t("quickBilling.reset")}</button>
      </div> : type !== "maintenance" && (newLocation || selected) && (
        <QuickClientSection key={locationKey} propertyId={newLocation ? undefined : selected?._id}
          linked={linked} draft={clientDraft} onChange={draft => { setError(""); setClientDraft({ ...draft, locationKey }); }} />
      )}
      <details className="border-t">
        <summary className="py-3 cursor-pointer font-medium text-primary-700">{t("quick.details")}</summary>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">{t("quick.contactName")}<input className="input-field mt-1" value={contactName} onChange={e => setContactName(e.target.value)} /></label>
          <label className="text-sm">{t("quick.contactPhone")}<input className="input-field mt-1" type="tel" value={contactPhone} onChange={e => setContactPhone(e.target.value)} /></label>
          <label className="text-sm sm:col-span-2">{t("quick.contactEmail")}<input className="input-field mt-1" type="email" value={contactEmail} onChange={e => setContactEmail(e.target.value)} /></label>
          {!newLocation && canManage && propertyId && <label className="flex items-center gap-2 min-h-11 text-sm sm:col-span-2"><input type="checkbox" checked={updateContact} onChange={e => setUpdateContact(e.target.checked)} />{t("quick.updateCurrentContact")}</label>}
          <p className="text-sm text-gray-600 sm:col-span-2">{t("jobPricing.quickNotice")}</p>
          <label className="text-sm sm:col-span-2">{t("jobs.notesOptional")}<textarea className="input-field mt-1" value={notes} onChange={e => setNotes(e.target.value)} /></label>
        </div>
      </details>
      {error && <div role="alert" tabIndex={-1} ref={errorRef} className="scroll-mb-24 rounded-lg bg-red-50 p-3 text-sm text-red-800 break-words">{error}</div>}
      <button className="btn-primary w-full min-h-11" type="submit" disabled={busy || properties === undefined || (canAssign && (teams === undefined || assignees === undefined || maintenanceWorkers === undefined))}>{busy ? t("common.saving") : t(type === "maintenance" ? "jobs.scheduleJob" : "quick.schedule")}</button>
    </form>
    {user?.role === "owner" && <OwnerGuideLink topic="job-scheduling" newTab />}
  </div>;
}
