import { useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { CompanyService } from "../../../../../convex/lib/companyServices";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader } from "@/components/ui/LoadingSpinner";

type Draft = Omit<CompanyService, "id" | "displayOrder"> & { id?: string };
const categories = ["residential", "deep_clean", "str", "move_in_out", "commercial", "carpet", "organizing", "restocking", "custom"] as const;
const icons = ["sparkles", "home", "building", "key", "laundry", "box"] as const;

export function CompanyServicesPage() {
  const { t } = useTranslation();
  const { sessionToken } = useAuth();
  const saved = useQuery(api.queries.companySites.getMyServices, sessionToken ? { sessionToken } : "skip");
  const save = useMutation(api.mutations.companySites.saveServices);
  const [items, setItems] = useState<Draft[]>([]);
  const [revision, setRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (saved && !dirty) { setItems(saved.services.map(({ displayOrder: _order, ...item }) => item)); setRevision(saved.revision); }
  }, [saved, dirty]);
  if (!saved) return <PageLoader />;
  const change = (index: number, value: Partial<Draft>) => { setItems(current => current.map((item, i) => i === index ? { ...item, ...value } : item)); setDirty(true); setMessage(""); };
  const move = (index: number, direction: number) => {
    setItems(current => { const next = [...current]; [next[index], next[index + direction]] = [next[index + direction], next[index]]; return next; });
    setDirty(true); setMessage("");
  };
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setMessage("");
    try { await save({ sessionToken, expectedRevision: revision, services: items }); setDirty(false); setMessage("companyServices.saved"); }
    catch { setMessage("companyServices.saveError"); }
    finally { setBusy(false); }
  }
  return <div className="mx-auto max-w-3xl space-y-5">
    <PageHeader title={t("companyServices.title")} description={t("companyServices.intro")} />
    <Link href="/owner/settings/add-ons" className="inline-flex min-h-11 items-center underline">{t("companyServices.addOns")}</Link>
    <form onSubmit={submit} className="card space-y-5">
      <p className="text-sm text-gray-600">{t("companyServices.publicationHelp")}</p>
      {message && <p role={message.endsWith("Error") ? "alert" : "status"}>{t(message)}</p>}
      {dirty && revision !== saved.revision && <p role="alert">{t("companyServices.changed")}</p>}
      <fieldset disabled={busy} className="space-y-4">
        {items.map((item, index) => <section key={item.id ?? `new_${index}`} className="space-y-3 rounded-lg border border-gray-300 p-4">
          <label className="block text-sm font-medium">{t("companyServices.name")}<input required maxLength={60} className="input-field mt-1" value={item.name} onChange={event => change(index, { name: event.target.value })} /></label>
          {(["description", "included", "excluded"] as const).map(field => <label key={field} className="block text-sm font-medium">{t(`sitePresentation.${field}`)}<textarea maxLength={600} rows={2} className="input-field mt-1" value={item[field] ?? ""} onChange={event => change(index, { [field]: event.target.value })} /></label>)}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">{t("companyServices.category")}<select className="input-field mt-1" value={item.category} onChange={event => change(index, { category: event.target.value as Draft["category"] })}>{categories.map(value => <option key={value} value={value}>{t(`companyServices.categories.${value}`)}</option>)}</select></label>
            <label className="block text-sm font-medium">{t("companyServices.icon")}<select className="input-field mt-1" value={item.icon} onChange={event => change(index, { icon: event.target.value as Draft["icon"] })}>{icons.map(value => <option key={value} value={value}>{t(`companyServices.icons.${value}`)}</option>)}</select></label>
          </div>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={item.requestEnabled} onChange={event => change(index, { requestEnabled: event.target.checked })} />{t("companyServices.requestEnabled")}</label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={item.archived} onChange={event => change(index, { archived: event.target.checked })} />{t("companyServices.archived")}</label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary touch-target" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`${t("companyServices.up")} ${item.name}`}>{t("companyServices.up")}</button>
            <button type="button" className="btn-secondary touch-target" disabled={index === items.length - 1} onClick={() => move(index, 1)} aria-label={`${t("companyServices.down")} ${item.name}`}>{t("companyServices.down")}</button>
          </div>
        </section>)}
        <button type="button" className="btn-secondary touch-target" disabled={items.length >= 64 || items.filter(item => !item.archived).length >= 8} onClick={() => { setItems(current => [...current, { name: "", category: "custom", icon: "sparkles", requestEnabled: false, archived: false }]); setDirty(true); }}>{t("companyServices.add")}</button>
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn-primary touch-target" disabled={busy || !dirty || revision !== saved.revision}>{t(busy ? "common.saving" : "common.save")}</button>
        <button type="button" className="btn-secondary touch-target" disabled={busy || !dirty} onClick={() => { setDirty(false); setMessage(""); }}>{t("companyServices.reload")}</button>
      </div>
    </form>
  </div>;
}
