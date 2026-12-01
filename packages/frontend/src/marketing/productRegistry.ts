export const capabilityIds = [
  "company-microsites",
  "sales-and-proposals",
  "scheduling-and-jobs",
  "property-management",
  "worker-portal",
  "quality-management",
  "client-portal",
  "team-and-manager-management",
  "financial-operations",
  "analytics-and-reporting",
] as const;

export const brandPillarIds = [
  "look-professional",
  "price-confidently",
  "establish-your-standards",
  "deliver-consistently",
  "maintain-quality",
  "scale-your-operations",
] as const;

export const industrySolutions = {
  "residential-cleaning": "Residential cleaning",
  "short-term-rental-cleaning": "Short-term rental cleaning",
  "commercial-cleaning": "Commercial cleaning",
} as const;

type CapabilityId = (typeof capabilityIds)[number];
type Industry = keyof typeof industrySolutions;
type Availability = "released" | "limited" | "planned" | "unverified";

interface CapabilityCopy {
  name: string;
  description: string;
  functions: readonly string[];
  audiences: readonly Industry[];
  related: readonly CapabilityId[];
  pillars: readonly (typeof brandPillarIds)[number][];
  limitations: string;
}

interface CapabilityRecord extends CapabilityCopy {
  availability: Availability;
  sourceReferences: readonly string[];
  showcasePath?: `/internal/demo/${string}`;
}

const allIndustries = Object.keys(industrySolutions) as Industry[];

