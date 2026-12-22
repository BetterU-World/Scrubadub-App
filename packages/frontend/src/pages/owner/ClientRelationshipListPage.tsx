import { salesWorkspacePrefill } from "@/lib/salesWorkspacePrefill";
import { useFeedbackState } from "@/components/ui/FeedbackProvider";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { RelationshipDiagnostics } from "@/components/owner/RelationshipDiagnostics";
import { Users, Plus, Save } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Id } from "../../../../../convex/_generated/dataModel";
import { clientPrefillFromProperty } from "../../lib/clientFromProperty";

type ClientType = "residential" | "commercial" | "str" | "property_manager" | "marketplace";
type RelationshipStatus = "active" | "inactive" | "archived";

const CLIENT_TYPES: ClientType[] = [
  "residential",
  "commercial",
  "str",
  "property_manager",
  "marketplace",
];

const STATUSES: RelationshipStatus[] = ["active", "inactive", "archived"];

const EMPTY_FORM = {
  displayName: "",
  clientType: "residential" as ClientType,
  businessName: "",
  primaryContactName: "",
  email: "",
  phone: "",
  status: "active" as RelationshipStatus,
};

function label(value: string) {
  return value.replace(/_/g, " ");
}

export function ClientRelationshipListPage() {
  const { t } = useTranslation();
  const { user, sessionToken } = useAuth();
  const [, navigate] = useLocation();
  const invoiceParams = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const invoiceJob = invoiceParams.get("invoiceJob");
  const originatingPropertyId = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("fromProperty");
  const property = useQuery(api.queries.properties.get,
    user && originatingPropertyId ? { propertyId: originatingPropertyId as Id<"properties">, userId: user._id, sessionToken } : "skip"
  );
  const relationships = useQuery(
    (api as any).queries.clientRelationships.list,
    user ? { userId: user._id, sessionToken } : "skip"
  );
  const createRelationship = useMutation((api as any).mutations.clientRelationships.create);

  const [showCreate, setShowCreate] = useState(invoiceParams.get("new") === "1");
  const [form, setForm] = useState(() => { const suggested=salesWorkspacePrefill(invoiceParams.toString()); return invoiceParams.get("new")==="1" ? {...EMPTY_FORM,displayName:suggested.name,primaryContactName:suggested.name,email:suggested.email} : EMPTY_FORM; });
  const prefilledPropertyId = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useFeedbackState<{ message: string; type: "success" | "error" }>();

  useEffect(() => {
    if (!property || property.clientRelationshipId || prefilledPropertyId.current === property._id) return;
    prefilledPropertyId.current = property._id;
    setForm({ ...EMPTY_FORM, ...clientPrefillFromProperty(property) });
    setShowCreate(true);
  }, [property]);

  if (!user || relationships === undefined) return <PageLoader />;

  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (originatingPropertyId && (!property || property.clientRelationshipId)) {
      showToast(t("clientRelationships.propertyUnavailable"), "error");
      return;
    }
    setSaving(true);
    try {
      await createRelationship({
        userId: user._id,
        sessionToken,
        displayName: form.displayName,
        clientType: form.clientType,
        businessName: form.businessName || undefined,
        primaryContactName: form.primaryContactName || undefined,
        email: form.email || undefined,
        phone: form.phone || undefined,
        status: form.status,
        originatingPropertyId: property?._id,
      });
      setForm(EMPTY_FORM);
      setShowCreate(false);
      showToast(t("clientRelationships.created"), "success");
      if (invoiceJob) navigate("/invoices/new?job=" + invoiceJob);
      else if (property && !property.clientRelationshipId) navigate(`/properties/${property._id}`);
    } catch (err: any) {
      showToast(err.message || t("clientRelationships.createFailed"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      {invoiceJob && <Link className="inline-flex min-h-11 items-center underline mb-3" href={"/invoices/new?job=" + invoiceJob}>{t("invoiceCreation.return")}</Link>}
      <PageHeader
        title={t("clientRelationships.title")}
        description={t("guidance.owner.clients")}
        action={
          <button
            type="button"
            onClick={() => setShowCreate((current) => !current)}
            className="btn-primary flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            {t("clientRelationships.newClient")}
          </button>
        }
      />

      {showCreate && (
        <form onSubmit={handleCreate} className="card mb-6 space-y-4">
          {property && !property.clientRelationshipId && <p className="text-sm text-gray-600">{property.address}</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-gray-600">{t("clientRelationships.fields.displayName")}</span>
              <input
                className="input-field mt-1"
                value={form.displayName}
                onChange={(event) => setForm({ ...form, displayName: event.target.value })}
                required
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-gray-600">{t("clientRelationships.fields.clientType")}</span>
              <select
                className="input-field mt-1 capitalize"
                value={form.clientType}
                onChange={(event) => setForm({ ...form, clientType: event.target.value as ClientType })}
              >
                {CLIENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`clientRelationships.clientTypes.${type}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-gray-600">{t("clientRelationships.fields.businessName")}</span>
              <input
                className="input-field mt-1"
                value={form.businessName}
                onChange={(event) => setForm({ ...form, businessName: event.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-gray-600">{t("clientRelationships.fields.primaryContactName")}</span>
              <input
                className="input-field mt-1"
                value={form.primaryContactName}
                onChange={(event) => setForm({ ...form, primaryContactName: event.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-gray-600">{t("clientRelationships.fields.email")}</span>
              <input
                type="email"
                className="input-field mt-1"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-gray-600">{t("clientRelationships.fields.phone")}</span>
              <input
                className="input-field mt-1"
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-gray-600">{t("clientRelationships.fields.status")}</span>
              <select
                className="input-field mt-1 capitalize"
                value={form.status}
                onChange={(event) => setForm({ ...form, status: event.target.value as RelationshipStatus })}
              >
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {t(`clientRelationships.statuses.${status}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
              {t("common.cancel")}
            </button>
            <button type="submit" disabled={saving} className="btn-primary flex items-center gap-2">
              <Save className="h-4 w-4" />
              {t(saving ? "common.saving" : "common.save")}
            </button>
          </div>
        </form>
      )}

      {relationships.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No clients yet"
          description="Create one here, or create one from an existing lead."
        />
      ) : (
        <div className="grid gap-3">
          {relationships.map((relationship: any) => (
            <Link key={relationship._id} href={`/clients/${relationship._id}`} className="card block hover:border-primary-200 hover:bg-primary-50/30">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-semibold text-gray-900">{relationship.displayName}</h2>
                    <span className="badge bg-gray-100 text-gray-700 capitalize">
                      {label(relationship.clientType)}
                    </span>
                    <span className="badge bg-primary-50 text-primary-700 capitalize">
                      {relationship.status}
                    </span>
                  </div>
                  <div className="mt-2 grid gap-1 text-sm text-gray-500 sm:grid-cols-2">
                    {relationship.businessName && <span>{relationship.businessName}</span>}
                    {relationship.primaryContactName && <span>{relationship.primaryContactName}</span>}
                    {relationship.email && <span>{relationship.email}</span>}
                    {relationship.phone && <span>{relationship.phone}</span>}
                  </div>
                </div>
                <div className="text-xs text-gray-400">
                  Updated {new Date(relationship.updatedAt).toLocaleDateString()}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {user.role === "owner" && (
        <RelationshipDiagnostics userId={user._id} sessionToken={sessionToken} />
      )}

    </div>
  );
}
