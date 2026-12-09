import { useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { PropertyStandardsPanel } from "@/components/checklists/PropertyStandardsPanel";
import { QualityStandardsPanel } from "@/components/checklists/QualityStandardsPanel";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";

export function PropertyStandardsPage() {
  const { user } = useAuth(); const { t } = useTranslation();
  if (!(user?.role === "owner" || user?.role === "manager" && user.canManageBusinessConfiguration)) return <p>{t("checklists.accessDenied")}</p>;
  return <ErrorBoundary><PropertySelector /></ErrorBoundary>;
}
function PropertySelector() {
  const { user, sessionToken } = useAuth(); const { t } = useTranslation();
  const { results, status, loadMore } = usePaginatedQuery(api.propertyStandards.listProperties, { sessionToken, userId: user!._id }, { initialNumItems: 20 });
  const [selected, setSelected] = useState<{ _id: Id<"properties">; name: string; active: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const [quality, setQuality] = useState(false);
  return <div className="mx-auto max-w-3xl space-y-5">
    {selected ? <><button className="btn-secondary touch-target" disabled={editing} onClick={() => setSelected(null)}>{t("checklists.back")}</button><h1 className="break-words text-2xl font-bold">{selected.name}</h1><div className="flex flex-wrap gap-2"><button disabled={editing} aria-pressed={!quality} className="btn-secondary touch-target" onClick={() => setQuality(false)}>{t("propertyStandards.title")}</button><button disabled={editing} aria-pressed={quality} className="btn-secondary touch-target" onClick={() => setQuality(true)}>{t("quality.standards")}</button></div>{quality ? <QualityStandardsPanel key={selected._id} propertyId={selected._id} onEditingChange={setEditing} /> : <PropertyStandardsPanel key={selected._id} propertyId={selected._id} propertyName={selected.name} active={selected.active} onEditingChange={setEditing} />}</>
      : <><h1 className="text-2xl font-bold">{t("propertyStandards.title")}</h1><p className="text-sm text-gray-600">{t("propertyStandards.optional")}</p>
        {status === "LoadingFirstPage" && <p role="status">{t("checklists.loading")}</p>}
        {status !== "LoadingFirstPage" && results.length === 0 && <p>{t("properties.noPropertiesYet")}</p>}
        <div className="space-y-3">{results.map(property => <button key={property._id} className="card w-full min-h-11 text-left" onClick={() => setSelected(property)}><span className="break-words font-semibold">{property.name}</span>{!property.active && <span className="ml-2 text-sm text-gray-500">{t("propertyStandards.inactive")}</span>}</button>)}</div>
        {(status === "CanLoadMore" || status === "LoadingMore") && <button className="btn-secondary touch-target" disabled={status === "LoadingMore"} onClick={() => loadMore(20)}>{t("checklists.loadMore")}</button>}
      </>}
  </div>;
}