// Source paths are relative to frontend/src and remain verification data.
const registry: Record<CapabilityId, CapabilityRecord> = {
  "company-microsites": {
    name: "Company microsites",
    description: "Publish a SCRUB-hosted company site with service information and a way for prospective clients to get in touch.",
    functions: ["Configure a branded template and public service details", "Display eligible public add-ons", "Collect service inquiries"],
    audiences: allIndustries,
    related: ["sales-and-proposals"],
    pillars: ["look-professional"],
    availability: "limited",
    limitations: "Publishing requires an eligible company site with owner-provided details. Customization uses SCRUB templates and supported sections.",
    sourceReferences: [
      "pages/owner/SiteSetupPage.tsx",
      "pages/public/PublicSitePage.tsx",
    ],
  },
  "sales-and-proposals": {
    name: "Sales and proposals",
    description: "Manage service inquiries and send proposals for client review.",
    functions: ["Track requests and walkthroughs","Issue proposals for client decisions","Prepare separate service agreements where applicable"],
    audiences: allIndustries,
    related: ["client-portal","scheduling-and-jobs"],
    pillars: ["look-professional","price-confidently"],
    availability: "released",
    limitations: "Proposal acceptance and agreement delivery are separate steps. An issued proposal must be accessible to its intended recipient.",
    sourceReferences: [
      "components/owner/ProposalEditor.tsx",
      "pages/public/ProposalViewPage.tsx",
      "components/owner/ServiceAgreementCard.tsx",
    ],
    showcasePath: "/internal/demo/owner/requests",
  },
  "scheduling-and-jobs": {
    name: "Scheduling and jobs",
    description: "Schedule cleaning jobs, assign workers, and track work through completion.",
    functions: ["Create and assign jobs","Review imported iCal events","Create jobs from eligible, owner-confirmed events when automation is enabled"],
    audiences: allIndustries,
    related: ["property-management","worker-portal"],
    pillars: ["deliver-consistently"],
    availability: "limited",
    limitations: "Calendar import uses iCal feeds. Guest classification and enabled automation are required for the import-to-job workflow. Cleaner assignment remains manual for imported jobs.",
    sourceReferences: [
      "pages/owner/JobFormPage.tsx",
      "components/owner/CalendarSyncTab.tsx",
    ],
    showcasePath: "/internal/demo/owner/jobs",
  },
  "property-management": {
    name: "Property management",
    description: "Maintain cleaning instructions and inventory standards for individual properties.",
    functions: ["Manage property records, access instructions and amenities", "Review property job history", "Define reusable inventory templates and expected quantities"],
    audiences: allIndustries,
    related: ["scheduling-and-jobs","quality-management"],
    pillars: ["establish-your-standards"],
    availability: "released",
    limitations: "Inventory templates describe expected stock. Automated replenishment is outside this workflow.",
    sourceReferences: [
      "pages/owner/PropertyDetailPage.tsx",
      "pages/owner/InventoryTemplatesPage.tsx",
    ],
    showcasePath: "/internal/demo/owner/properties",
  },
  "worker-portal": {
    name: "Worker portal",
    description: "Give workers access to their assigned cleaning work, instructions, and submission tools.",
    functions: ["View assignments and schedule", "Track job time", "Complete job checklists and submit photos where required", "Review payment records"],
    audiences: allIndustries,
    related: ["scheduling-and-jobs","quality-management"],
    pillars: ["deliver-consistently","establish-your-standards"],
    availability: "released",
    limitations: "Workers see work and records available to their account. Job evidence requirements depend on the assignment.",
    sourceReferences: [
      "pages/worker/WorkerJobFormPage.tsx",
      "components/JobTimingPanel.tsx",
      "pages/worker/WorkerPaymentsPage.tsx",
    ],
    showcasePath: "/internal/demo/worker/jobs",
  },
  "quality-management": {
    name: "Quality management",
    description: "Review job completion evidence and follow up on issues flagged during cleaning.",
    functions: ["Review submitted checklists and photos", "Review red flags", "Request rework and approve completed work with appropriate permissions"],
    audiences: allIndustries,
    related: ["worker-portal","property-management"],
    pillars: ["maintain-quality"],
    availability: "released",
    limitations: "Evidence and issue reporting support human review.",
    sourceReferences: [
      "pages/worker/WorkerJobFormPage.tsx",
      "pages/manager/ManagerRedFlagsPage.tsx",
      "pages/manager/ManagerJobDetailPage.tsx",
    ],
  },
  "client-portal": {
    name: "Client portal",
    description: "Give clients a signed-in place to review their cleaning services and submit requests.",
    functions: ["View services and request status","Access shared documents and eligible invoices","View service locations"],
    audiences: allIndustries,
    related: ["sales-and-proposals","financial-operations"],
    pillars: ["look-professional","deliver-consistently"],
    availability: "limited",
    limitations: "Access depends on the client relationship and records shared or issued to that client. Scheduling decisions remain with the cleaning business.",
    sourceReferences: [
      "pages/client/ClientServicesPage.tsx",
      "pages/client/ClientRequestNewPage.tsx",
      "pages/client/ClientDocumentsPage.tsx",
      "pages/client/ClientBillingPage.tsx",
      "pages/client/ClientLocationsPage.tsx",
    ],
    showcasePath: "/internal/demo/client",
  },
  "team-and-manager-management": {
    name: "Team and manager management",
    description: "Organize workers and delegate supported operational responsibilities to managers.",
    functions: ["Manage worker records","Give managers access to permitted jobs and issue workflows"],
    audiences: allIndustries,
    related: ["worker-portal","quality-management"],
    pillars: ["scale-your-operations"],
    availability: "limited",
    limitations: "Manager access depends on responsibility and scope. Owner-only business controls remain restricted.",
    sourceReferences: [
      "pages/owner/WorkerDetailPage.tsx",
      "pages/manager/ManagerJobListPage.tsx",
      "pages/manager/ManagerRedFlagsPage.tsx",
    ],
    showcasePath: "/internal/demo/owner/employees",
  },
  "financial-operations": {
    name: "Financial operations",
    description: "Track customer invoices and worker compensation in the business workspace.",
    functions: ["Manage eligible customer invoices","Review worker compensation and record payments made outside SCRUB"],
    audiences: allIndustries,
    related: ["client-portal","analytics-and-reporting"],
    pillars: ["price-confidently","scale-your-operations"],
    availability: "limited",
    limitations: "Customer payment collection depends on invoice and payment-account eligibility. Recording an outside worker payment records the owner’s declaration.",
    sourceReferences: [
      "pages/owner/CommercialInvoiceListPage.tsx",
      "pages/owner/CleanerPaymentsPage.tsx",
      "pages/worker/WorkerPaymentsPage.tsx",
    ],
    showcasePath: "/internal/demo/owner/financials",
  },
  "analytics-and-reporting": {
    name: "Analytics and reporting",
    description: "Review operational and financial activity recorded in SCRUB.",
    functions: ["Review job and team activity","Review financial summaries"],
    audiences: allIndustries,
    related: ["financial-operations","quality-management"],
    pillars: ["scale-your-operations","maintain-quality"],
    availability: "released",
    limitations: "Reports reflect recorded activity and the account’s available data.",
    sourceReferences: [
      "pages/owner/AnalyticsPage.tsx",
      "pages/owner/FinancialOverviewPage.tsx",
    ],
    showcasePath: "/internal/demo/owner/analytics",
  },
};

type PublicAvailability = Extract<Availability, "released" | "limited">;

export interface PublicCapability extends CapabilityCopy {
  id: CapabilityId;
  availability: PublicAvailability;
  related: readonly CapabilityId[];
}

export function isPublicAvailability(availability: Availability): availability is PublicAvailability {
  return availability === "released" || availability === "limited";
}

// These are editorial proposals. Navigation should use only shipped routes.
export function getProposedCapabilityPath(id: CapabilityId): `/platform/${CapabilityId}` {
  return `/platform/${id}`;
}

export function getCapabilityShowcasePath(id: CapabilityId, demoEnabled: boolean) {
  return demoEnabled && isPublicAvailability(registry[id].availability)
    ? registry[id].showcasePath
    : undefined;
}

export function getPublicCapabilities(): PublicCapability[] {
  return capabilityIds.flatMap((id) => {
    const { name, description, functions, audiences, related, pillars, availability, limitations } = registry[id];
    if (!isPublicAvailability(availability) || (availability === "limited" && !limitations.trim())) return [];
    return [{
      id,
      name,
      description,
      functions,
      audiences,
      related: related.filter((relatedId) => isPublicAvailability(registry[relatedId].availability)),
      pillars,
      availability,
      limitations,
    }];
  });
}
