import { salesWorkspacePrefill } from "@/lib/salesWorkspacePrefill";
import { useState, FormEvent, useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { OwnerGuideLink } from "@/components/owner/OwnerGuideLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader, LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { useLocation, useParams } from "wouter";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BedroomsEditor, PropertyBedroom } from "@/components/owner/PropertyBedrooms";
import { useFeedback } from "@/components/ui/FeedbackProvider";
import { toFriendlyMessage } from "@/lib/friendlyError";
import { runPropertySave } from "@/lib/propertySaveFeedback";

const PROPERTY_TYPES = [
  { value: "residential", labelKey: "properties.propertyTypes.residential" },
  { value: "commercial", labelKey: "properties.propertyTypes.commercial" },
  { value: "vacation_rental", labelKey: "properties.propertyTypes.vacation_rental" },
  { value: "office", labelKey: "properties.propertyTypes.office" },
] as const;

const AMENITY_PRESETS = [
  "Washer/Dryer",
  "Hot Tub",
  "Pool",
  "BBQ Grill",
  "Pets Allowed",
  "Stairs",
  "Elevator",
  "Oceanfront",
  "Smart Lock",
  "Garage",
];

const AMENITY_KEYS: Record<string, string> = {
  "Washer/Dryer": "properties.amenityPresets.washerDryer",
  "Hot Tub": "properties.amenityPresets.hotTub",
  "Pool": "properties.amenityPresets.pool",
  "BBQ Grill": "properties.amenityPresets.bbqGrill",
  "Pets Allowed": "properties.amenityPresets.petsAllowed",
  "Stairs": "properties.amenityPresets.stairs",
  "Elevator": "properties.amenityPresets.elevator",
  "Oceanfront": "properties.amenityPresets.oceanfront",
  "Smart Lock": "properties.amenityPresets.smartLock",
  "Garage": "properties.amenityPresets.garage",
};

export function PropertyFormPage() {
  const { user, sessionToken } = useAuth();
  const { t } = useTranslation();
  const feedback = useFeedback();
  const [, setLocation] = useLocation();
  const params = useParams<{ id?: string }>();
  const isEditing = !!params.id;
  const suggested = salesWorkspacePrefill(isEditing ? "" : window.location.search);
  const requestedClientRelationshipId = isEditing
    ? null
    : new URLSearchParams(window.location.search).get("clientRelationshipId");
  const clientSelectionTouched = useRef(false);
  const clientPreselectionResolved = useRef(false);

  const existing = useQuery(
    api.queries.properties.get,
    params.id && user ? { propertyId: params.id as Id<"properties">, userId: user._id, sessionToken } : "skip"
  );
  const clientRelationships = useQuery(
    (api as any).queries.clientRelationships.listForSelect,
    user ? { userId: user._id, sessionToken } : "skip"
  );

  const createProperty = useMutation(api.mutations.properties.create);
  const updateProperty = useMutation(api.mutations.properties.update);

  const [name, setName] = useState("");
  const [clientRelationshipId, setClientRelationshipId] = useState("");
  const [type, setType] = useState<string>("residential");
  const [address, setAddress] = useState(suggested.address);
  const [contactName, setContactName] = useState(suggested.name);
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState(suggested.email);
  const [accessInstructions, setAccessInstructions] = useState("");
  const [amenities, setAmenities] = useState<string[]>([]);
  const [amenityInput, setAmenityInput] = useState("");
  const [beds, setBeds] = useState<number | undefined>(undefined);
  const [baths, setBaths] = useState<number | undefined>(suggested.baths);
  const [linenCount, setLinenCount] = useState<number | undefined>(undefined);
  const [towelCount, setTowelCount] = useState<number | undefined>(undefined);
  const [sheetSets, setSheetSets] = useState<number | undefined>(undefined);
  const [pillowCount, setPillowCount] = useState<number | undefined>(undefined);
  const [bedrooms, setBedrooms] = useState<PropertyBedroom[]>([]);
  const [hasStandaloneTub, setHasStandaloneTub] = useState(false);
  const [showerGlassDoorCount, setShowerGlassDoorCount] = useState<number | undefined>(undefined);
  const [squareFootage, setSquareFootage] = useState<number | undefined>(suggested.area);
  const [trashCanCount, setTrashCanCount] = useState<number | undefined>(undefined);
  const [restroomCount, setRestroomCount] = useState<number | undefined>(undefined);
  const [maintenanceNotes, setMaintenanceNotes] = useState("");
  const [ownerNotes, setOwnerNotes] = useState("");
  const [propertyConditionCheckOverride, setPropertyConditionCheckOverride] = useState("company_default");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (existing) {
      setName(existing.name);
      setClientRelationshipId((existing as any).clientRelationshipId ?? "");
      setType(existing.type);
      setAddress(existing.address);
      setContactName(existing.contactName ?? "");
      setContactPhone(existing.contactPhone ?? "");
      setContactEmail(existing.contactEmail ?? "");
      setAccessInstructions(existing.accessInstructions ?? "");
      setAmenities(existing.amenities);
      setBeds(existing.beds ?? undefined);
      setBaths(existing.baths ?? undefined);
      setLinenCount(existing.linenCount ?? undefined);
      setTowelCount(existing.towelCount ?? undefined);
      setSheetSets(existing.sheetSets ?? undefined);
      setPillowCount(existing.pillowCount ?? undefined);
      setBedrooms((existing as any).bedrooms ?? []);
      setHasStandaloneTub((existing as any).hasStandaloneTub ?? false);
      setShowerGlassDoorCount((existing as any).showerGlassDoorCount ?? undefined);
      setSquareFootage((existing as any).squareFootage ?? undefined);
      setTrashCanCount((existing as any).trashCanCount ?? undefined);
      setRestroomCount((existing as any).restroomCount ?? undefined);
      setMaintenanceNotes(existing.maintenanceNotes ?? "");
      setOwnerNotes(existing.ownerNotes ?? "");
      setPropertyConditionCheckOverride((existing as any).propertyConditionCheckOverride ?? "company_default");
    }
  }, [existing]);

  useEffect(() => {
    if (
      isEditing ||
      clientRelationships === undefined ||
      clientPreselectionResolved.current
    ) return;

    clientPreselectionResolved.current = true;
    if (!requestedClientRelationshipId || clientSelectionTouched.current) return;

    const matchingClient = clientRelationships.find(
      (relationship: any) => relationship._id === requestedClientRelationshipId
    );
    if (matchingClient) setClientRelationshipId(matchingClient._id);
  }, [clientRelationships, isEditing, requestedClientRelationshipId]);

  if (isEditing && existing === undefined) return <PageLoader />;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.companyId) return;
    const companyId = user.companyId;
    const userId = user._id;
    setError("");
    setLoading(true);
    try {
      const data = {
        name,
        ...(clientRelationshipId ? { clientRelationshipId: clientRelationshipId as Id<"clientRelationships"> } : {}),
        type: type as any,
        address,
        contactName: contactName || undefined,
        contactPhone: contactPhone || undefined,
        contactEmail: contactEmail || undefined,
        accessInstructions: accessInstructions || undefined,
        amenities,
        beds: beds ?? undefined,
        baths: baths ?? undefined,
        linenCount: linenCount ?? undefined,
        towelCount: towelCount ?? undefined,
        sheetSets: sheetSets ?? undefined,
        pillowCount: pillowCount ?? undefined,
        bedrooms: bedrooms.length ? bedrooms : undefined,
        hasStandaloneTub: hasStandaloneTub || undefined,
        showerGlassDoorCount: showerGlassDoorCount ?? undefined,
        squareFootage: squareFootage ?? undefined,
        trashCanCount: trashCanCount ?? undefined,
        restroomCount: restroomCount ?? undefined,
        maintenanceNotes: maintenanceNotes || undefined,
        ownerNotes: ownerNotes || undefined,
        propertyConditionCheckOverride: propertyConditionCheckOverride as any,
      };
      if (isEditing) {
        await runPropertySave(
          () => updateProperty({ propertyId: params.id as Id<"properties">, userId, sessionToken, ...data }),
          feedback,
          t("properties.propertyUpdated"),
          t("properties.failedToSave"),
        );
        setLocation(`/properties/${params.id}`);
      } else {
        const id = await runPropertySave(
          () => createProperty({ companyId, userId, sessionToken, ...data }),
          feedback,
          t("properties.propertyCreated"),
          t("properties.failedToSave"),
        );
        setLocation(`/properties/${id}`, {
          state: user.role === "owner" ? { ownerFirstWin: "property", ownerId: user._id } : undefined,
        });
      }
    } catch (err: any) {
      setError(toFriendlyMessage(err, t("properties.failedToSave")));
    } finally {
      setLoading(false);
    }
  };

  const toggleAmenity = (a: string) => {
    setAmenities((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  const addCustomAmenity = () => {
    const trimmed = amenityInput.trim();
    if (trimmed && !amenities.includes(trimmed)) {
      setAmenities([...amenities, trimmed]);
      setAmenityInput("");
    }
  };

  const removeAmenity = (a: string) => {
    setAmenities(amenities.filter((x) => x !== a));
  };

  // Custom amenities that aren't in the preset list
  const customAmenities = amenities.filter((a) => !AMENITY_PRESETS.includes(a));
  const hasValidClientOrigin = !!requestedClientRelationshipId && !!clientRelationships?.some(
    (relationship: any) => relationship._id === requestedClientRelationshipId
  );
  const backDestination = isEditing
    ? { href: `/properties/${params.id}`, label: t("navigation.backToProperty") }
    : hasValidClientOrigin
      ? { href: `/clients/${requestedClientRelationshipId}`, label: t("navigation.backToClient") }
      : { href: "/properties", label: t("navigation.backToProperties") };

  return (
    <div className="max-w-2xl mx-auto">
      <PageHeader
        title={isEditing ? t("properties.editProperty") : t("properties.newProperty")}
        back={backDestination}
      />
      {user?.role === "owner" && <OwnerGuideLink topic="property-setup" newTab />}

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="card space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.propertyName")} <span className="text-red-500">*</span></label>
          <input className="input-field" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Beach House #1" />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t("common.type")} <span className="text-red-500">*</span></label>
          <select className="input-field" value={type} onChange={(e) => setType(e.target.value)}>
            {PROPERTY_TYPES.map((pt) => (
              <option key={pt.value} value={pt.value}>{t(pt.labelKey)}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.address")} <span className="text-red-500">*</span></label>
          <input className="input-field" value={address} onChange={(e) => setAddress(e.target.value)} required placeholder="123 Main St, City, ST 12345" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input className="input-field" aria-label={t("quick.contactName")} placeholder={t("quick.contactName")} value={contactName} onChange={e => setContactName(e.target.value)} />
          <input className="input-field" type="tel" aria-label={t("quick.contactPhone")} placeholder={t("quick.contactPhone")} value={contactPhone} onChange={e => setContactPhone(e.target.value)} />
          <input className="input-field" type="email" aria-label={t("quick.contactEmail")} placeholder={t("quick.contactEmail")} value={contactEmail} onChange={e => setContactEmail(e.target.value)} />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.clientRelationship")}</label>
          <select
            className="input-field"
            value={clientRelationshipId}
            onChange={(e) => {
              clientSelectionTouched.current = true;
              setClientRelationshipId(e.target.value);
            }}
          >
            <option value="">{t("properties.noClient")}</option>
            {(clientRelationships ?? []).map((relationship: any) => (
              <option key={relationship._id} value={relationship._id}>
                {relationship.displayName}
                {relationship.businessName ? ` - ${relationship.businessName}` : ""}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-gray-500">{t("properties.clientRelationshipHelper")}</p>
        </div>

        {/* Property details — visible for all types */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.squareFootage")}</label>
            <input
              type="number"
              min={1}
              className="input-field"
              value={squareFootage ?? ""}
              onChange={(e) => setSquareFootage(e.target.value ? parseInt(e.target.value, 10) : undefined)}
              placeholder="—"
            />
          </div>
          {(type === "commercial" || type === "office") && (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.trashCanCount")}</label>
                <input
                  type="number"
                  min={0}
                  className="input-field"
                  value={trashCanCount ?? ""}
                  onChange={(e) => setTrashCanCount(e.target.value ? parseInt(e.target.value, 10) : undefined)}
                  placeholder="—"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.restroomCount")}</label>
                <input
                  type="number"
                  min={0}
                  className="input-field"
                  value={restroomCount ?? ""}
                  onChange={(e) => setRestroomCount(e.target.value ? parseInt(e.target.value, 10) : undefined)}
                  placeholder="—"
                />
              </div>
            </>
          )}
        </div>

        {/* Beds/Baths — hidden for commercial/office */}
        {type !== "commercial" && type !== "office" && (
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="property-legacy-beds" className="block text-sm font-medium text-gray-700 mb-1">{t(bedrooms.length ? "properties.beds" : "walkthroughs.legacyBeds")}</label>
            <input
              id="property-legacy-beds"
              type="number"
              min={0}
              disabled={bedrooms.length > 0}
              className="input-field"
              value={beds ?? ""}
              onChange={(e) => setBeds(e.target.value ? parseInt(e.target.value, 10) : undefined)}
              placeholder="0"
            />
            {!bedrooms.length && <p className="mt-1 text-xs text-gray-600">{t("smartEstimates.missingFacts.bedrooms")}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.baths")}</label>
            <input
              type="number"
              min={0}
              step="0.5"
              className="input-field"
              value={baths ?? ""}
              onChange={(e) => setBaths(e.target.value ? parseFloat(e.target.value) : undefined)}
              placeholder="0"
            />
          </div>
        </div>
        )}

        {/* Bathroom details — hidden for commercial/office */}
        {type !== "commercial" && type !== "office" && (
          <BedroomsEditor bedrooms={bedrooms} onChange={setBedrooms} />
        )}

        {type !== "commercial" && type !== "office" && (
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">{t("properties.bathroomDetails")}</label>
          <div className="grid grid-cols-2 gap-4">
            <label className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 cursor-pointer hover:bg-gray-50 transition-colors">
              <input
                type="checkbox"
                checked={hasStandaloneTub}
                onChange={(e) => setHasStandaloneTub(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
              />
              <span className="text-sm text-gray-700">{t("properties.standaloneTub")}</span>
            </label>
            <div>
              <label className="block text-xs text-gray-500 mb-1">{t("properties.showerGlassDoors")}</label>
              <input
                type="number"
                min={0}
                className="input-field"
                value={showerGlassDoorCount ?? ""}
                onChange={(e) => setShowerGlassDoorCount(e.target.value ? parseInt(e.target.value, 10) : undefined)}
                placeholder="0"
              />
            </div>
          </div>
        </div>
        )}

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.accessInstructions")}</label>
          <textarea className="input-field" rows={3} value={accessInstructions} onChange={(e) => setAccessInstructions(e.target.value)} placeholder={t("properties.lockboxPlaceholder")} />
        </div>

        {/* Amenities with presets */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">{t("properties.amenities")}</label>
          <div className="flex flex-wrap gap-2 mb-3">
            {AMENITY_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => toggleAmenity(preset)}
                className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                  amenities.includes(preset)
                    ? "bg-primary-100 text-primary-700 ring-1 ring-primary-300"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                {amenities.includes(preset) ? "\u2713 " : ""}{AMENITY_KEYS[preset] ? t(AMENITY_KEYS[preset]) : preset}
              </button>
            ))}
          </div>
          {/* Custom amenity input */}
          <div className="flex gap-2">
            <input
              className="input-field text-sm"
              value={amenityInput}
              onChange={(e) => setAmenityInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomAmenity(); } }}
              placeholder={t("properties.otherAmenity")}
            />
            <button type="button" onClick={addCustomAmenity} className="btn-secondary whitespace-nowrap text-sm">{t("properties.add")}</button>
          </div>
          {customAmenities.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2">
              {customAmenities.map((a) => (
                <span key={a} className="badge bg-primary-100 text-primary-700 flex items-center gap-1">
                  {a}
                  <button type="button" onClick={() => removeAmenity(a)}>
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Linen & Supply Counts — hidden for commercial/office */}
        {type !== "commercial" && type !== "office" && (
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">{t("properties.linenSupplyCounts")}</label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs text-gray-500 mb-1">{t("properties.sheetSets")}</label>
              <input
                type="number"
                min={0}
                disabled={bedrooms.length > 0}
                className="input-field"
                value={sheetSets ?? ""}
                onChange={(e) => setSheetSets(e.target.value ? parseInt(e.target.value, 10) : undefined)}
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">{t("properties.spareSheetSets")}</label>
              <input
                type="number"
                min={0}
                className="input-field"
                value={linenCount ?? ""}
                onChange={(e) => setLinenCount(e.target.value ? parseInt(e.target.value, 10) : undefined)}
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">{t("properties.towels")}</label>
              <input
                type="number"
                min={0}
                className="input-field"
                value={towelCount ?? ""}
                onChange={(e) => setTowelCount(e.target.value ? parseInt(e.target.value, 10) : undefined)}
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">{t("properties.pillows")}</label>
              <input
                type="number"
                min={0}
                disabled={bedrooms.length > 0}
                className="input-field"
                value={pillowCount ?? ""}
                onChange={(e) => setPillowCount(e.target.value ? parseInt(e.target.value, 10) : undefined)}
                placeholder="0"
              />
            </div>
          </div>
        </div>
        )}

        <div className="rounded-lg border border-gray-200 p-4">
          <h2 className="text-sm font-semibold text-gray-900">{t("properties.jobRequirements")}</h2>
          <label className="mt-3 block text-sm font-medium text-gray-700">{t("properties.propertyConditionCheck")}</label>
          <select className="input-field mt-1" value={propertyConditionCheckOverride} onChange={(event) => setPropertyConditionCheckOverride(event.target.value)}>
            <option value="company_default">{t("properties.useCompanyDefault")}</option>
            <option value="required">{t("properties.requireConditionCheck")}</option>
            <option value="not_required">{t("properties.doNotRequireConditionCheck")}</option>
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.maintenanceNotes")}</label>
          <textarea className="input-field" rows={3} value={maintenanceNotes} onChange={(e) => setMaintenanceNotes(e.target.value)} placeholder={t("properties.maintenancePlaceholder")} />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t("properties.ownerNotes")}</label>
          <textarea
            className="input-field"
            rows={3}
            value={ownerNotes}
            onChange={(e) => setOwnerNotes(e.target.value)}
            placeholder={t("properties.ownerNotesPlaceholder")}
          />
        </div>

        <div className="flex justify-end gap-3 pt-4">
          <button type="button" onClick={() => setLocation(backDestination.href)} className="btn-secondary">{t("common.cancel")}</button>
          <button type="submit" disabled={loading} className="btn-primary flex items-center gap-2">
            {loading && <LoadingSpinner size="sm" />}
            {isEditing ? t("properties.saveChanges") : t("properties.createProperty")}
          </button>
        </div>
      </form>
    </div>
  );
}
