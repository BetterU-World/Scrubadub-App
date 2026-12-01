import type { PublicCapability } from "../src/marketing/productRegistry";

// Maintainer evidence relative to frontend/src. Keep this out of browser imports.
export const productRegistryEvidence: Record<PublicCapability["id"], readonly string[]> = {
  "company-microsites": [
    "pages/owner/SiteSetupPage.tsx",
    "pages/public/PublicSitePage.tsx",
  ],
  "sales-and-proposals": [
    "components/owner/ProposalEditor.tsx",
    "pages/public/ProposalViewPage.tsx",
    "components/owner/ServiceAgreementCard.tsx",
  ],
  "scheduling-and-jobs": [
    "pages/owner/JobFormPage.tsx",
    "components/owner/CalendarSyncTab.tsx",
  ],
  "property-management": [
    "pages/owner/PropertyDetailPage.tsx",
    "pages/owner/InventoryTemplatesPage.tsx",
  ],
  "worker-portal": [
    "pages/worker/WorkerJobFormPage.tsx",
    "components/JobTimingPanel.tsx",
    "pages/worker/WorkerPaymentsPage.tsx",
  ],
  "quality-management": [
    "pages/worker/WorkerJobFormPage.tsx",
    "pages/manager/ManagerRedFlagsPage.tsx",
    "pages/manager/ManagerJobDetailPage.tsx",
  ],
  "client-portal": [
    "pages/client/ClientServicesPage.tsx",
    "pages/client/ClientRequestNewPage.tsx",
    "pages/client/ClientDocumentsPage.tsx",
    "pages/client/ClientBillingPage.tsx",
    "pages/client/ClientLocationsPage.tsx",
  ],
  "team-and-manager-management": [
    "pages/owner/WorkerDetailPage.tsx",
    "pages/manager/ManagerJobListPage.tsx",
    "pages/manager/ManagerRedFlagsPage.tsx",
  ],
  "financial-operations": [
    "pages/owner/CommercialInvoiceListPage.tsx",
    "pages/owner/CleanerPaymentsPage.tsx",
    "pages/worker/WorkerPaymentsPage.tsx",
  ],
  "analytics-and-reporting": [
    "pages/owner/AnalyticsPage.tsx",
    "pages/owner/FinancialOverviewPage.tsx",
  ],
};
