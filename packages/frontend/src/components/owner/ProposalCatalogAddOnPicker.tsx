import { useState } from "react";
import { useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { useTranslation } from "react-i18next";

export function ProposalCatalogAddOnPicker({ onAdd, onError }: { onAdd: (companyAddOnId: string, item?: any) => Promise<unknown>; onError?: (message: string) => void }) {
  const { t } = useTranslation();
  return <ErrorBoundary recoverStaffSession fallback={<p role="alert" className="text-sm text-amber-800">{t("workspace.catalogFailed")}</p>}><SalesCatalogPicker onAdd={onAdd} onError={onError} /></ErrorBoundary>;
}
function SalesCatalogPicker({ onAdd, onError }: { onAdd: (companyAddOnId: string, item?: any) => Promise<unknown>; onError?: (message: string) => void }) {
  const { user, sessionToken } = useAuth();
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState("");
  const [adding, setAdding] = useState(false);
  const catalog = useQuery(
    api.queries.companyAddOns.forSales,
    user ? { userId: user._id, sessionToken } : "skip"
  ) as any[] | undefined;

  return <div className="flex flex-col gap-2 sm:flex-row">
    <select className="input-field flex-1" value={selectedId} onChange={(event) => setSelectedId(event.target.value)} aria-label={t("proposals.addOns.catalogPicker")}>
      <option value="">{t("proposals.addOns.chooseCatalog")}</option>
      {(catalog ?? []).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
    </select>
    <button type="button" className="btn-secondary inline-flex items-center gap-2" disabled={!selectedId || adding} onClick={async () => {
      setAdding(true);
      try { if (await onAdd(selectedId, catalog?.find(item => item._id === selectedId)) !== false) setSelectedId(""); }
      catch (error: any) { onError?.(error.message || t("proposals.actionFailed")); }
      finally { setAdding(false); }
    }}>
      <Plus className="h-4 w-4" aria-hidden="true" />{t("proposals.addOns.addCatalog")}
    </button>
  </div>;
}
