import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";

export function HistoricalClientAssociation({ jobId, onAssociated }: { jobId: Id<"jobs">; onAssociated: () => void }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  if (user?.role !== "owner") return <p role="status">{t("historicalClient.ownerRequired")}</p>;
  return <OwnerAssociation key={jobId} jobId={jobId} onAssociated={onAssociated} />;
}

function OwnerAssociation({ jobId, onAssociated }: { jobId: Id<"jobs">; onAssociated: () => void }) {
  const { user, sessionToken } = useAuth();
  const { t } = useTranslation();
  const [clientId, setClientId] = useState("");
  const [explanation, setExplanation] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const auth = user && sessionToken ? { userId: user._id, sessionToken } : null;
  const inspection = useQuery((api as any).historicalClientAssociation.inspect,
    auth ? { ...auth, jobId, clientId: clientId || undefined } : "skip");
  const clients = useQuery(api.queries.clientRelationships.listForSelect, auth ?? "skip");
  const associate = useMutation((api as any).historicalClientAssociation.associate);
  if (!inspection || !clients) return <p role="status">{t("common.loading")}</p>;
  const selectable = ["choose_client", "ready", "conflict", "client"].includes(inspection.reason);
  const reason = t("historicalClient.reasons." + inspection.reason, { defaultValue: t("historicalClient.reasons.provenance") });
  return <section className="rounded-xl border p-4 space-y-3">
    <h3 className="font-semibold">{t("historicalClient.title")}</h3>
    {!selectable ? <p role="status">{reason}</p> : <details>
      <summary className="font-medium text-primary-700 cursor-pointer min-h-11 py-2">{t("historicalClient.action")}</summary>
      <form className="space-y-4" onSubmit={async event => {
        event.preventDefault();
        if (!auth || !inspection.eligible || !clientId || !confirmed || busy || explanation.trim().length < 20) return;
        setBusy(true); setError("");
        try {
          await associate({ ...auth, jobId, clientId, confirmed, explanation: explanation.trim() });
          onAssociated();
        } catch { setError(t("historicalClient.failed")); setBusy(false); }
      }}>
        <p className="text-sm">{t("historicalClient.intro")}</p>
        <div className="rounded-lg bg-gray-50 p-3 text-sm break-words">
          <p className="font-medium">{t("historicalClient.savedContact")}</p>
          {inspection.contact?.name && <p>{inspection.contact.name}</p>}
          {inspection.contact?.email && <p>{inspection.contact.email}</p>}
          {inspection.contact?.phone && <p>{inspection.contact.phone}</p>}
        </div>
        <label className="block text-sm">{t("historicalClient.client")}
          <select required className="input-field mt-1" value={clientId} onChange={event => {
            setClientId(event.target.value); setConfirmed(false); setError("");
          }}>
            <option value="">{t("historicalClient.choose")}</option>
            {clients.filter(client => client.clientType === "residential").map(client =>
              <option key={client._id} value={client._id}>{client.displayName}{client.email ? " · " + client.email : ""}</option>)}
          </select>
        </label>
        <p className="text-sm">{t("historicalClient.newHelp")} <Link className="inline-flex min-h-11 items-center underline" href={`/clients?new=1&invoiceJob=${jobId}`}>{t("historicalClient.newClient")}</Link></p>
        {clientId && <p role="status" className="text-sm">{reason}</p>}
        <label className="block text-sm">{t("historicalClient.explanation")}
          <textarea required minLength={20} maxLength={1000} rows={3} className="input-field mt-1" value={explanation}
            onChange={event => setExplanation(event.target.value)} />
        </label>
        <p className="text-xs text-gray-600">{t("historicalClient.explanationHelp")}</p>
        <label className="flex items-start gap-3 py-2 text-sm">
          <input required type="checkbox" className="w-5 h-5 shrink-0 mt-1" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          {t("historicalClient.confirm")}
        </label>
        <p className="text-sm text-gray-600">{t("historicalClient.privacy")}</p>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="submit" className="btn-primary" disabled={busy || !clientId || !inspection.eligible || !confirmed || explanation.trim().length < 20}>
          {t(busy ? "common.loading" : "historicalClient.save")}
        </button>
      </form>
    </details>}
  </section>;
}
