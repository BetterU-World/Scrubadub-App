import { useEffect, useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";

export function ChecklistDefaultPicker({ auth, jobType, propertyType, value, selectedName, disabled, onChange }: {
  auth: { sessionToken: string }; jobType: ChecklistEdit["applicability"]["jobTypes"][number];
  propertyType: ChecklistEdit["applicability"]["propertyTypes"][number]; value: string; selectedName?: string | null;
  disabled: boolean; onChange: (value: string, name: string) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  useEffect(() => { const timer = setTimeout(() => setAppliedSearch(search.trim()), 250); return () => clearTimeout(timer); }, [search]);
  const { results, status, loadMore } = usePaginatedQuery(api.queries.checklistDefinitions.defaultCandidates,
    { ...auth, jobType, propertyType, search: appliedSearch }, { initialNumItems: 50 });
  const loading = status === "LoadingFirstPage" || search.trim() !== appliedSearch;
  return <div className="space-y-3">
    <label className="block text-sm">{t("checklists.searchDefaults")}<input type="search" maxLength={200} className="input-field mt-1 w-full" value={search} onChange={event => setSearch(event.target.value)} disabled={disabled} /></label>
    <label className="block">{t("checklists.useChecklist")}<select className="input-field mt-1 w-full" value={value} disabled={disabled || loading} onChange={event => onChange(event.target.value, event.target.selectedOptions[0].textContent ?? "")}>
      <option value="">{t("checklists.scrubDefault")}</option>
      {value && !results.some(item => item._id === value) && <option value={value} disabled>{selectedName ?? t("checklists.unavailable")}</option>}
      {results.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
    </select></label>
    {loading && <p role="status" className="text-sm text-gray-500">{t("checklists.loading")}</p>}
    {!loading && results.length === 0 && <p role="status" className="text-sm text-gray-600">{t(status === "Exhausted" ? "checklists.noDefaultMatches" : "checklists.moreDefaultMatches")}</p>}
    {(status === "CanLoadMore" || status === "LoadingMore") && <button className="btn-secondary touch-target" disabled={disabled || loading || status === "LoadingMore"} onClick={() => loadMore(50)}>{t(status === "LoadingMore" ? "checklists.loading" : "checklists.loadDefaultMatches")}</button>}
  </div>;
}
