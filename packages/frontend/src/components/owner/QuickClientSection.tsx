import { useState } from "react";
import { useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";

const clientTypes = ["residential", "commercial", "str", "property_manager", "marketplace"] as const;
export type ClientDraft = {
  locationKey?: string;
  choice: string;
  name: string;
  email: string;
  clientType: typeof clientTypes[number];
  confirmed: boolean;
  amount: string;
};

export const emptyClient: ClientDraft = {
  choice: "", name: "", email: "", clientType: "residential", confirmed: false, amount: "",
};

export type LocationClient = {
  _id: Id<"clientRelationships">;
  displayName: string;
  status: string;
};

export function quickClientInput(draft: ClientDraft, linked: LocationClient | null, saved: boolean) {
  const amount = draft.amount.trim().replace(",", ".");
  const price = amount ? Math.round(Number(amount) * 100) : undefined;
  if (amount && (!/^\d+(?:\.\d{1,2})?$/.test(amount) || !price || price > 100_000_000)) {
    return { error: "quickBilling.invalidPrice" } as const;
  }
  if (linked) {
    if (draft.choice) return { error: "quickBilling.changed" } as const;
    if (!price) return { payload: {} } as const;
    if (linked.status !== "active") return { error: "quickBilling.changed" } as const;
    return { payload: { client: { kind: "linked" as const, id: linked._id }, customerChargeCents: price } };
  }
  if (!draft.choice) return amount ? { error: "quickBilling.changed" } as const : { payload: {} } as const;
  if (saved && !draft.confirmed) return { error: "quickBilling.confirmFirst" } as const;
  if (draft.choice === "new" && !draft.name.trim()) return { error: "quickBilling.nameRequired" } as const;
  const client = draft.choice === "new"
    ? { kind: "create" as const, displayName: draft.name.trim(), email: draft.email.trim() || undefined,
        clientType: draft.clientType, confirmLocation: draft.confirmed }
    : { kind: "select" as const, id: draft.choice as Id<"clientRelationships">, confirmLocation: draft.confirmed };
  return { payload: { client, ...(price ? { customerChargeCents: price } : {}) } };
}

export function QuickClientSection({ propertyId, linked, draft, onChange }: {
  propertyId?: Id<"properties">;
  linked: LocationClient | null;
  draft: ClientDraft;
  onChange: (draft: ClientDraft) => void;
}) {
  const { t } = useTranslation();
  const { user, sessionToken } = useAuth();
  const [open, setOpen] = useState(false);
  const canManage = user?.role === "owner" || user?.canManageClients;
  const canPrice = user?.role === "owner" || user?.canManageSalesAndCommercial;
  const auth = user && sessionToken ? { userId: user._id, sessionToken } : null;
  const checking = !linked && canManage && (open || draft.choice) && auth;
  const allowed = useQuery(api.queries.properties.canLinkDuringScheduling,
    checking && propertyId ? { ...checking, propertyId } : "skip");
  const clients = useQuery(api.queries.clientRelationships.listForSelect,
    checking && (!propertyId || allowed) ? checking : "skip");
  const patch = (change: Partial<ClientDraft>) => onChange({ ...draft, ...change });
  const chosen = clients?.find(client => client._id === draft.choice);
  const creating = draft.choice === "new";
  const active = linked ? linked.status === "active" : !!draft.choice;
  if (!canManage && !linked) return null;

  return <section className="border-t pt-4 space-y-2">
    {linked && <p className="text-sm break-words"><strong>{t("quickBilling.for")}</strong> {linked.displayName}</p>}
    {linked && !active && <p className="text-sm text-gray-600">{t("quickBilling.inactive")}</p>}
    {(!linked || (active && canPrice)) && <details open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="py-3 min-h-11 cursor-pointer font-medium text-primary-700">
        {t(linked ? "quickBilling.price" : canPrice ? "quickBilling.title" : "quickBilling.optionalClient")}
      </summary>
      <div className="space-y-3 text-sm">
        {!linked && propertyId && allowed === false ? <>
          <p>{t("quickBilling.reviewLocation")}</p>
          <Link className="inline-flex items-center min-h-11 underline" href={`/properties/${propertyId}`}>{t("quickBilling.viewProperty")}</Link>
          {draft.choice && <button type="button" className="btn-secondary" onClick={() => onChange(emptyClient)}>{t("quickBilling.none")}</button>}
        </> : <>
          {!linked && <>
            <label className="block">{t("quickBilling.who")}
              <select className="input-field mt-1" value={draft.choice} disabled={!clients}
                onChange={e => patch({ choice: e.target.value, confirmed: false, amount: "" })}>
                <option value="">{t("quickBilling.none")}</option>
                <option value="new">{t("quickBilling.add")}</option>
                {clients?.map(client => <option key={client._id} value={client._id}>
                  {client.displayName}{client.email ? " · " + client.email : client.businessName ? " · " + client.businessName : ""}
                </option>)}
              </select>
            </label>
            {creating && <>
              <p className="text-gray-600">{t("quickBilling.noInvite")}</p>
              <label className="block">{t("quickBilling.name")}
                <input required maxLength={200} className="input-field mt-1" value={draft.name} onChange={e => patch({ name: e.target.value })} />
              </label>
              <div className="grid sm:grid-cols-2 gap-3">
                <label>{t("clientRelationships.fields.clientType")}
                  <select className="input-field mt-1" value={draft.clientType} onChange={e => patch({ clientType: e.target.value as ClientDraft["clientType"] })}>
                    {clientTypes.map(type => <option key={type} value={type}>{t(`clientRelationships.clientTypes.${type}`)}</option>)}
                  </select>
                </label>
                <label>{t("quickBilling.email")}
                  <input type="email" maxLength={200} className="input-field mt-1" value={draft.email} onChange={e => patch({ email: e.target.value })} />
                </label>
              </div>
              {draft.name.trim() && clients?.some(c => c.displayName.toLowerCase() === draft.name.trim().toLowerCase()) &&
                <p role="status">{t("quickBilling.similar")}</p>}
            </>}
            {draft.choice && (propertyId ? <label className="flex items-start gap-3 py-2 min-h-11">
              <input type="checkbox" className="mt-1 w-5 h-5 shrink-0" required checked={draft.confirmed} onChange={e => patch({ confirmed: e.target.checked })} />
              {t("quickBilling.confirm")}
            </label> : <p>{t("quickBilling.linkNew")}</p>)}
          </>}
          {active && canPrice && <>
            <label className="block">{t("quickBilling.price")}
              <input inputMode="decimal" className="input-field mt-1" value={draft.amount} onChange={e => patch({ amount: e.target.value })} />
            </label>
            <p className="text-gray-600">{t("quickBilling.offerHelp")}</p>
          </>}
        </>}
      </div>
    </details>}
    {!open && (draft.choice || draft.amount) && <p className="text-sm break-words">
      {creating ? draft.name : chosen?.displayName ?? linked?.displayName} {draft.amount && t("quickBilling.quoteSummary", { amount: draft.amount })}
    </p>}
  </section>;
}
