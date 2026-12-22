import { WalkthroughWorkspacePage } from "@/components/owner/WalkthroughWorkspacePage";
import { PropertyStandardsPage } from "@/pages/owner/PropertyStandardsPage";
import { ChecklistLibraryPage } from "@/pages/owner/ChecklistLibraryPage";
import { PublicReviewPage } from "@/pages/public/PublicReviewPage";
import { WorkspaceRestrictionProvider, RestrictedOperationPage, blocksRestrictedRoute } from "@/components/shared/RestrictedWorkspace";
import { lazy, Suspense, useEffect, useState } from "react";
import { Route, Switch, Redirect, useLocation } from "wouter";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import { useSubscriptionDeadline } from "@/hooks/useSubscriptionDeadline";
import { AppLayout } from "@/components/layout/AppLayout";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { ClientSessionRecovery } from "@/components/client/ClientSessionRecovery";
import { OfflineIndicator } from "@/components/shared/OfflineIndicator";
import { Analytics } from "@vercel/analytics/react";

// Auth pages
import { LandingPage } from "@/pages/auth/LandingPage";
import { LoginPage } from "@/pages/auth/LoginPage";
import { SignupPage } from "@/pages/auth/SignupPage";
import { AcceptInvitePage } from "@/pages/auth/AcceptInvitePage";
import { ForgotPasswordPage } from "@/pages/auth/ForgotPasswordPage";
import { ResetPasswordPage } from "@/pages/auth/ResetPasswordPage";

// Owner pages
import { DashboardPage } from "@/pages/owner/DashboardPage";
import { PropertyListPage } from "@/pages/owner/PropertyListPage";
import { PropertyFormPage } from "@/pages/owner/PropertyFormPage";
import { PropertyDetailPage } from "@/pages/owner/PropertyDetailPage";
import { EmployeeListPage } from "@/pages/owner/EmployeeListPage";
import { WorkerDetailPage } from "@/pages/owner/WorkerDetailPage";
import { JobListPage } from "@/pages/owner/JobListPage";
import { JobFormPage } from "@/pages/owner/JobFormPage";
import { QuickJobPage } from "@/pages/owner/QuickJobPage";
import { QuickEstimatePage } from "@/pages/owner/QuickEstimatePage";
import { SavedEstimatesPage } from "@/pages/owner/SavedEstimatesPage";
import { JobDetailPage } from "@/pages/owner/JobDetailPage";
import { CalendarPage } from "@/pages/owner/CalendarPage";
import { RedFlagsDashboard } from "@/pages/owner/RedFlagsDashboard";
import { AuditLogPage } from "@/pages/owner/AuditLogPage";
import { PerformancePage } from "@/pages/owner/PerformancePage";
import { AnalyticsPage } from "@/pages/owner/AnalyticsPage";
import { FinancialOverviewPage } from "@/pages/owner/FinancialOverviewPage";
import { SubscribePage } from "@/pages/owner/SubscribePage";
import { BillingSuccessPage } from "@/pages/owner/BillingSuccessPage";
import { BillingCancelPage } from "@/pages/owner/BillingCancelPage";
import { SubscriptionRecoveryPage } from "@/pages/owner/SubscriptionRecoveryPage";
import { PartnersPage } from "@/pages/owner/PartnersPage";
import { RequestListPage } from "@/pages/owner/RequestListPage";
import { RequestDetailPage } from "@/pages/owner/RequestDetailPage";
import { JobRequestListPage } from "@/pages/owner/JobRequestListPage";
import { JobRequestDetailPage } from "@/pages/owner/JobRequestDetailPage";
import { ClientRelationshipListPage } from "@/pages/owner/ClientRelationshipListPage";
import { ClientRelationshipDetailPage } from "@/pages/owner/ClientRelationshipDetailPage";
import { CommercialAccountListPage } from "@/pages/owner/CommercialAccountListPage";
import { CommercialAccountDetailPage } from "@/pages/owner/CommercialAccountDetailPage";
import { CreateInvoicePage } from "@/pages/owner/CreateInvoicePage";
import { CommercialInvoiceListPage } from "@/pages/owner/CommercialInvoiceListPage";
import { CommercialInvoiceDetailPage } from "@/pages/owner/CommercialInvoiceDetailPage";
import { SiteSetupPage } from "@/pages/owner/SiteSetupPage";
import { CleanerLeadsPage } from "@/pages/owner/CleanerLeadsPage";
import { AffiliatePage } from "@/pages/owner/AffiliatePage";
import { FeedbackInboxPage } from "@/pages/owner/FeedbackInboxPage";
import { PipelinePage } from "@/pages/owner/PipelinePage";
import { StripeConnectPage } from "@/pages/owner/StripeConnectPage";
import { OwnerSettingsPage } from "@/pages/owner/OwnerSettingsPage";
import { CompanyProfilePage } from "@/pages/owner/CompanyProfilePage";
import { CompanyDocumentsPage } from "@/pages/owner/CompanyDocumentsPage";
import { CompanyOnboardingDocumentsPage } from "@/pages/owner/CompanyOnboardingDocumentsPage";
import { SettlementsPage } from "@/pages/owner/SettlementsPage";
import { PaymentsHubPage } from "@/pages/owner/PaymentsHubPage";
import { CleanerPaymentsPage } from "@/pages/owner/CleanerPaymentsPage";
import { InventoryTemplatesPage } from "@/pages/owner/InventoryTemplatesPage";
import { ArchivedPropertiesPage } from "@/pages/owner/ArchivedPropertiesPage";
import { CompanyAddOnsPage } from "@/pages/owner/CompanyAddOnsPage";

// Worker pages (cleaner + maintenance unified)
import { WorkerHomePage } from "@/pages/worker/WorkerHomePage";
import { WorkerJobListPage } from "@/pages/worker/WorkerJobListPage";
import { WorkerJobDetailPage } from "@/pages/worker/WorkerJobDetailPage";
import { WorkerJobFormPage } from "@/pages/worker/WorkerJobFormPage";
import { AvailabilityPage } from "@/pages/worker/AvailabilityPage";
import { CleanerSettingsPage } from "@/pages/worker/CleanerSettingsPage";
import { WorkerPaymentsPage } from "@/pages/worker/WorkerPaymentsPage";

// Manager pages
import { ManagerHomePage } from "@/pages/manager/ManagerHomePage";
import { ManagerJobListPage } from "@/pages/manager/ManagerJobListPage";
import { ManagerJobDetailPage } from "@/pages/manager/ManagerJobDetailPage";
import { ManagerRedFlagsPage } from "@/pages/manager/ManagerRedFlagsPage";

// Admin pages
import { SuperAdminPage } from "@/pages/admin/SuperAdminPage";
import { AffiliateInvitesPage } from "@/pages/admin/AffiliateInvitesPage";
import { AssessmentResultsPage } from "@/pages/admin/AssessmentResultsPage";
import { AssessmentResultDetailPage } from "@/pages/admin/AssessmentResultDetailPage";
import { AssessmentCleanupPage } from "@/pages/admin/AssessmentCleanupPage";
import { GiveawayOperatorPage } from "@/pages/admin/GiveawayOperatorPage";

// Shared pages
import { NotificationsPage } from "@/pages/shared/NotificationsPage";
import { OwnerOnboardingEntry } from "@/components/owner/OwnerOnboarding";
import { ManualsPage } from "@/pages/shared/ManualsPage";
import { ManualViewerPage } from "@/pages/shared/ManualViewerPage";
import { PayoutRequestPage } from "@/pages/shared/PayoutRequestPage";
import { StripeReturnPage } from "@/pages/shared/StripeReturnPage";

// Public pages (no auth required)
import { PublicRequestPage } from "@/pages/public/PublicRequestPage";
import { PublicSitePage } from "@/pages/public/PublicSitePage";
import { CleanerStubPage } from "@/pages/public/CleanerStubPage";
import { ClientPortalPage } from "@/pages/public/ClientPortalPage";
import { ProposalViewPage } from "@/pages/public/ProposalViewPage";
import { TermsPage } from "@/pages/public/TermsPage";
import { PrivacyPage } from "@/pages/public/PrivacyPage";
import { ContactPage } from "@/pages/public/ContactPage";
import { GetStartedPage } from "@/pages/public/GetStartedPage";
import { PostCheckoutSetupPage } from "@/pages/public/PostCheckoutSetupPage";
import { OperationsAssessmentPage } from "@/pages/public/OperationsAssessmentPage";
import { GiveawayPage } from "@/pages/public/GiveawayPage";
import { ClientLoginPage } from "@/pages/client/ClientLoginPage";
import { ClientForgotPasswordPage } from "@/pages/client/ClientForgotPasswordPage";
import { ClientResetPasswordPage } from "@/pages/client/ClientResetPasswordPage";
import { ClientAcceptInvitePage } from "@/pages/client/ClientAcceptInvitePage";
import { ClientHomePage } from "@/pages/client/ClientHomePage";
import { ClientServicesPage } from "@/pages/client/ClientServicesPage";
import { ClientDocumentsPage } from "@/pages/client/ClientDocumentsPage";
import { ClientBillingPage } from "@/pages/client/ClientBillingPage";
import { ClientLocationsPage } from "@/pages/client/ClientLocationsPage";
import { ClientAccountPage } from "@/pages/client/ClientAccountPage";
import { ClientRequestsPage } from "@/pages/client/ClientRequestsPage";
import { ClientRequestNewPage } from "@/pages/client/ClientRequestNewPage";
import { ClientRequestDetailPage } from "@/pages/client/ClientRequestDetailPage";
import { ClientServiceAgreementPage } from "@/pages/client/ClientServiceAgreementPage";

// SEO landing pages
import { CleaningBusinessSoftwarePage } from "@/pages/seo/CleaningBusinessSoftwarePage";
import { AirbnbCleaningSoftwarePage } from "@/pages/seo/AirbnbCleaningSoftwarePage";
import { CleaningCompanyManagementSoftwarePage } from "@/pages/seo/CleaningCompanyManagementSoftwarePage";
import { CleaningChecklistAppPage } from "@/pages/seo/CleaningChecklistAppPage";
import { JanitorialSoftwarePage } from "@/pages/seo/JanitorialSoftwarePage";
import { MaidServiceSoftwarePage } from "@/pages/seo/MaidServiceSoftwarePage";
import { CommercialCleaningSoftwarePage } from "@/pages/seo/CommercialCleaningSoftwarePage";
import { HouseCleaningBusinessSoftwarePage } from "@/pages/seo/HouseCleaningBusinessSoftwarePage";

import { Footer } from "@/components/layout/Footer";
import { isOperationsAssessmentEnabled } from "@/lib/assessmentFeature";
import { isLegalRoute } from "@/lib/legalRoutes";
const LegalRouter = lazy(() => import("@/components/legal/LegalRouter").then(module => ({ default: module.LegalRouter })));

function SubscriptionInactive() { return <RestrictedOperationPage />; }

export default function App() {
  const [pathname] = useLocation();
  if (isLegalRoute(pathname)) return <Suspense fallback={<PageLoader />}><LegalRouter /></Suspense>;
  return <StaffAuthApp />;
}

function StaffAuthApp() {
  const { user, sessionToken, isLoading, isAuthenticated } = useAuth();
  const [pathname] = useLocation();
  const [subscriptionRefreshKey, setSubscriptionRefreshKey] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]);

  // Capture ?ref= param on first load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("ref");
    if (ref) {
      localStorage.setItem("scrubadub_ref", ref);
      params.delete("ref");
      const qs = params.toString();
      const newUrl = window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash;
      window.history.replaceState(null, "", newUrl);
    }
  }, []);

  const subscription = useQuery(
    api.queries.billing.getCompanySubscription,
    user?.companyId && sessionToken && !pathname.startsWith("/client/")
      ? { companyId: user.companyId, sessionToken, refreshKey: subscriptionRefreshKey }
      : "skip"
  );

  const evaluation = subscription?.eligibility;
  useSubscriptionDeadline(evaluation && { ...evaluation, nextEvaluationAt: subscription?.ownerGuidance?.nextEvaluationAt ?? evaluation.nextEvaluationAt }, setSubscriptionRefreshKey);

  // --- Derived state ---
  // DEV bypass to prevent local onboarding/subscription deadlock
  const devBypass = import.meta.env.DEV && !!user;
  // != null catches both undefined (loading) and null (company not found)
  const subSettled = devBypass || (subscription != null) || !user?.companyId;

  const isOwner = user?.role === "owner";
  const isManager = user?.role === "manager";
  const isWorker = user?.role === "cleaner" || user?.role === "maintenance";
  const isAffiliate = user?.role === "affiliate";
  const companyBypassed = subscription?.companyBypassed === true;
  const isSubActive = evaluation?.state === "full";
  const accessOk = devBypass || evaluation?.workspaceAccessAllowed === true;
  const restrictedWorkspace = evaluation?.enforced === true && evaluation.allowsOperations !== true;
  const canBrowseRetained = accessOk || evaluation?.enforced === true;

  // --- Determine which guard branch we hit ---
  let redirectBranch = "app";
  if (isLoading) {
    redirectBranch = "auth-loading";
  } else if (!isAuthenticated) {
    redirectBranch = "no-auth->/login";
  } else if (!subSettled) {
    redirectBranch = "sub-loading";
  } else if (isOwner && !accessOk) {
    redirectBranch = "no-access->/subscribe";
  }

  // --- DEV banner (enable: localStorage.setItem("DEBUG_AUTH_BANNER","1"); location.reload();) ---
  const devBanner = import.meta.env.DEV && localStorage.getItem("DEBUG_AUTH_BANNER") === "1" ? (
    <div style={{position:"fixed",bottom:0,left:0,right:0,padding:"4px 8px",background:"rgba(0,0,0,0.9)",color:"#0f0",fontSize:10,fontFamily:"monospace",zIndex:99999,whiteSpace:"nowrap",overflow:"auto"}}>
      {`path=${pathname} | session=${sessionToken ? "yes" : "no"} | authLoading=${isLoading} | verified=${isAuthenticated} | email=${user?.email ?? "-"} | devBypass=${devBypass} | companyBypassed=${companyBypassed} | subActive=${isSubActive} | accessOk=${accessOk} | branch=${redirectBranch}`}
    </div>
  ) : null;

  // --- PUBLIC ROUTES: bypass all auth guards, no layout ---
  if (pathname === "/giveaway" || pathname === "/giveaway/") return <><Analytics /><ErrorBoundary><GiveawayPage /></ErrorBoundary></>;

  if (pathname === "/assessment" && (isOperationsAssessmentEnabled || new URLSearchParams(window.location.search).has("return"))) {
    return (
      <>
        <Analytics />
        <ErrorBoundary>
          <Route path="/assessment" component={OperationsAssessmentPage} />
        </ErrorBoundary>
      </>
    );
  }

  if (pathname.startsWith("/r/")) {
    return (
      <>
        <Analytics />
        <ErrorBoundary>
          <Route path="/r/:token" component={PublicRequestPage} />
        </ErrorBoundary>
      </>
    );
  }

  if (pathname.startsWith("/c/review/")) return <><Analytics/><ErrorBoundary><Route path="/c/review/:publicId" component={PublicReviewPage}/></ErrorBoundary></>;

  if (pathname.startsWith("/c/")) {
    return (
      <>
        <Analytics />
        <ErrorBoundary>
          <Route path="/c/:token" component={ClientPortalPage} />
        </ErrorBoundary>
      </>
    );
  }

  if (pathname.startsWith("/proposal/")) {
    return (
      <>
        <Analytics />
        <ErrorBoundary>
          <Route path="/proposal/:token" component={ProposalViewPage} />
        </ErrorBoundary>
      </>
    );
  }

  if (pathname.startsWith("/client/")) {
    return (
      <>
        <Analytics />
        <ErrorBoundary>
          <ClientSessionRecovery>
          <Switch>
            <Route path="/client/login" component={ClientLoginPage} />
            <Route path="/client/forgot-password" component={ClientForgotPasswordPage} />
            <Route path="/client/reset-password/:token" component={ClientResetPasswordPage} />
            <Route path="/client/accept-invite/:token" component={ClientAcceptInvitePage} />
            <Route path="/client/service-agreements/:agreementId" component={ClientServiceAgreementPage} />
            <Route path="/client/requests/new" component={ClientRequestNewPage} />
            <Route path="/client/requests/:requestId" component={ClientRequestDetailPage} />
            <Route path="/client/requests" component={ClientRequestsPage} />
            <Route path="/client/services" component={ClientServicesPage} />
            <Route path="/client/documents" component={ClientDocumentsPage} />
            <Route path="/client/billing" component={ClientBillingPage} />
            <Route path="/client/locations" component={ClientLocationsPage} />
            <Route path="/client/account" component={ClientAccountPage} />
            <Route path="/client/home" component={ClientHomePage} />
            <Route>
              <Redirect to="/client/login" />
            </Route>
          </Switch>
          </ClientSessionRecovery>
        </ErrorBoundary>
      </>
    );
  }

  // Public mini-site routes: /:slug and /:slug/cleaner
  // Match paths that look like a slug (not a known app route)
  const knownPrefixes = [
    "/login", "/signup", "/forgot-password", "/reset-password",
    "/invite", "/subscribe", "/billing", "/properties", "/employees",
    "/client",
    "/jobs", "/calendar", "/red-flags", "/performance", "/analytics", "/financials",
    "/partners", "/requests", "/estimates", "/walkthroughs", "/clients", "/commercial-accounts", "/commercial-invoices", "/invoices", "/feedback", "/cleaner-leads", "/audit-log", "/notifications", "/manuals", "/proposal",
    "/admin", "/site", "/affiliate", "/availability", "/owner", "/settings", "/payments", "/internal",
    "/terms", "/privacy", "/contact", "/get-started", "/setup", "/assessment", "/giveaway",
    "/inventory-templates",
    "/owner/settings/add-ons",
    "/cleaning-business-software", "/airbnb-cleaning-software", "/cleaning-company-management-software",
    "/cleaning-checklist-app", "/janitorial-software", "/maid-service-software",
    "/commercial-cleaning-software", "/house-cleaning-business-software",
  ];
  const isKnownRoute = pathname === "/" || knownPrefixes.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const slugMatch = !isKnownRoute && /^\/[a-z0-9][a-z0-9-]+/.test(pathname);

  if (slugMatch) {
    return (
      <>
        <Analytics />
        <ErrorBoundary>
          <Switch>
            <Route path="/:slug/cleaner" component={CleanerStubPage} />
            <Route path="/:slug" component={PublicSitePage} />
          </Switch>
        </ErrorBoundary>
      </>
    );
  }

  // --- GUARD 1: Auth still loading - show spinner, NEVER redirect ---
  if (isLoading) {
    return <><Analytics />{devBanner}<PageLoader /></>;
  }

  // --- GUARD 2: Definitely not authenticated - show login routes ---
  if (!isAuthenticated) {
    return (
      <>
        <Analytics />
        <ErrorBoundary>
          <OfflineIndicator />
          {devBanner}
          <Switch>
          <Route path="/"><LandingPage /></Route>
          <Route path="/login" component={LoginPage} />
          <Route path="/signup" component={SignupPage} />
          <Route path="/get-started" component={GetStartedPage} />
          <Route path="/setup" component={PostCheckoutSetupPage} />
          <Route path="/billing/:rest"><Redirect to="/login?next=billing" /></Route>
          <Route path="/subscribe"><Redirect to="/login?next=billing" /></Route>
          <Route path="/forgot-password" component={ForgotPasswordPage} />
          <Route path="/reset-password/:token" component={ResetPasswordPage} />
          <Route path="/invite/:token" component={AcceptInvitePage} />
          <Route path="/terms" component={TermsPage} />
          <Route path="/privacy" component={PrivacyPage} />
          <Route path="/contact" component={ContactPage} />
          <Route path="/cleaning-business-software" component={CleaningBusinessSoftwarePage} />
          <Route path="/airbnb-cleaning-software" component={AirbnbCleaningSoftwarePage} />
          <Route path="/cleaning-company-management-software" component={CleaningCompanyManagementSoftwarePage} />
          <Route path="/cleaning-checklist-app" component={CleaningChecklistAppPage} />
          <Route path="/janitorial-software" component={JanitorialSoftwarePage} />
          <Route path="/maid-service-software" component={MaidServiceSoftwarePage} />
          <Route path="/commercial-cleaning-software" component={CommercialCleaningSoftwarePage} />
          <Route path="/house-cleaning-business-software" component={HouseCleaningBusinessSoftwarePage} />
          <Route>
            <Redirect to="/" />
          </Route>
          </Switch>
          {pathname !== "/" && <Footer />}
        </ErrorBoundary>
      </>
    );
  }

  // Owner-only billing is independent of operational eligibility and onboarding.
  if (isOwner && ["/subscribe", "/billing/recovery", "/billing/success", "/billing/cancel"].includes(pathname)) {
    return <ErrorBoundary recoverStaffSession><OfflineIndicator /><SubscriptionRecoveryPage
      guidance={subscription?.ownerGuidance} verifyReturn={pathname === "/billing/success"} canceled={pathname === "/billing/cancel"} /></ErrorBoundary>;
  }

  // --- GUARD 3: Authenticated but subscription data still loading ---
  if (!subSettled) {
    return <><Analytics />{devBanner}<PageLoader /></>;
  }

  // --- GUARD 4: Fully resolved - render app with access control ---
  return (
    <ErrorBoundary recoverStaffSession>
      <WorkspaceRestrictionProvider value={{ restricted: restrictedWorkspace, refreshKey: subscriptionRefreshKey }}>
      <OfflineIndicator />
      {devBanner}
      <AppLayout subscriptionGuidance={isOwner ? subscription?.ownerGuidance : null}>
        {isOwner && accessOk && <OwnerOnboardingEntry key={user?._id} />}
        {restrictedWorkspace && blocksRestrictedRoute(pathname) ? <RestrictedOperationPage /> : <Switch>
          {user?.isSuperadmin === true && (
            <>
              <Route path="/admin/assessment-cleanup" component={AssessmentCleanupPage} />
              <Route path="/admin/giveaways" component={GiveawayOperatorPage} />
              <Route path="/admin/assessments/:attemptId" component={AssessmentResultDetailPage} />
              <Route path="/admin/assessments" component={AssessmentResultsPage} />
              <Route path="/admin/affiliates" component={AffiliateInvitesPage} />
              <Route path="/admin/companies/:companyId" component={SuperAdminPage} />
              <Route path="/admin/companies" component={SuperAdminPage} />
              <Route path="/admin/engagement" component={SuperAdminPage} />
              <Route path="/admin/billing" component={SuperAdminPage} />
              <Route path="/admin/subscription-health" component={SuperAdminPage} />
              <Route path="/admin" component={SuperAdminPage} />
            </>
          )}
          {isOwner ? (
            canBrowseRetained ? (
              <>
                <Route path="/" component={DashboardPage} />
                <Route path="/inventory-templates" component={InventoryTemplatesPage} />
                <Route path="/owner/settings/checklists" component={ChecklistLibraryPage} />
                <Route path="/owner/settings/property-standards" component={PropertyStandardsPage} />
                <Route path="/properties" component={PropertyListPage} />
                <Route path="/properties/new" component={PropertyFormPage} />
                <Route
                  path="/properties/:id/edit"
                  component={PropertyFormPage}
                />
                <Route path="/properties/:id" component={PropertyDetailPage} />
                <Route path="/employees/:id" component={WorkerDetailPage} />
                <Route path="/employees" component={EmployeeListPage} />
                <Route path="/jobs" component={JobListPage} />
                <Route path="/jobs/requests/:requestId" component={JobRequestDetailPage} />
                <Route path="/jobs/requests" component={JobRequestListPage} />
                <Route path="/jobs/new" component={JobFormPage} />
                <Route path="/jobs/quick" component={QuickJobPage} />
                <Route path="/jobs/:id/edit" component={JobFormPage} />
                <Route path="/jobs/:id/work/form" component={WorkerJobFormPage} />
                <Route path="/jobs/:id/work" component={WorkerJobDetailPage} />
                <Route path="/jobs/:id/form" component={WorkerJobFormPage} />
                <Route path="/jobs/:id" component={JobDetailPage} />
                <Route path="/calendar" component={CalendarPage} />
                <Route path="/red-flags" component={RedFlagsDashboard} />
                <Route path="/performance" component={PerformancePage} />
                <Route path="/analytics" component={AnalyticsPage} />
                <Route path="/financials" component={FinancialOverviewPage} />
                <Route path="/partners" component={PartnersPage} />
                <Route path="/requests/pipeline" component={PipelinePage} />
                <Route path="/walkthroughs/start" component={WalkthroughWorkspacePage} /><Route path="/walkthroughs/:walkthroughId" component={WalkthroughWorkspacePage} /><Route path="/estimates/quick" component={QuickEstimatePage} />
                <Route path="/estimates/saved/:estimateId" component={SavedEstimatesPage} />
                <Route path="/estimates/saved" component={SavedEstimatesPage} />
                <Route path="/requests/:id" component={RequestDetailPage} />
                <Route path="/requests" component={RequestListPage} />
                <Route path="/clients/:id" component={ClientRelationshipDetailPage} />
                <Route path="/clients" component={ClientRelationshipListPage} />
                <Route path="/commercial-invoices/:id" component={CommercialInvoiceDetailPage} />
                <Route path="/invoices/new" component={CreateInvoicePage} />
                <Route path="/invoices/:id" component={CommercialInvoiceDetailPage} />
                <Route path="/commercial-invoices" component={CommercialInvoiceListPage} />
                <Route path="/invoices" component={CommercialInvoiceListPage} />
                <Route path="/commercial-accounts/:id" component={CommercialAccountDetailPage} />
                <Route path="/commercial-accounts" component={CommercialAccountListPage} />
                <Route path="/feedback" component={FeedbackInboxPage} />
                <Route path="/cleaner-leads" component={CleanerLeadsPage} />
                <Route path="/audit-log" component={AuditLogPage} />
                <Route path="/subscribe" component={SubscribePage} />
                <Route path="/billing/success" component={BillingSuccessPage} />
                <Route path="/billing/cancel" component={BillingCancelPage} />
                <Route path="/site" component={SiteSetupPage} />
                <Route path="/owner/payments" component={PaymentsHubPage} />
                <Route path="/owner/cleaner-payments" component={CleanerPaymentsPage} />
                <Route path="/owner/settlements" component={SettlementsPage} />
                <Route path="/owner/settings/billing" component={StripeConnectPage} />
                <Route path="/owner/settings/archived-properties" component={ArchivedPropertiesPage} />
                <Route path="/owner/settings/onboarding" component={CompanyOnboardingDocumentsPage} />
                <Route path="/owner/settings/documents" component={CompanyDocumentsPage} />
                <Route path="/owner/settings/company" component={CompanyProfilePage} />
                <Route path="/owner/settings/add-ons" component={CompanyAddOnsPage} />
                <Route path="/owner/settings" component={OwnerSettingsPage} />
              </>
            ) : (
              <>
                <Route path="/subscribe" component={SubscribePage} />
                <Route path="/billing/success" component={BillingSuccessPage} />
                <Route path="/billing/cancel" component={BillingCancelPage} />
                <Route>
                  <Redirect to="/billing/recovery" />
                </Route>
              </>
            )
          ) : isManager ? (
            canBrowseRetained ? (
              <>
                <Route path="/" component={ManagerHomePage} />
                {user?.canManageSchedule && <Route path="/jobs/requests/:requestId" component={JobRequestDetailPage} />}
                {user?.canManageSchedule && <Route path="/jobs/requests" component={JobRequestListPage} />}
                {user?.canCreateJobs && <Route path="/jobs/new" component={JobFormPage} />}
                {user?.canCreateJobs && <Route path="/jobs/quick" component={QuickJobPage} />}
                {user?.canCreateJobs && <Route path="/jobs/:id/edit" component={JobFormPage} />}
                <Route path="/jobs/:id/work/form" component={WorkerJobFormPage} />
                <Route path="/jobs/:id/work" component={WorkerJobDetailPage} />
                <Route path="/jobs/:id/form" component={WorkerJobFormPage} />
                <Route path="/jobs/:id" component={ManagerJobDetailPage} />
                <Route path="/jobs" component={ManagerJobListPage} />
                <Route path="/red-flags" component={ManagerRedFlagsPage} />
                {user?.canManageSchedule && <Route path="/calendar" component={CalendarPage} />}
                {user?.canViewAnalytics && <Route path="/performance" component={PerformancePage} />}
                {user?.canViewAnalytics && <Route path="/analytics" component={AnalyticsPage} />}
                {user?.canViewFinancials && <Route path="/owner/payments" component={PaymentsHubPage} />}
                {user?.canViewFinancials && <Route path="/owner/cleaner-payments"><Redirect to="/owner/payments" /></Route>}
                {user?.canViewFinancials && <Route path="/financials" component={FinancialOverviewPage} />}
                {(user?.canManageInvoices || user?.canViewFinancials) && <Route path="/commercial-invoices/:id" component={CommercialInvoiceDetailPage} />}
                <Route path="/invoices/new" component={CreateInvoicePage} />
                {(user?.canManageInvoices || user?.canViewFinancials) && <Route path="/invoices/:id" component={CommercialInvoiceDetailPage} />}
                {(user?.canManageInvoices || user?.canViewFinancials) && <Route path="/commercial-invoices" component={CommercialInvoiceListPage} />}
                {(user?.canManageInvoices || user?.canViewFinancials) && <Route path="/invoices" component={CommercialInvoiceListPage} />}
                {user?.canManageClients && <Route path="/clients/:id" component={ClientRelationshipDetailPage} />}
                {(user?.canCreateJobs || user?.canManageSchedule || user?.canManageClients) && <Route path="/properties" component={PropertyListPage} />}
                {user?.canManageClients && <Route path="/properties/new" component={PropertyFormPage} />}
                {user?.canManageClients && <Route path="/properties/:id/edit" component={PropertyFormPage} />}
                {(user?.canCreateJobs || user?.canManageSchedule || user?.canManageClients) && <Route path="/properties/:id" component={PropertyDetailPage} />}
                {user?.canManageClients && <Route path="/clients" component={ClientRelationshipListPage} />}
                {user?.canManageSalesAndCommercial && <Route path="/requests/pipeline" component={PipelinePage} />}
                {user?.canManageSalesAndCommercial && <Route path="/walkthroughs/start" component={WalkthroughWorkspacePage} />}
                {user?.canManageSalesAndCommercial && <Route path="/walkthroughs/:walkthroughId" component={WalkthroughWorkspacePage} />}
                {user?.canManageSalesAndCommercial && <Route path="/estimates/quick" component={QuickEstimatePage} />}
                {user?.canManageSalesAndCommercial && <Route path="/estimates/saved/:estimateId" component={SavedEstimatesPage} />}
                {user?.canManageSalesAndCommercial && <Route path="/estimates/saved" component={SavedEstimatesPage} />}
                {user?.canManageSalesAndCommercial && <Route path="/requests/:id" component={RequestDetailPage} />}
                {user?.canManageSalesAndCommercial && <Route path="/requests" component={RequestListPage} />}
                {user?.canManageSalesAndCommercial && <Route path="/commercial-accounts/:id" component={CommercialAccountDetailPage} />}
                {user?.canManageSalesAndCommercial && <Route path="/commercial-accounts" component={CommercialAccountListPage} />}
                {user?.canManageTeam && <Route path="/employees" component={EmployeeListPage} />}
                {user?.canManageBusinessConfiguration && <Route path="/inventory-templates" component={InventoryTemplatesPage} />}
                {user?.canManageBusinessConfiguration && <Route path="/owner/settings/checklists" component={ChecklistLibraryPage} />}
                {user?.canManageBusinessConfiguration && <Route path="/owner/settings/property-standards" component={PropertyStandardsPage} />}
                {user?.canManageDocuments && <Route path="/owner/settings/onboarding" component={CompanyOnboardingDocumentsPage} />}
                {(user?.canManageDocuments || user?.canManageSalesAndCommercial) && <Route path="/owner/settings/documents" component={CompanyDocumentsPage} />}
                {user?.canManageBusinessConfiguration && <Route path="/owner/settings/add-ons" component={CompanyAddOnsPage} />}
              </>
            ) : (
              <Route>
                <SubscriptionInactive />
              </Route>
            )
          ) : isWorker ? (
            canBrowseRetained ? (
              <>
                <Route path="/" component={WorkerHomePage} />
                <Route path="/jobs/:id" component={WorkerJobDetailPage} />
                <Route path="/jobs/:id/form" component={WorkerJobFormPage} />
                <Route path="/jobs" component={WorkerJobListPage} />
                <Route path="/calendar" component={CalendarPage} />
                <Route path="/availability" component={AvailabilityPage} />
                <Route path="/payments" component={WorkerPaymentsPage} />
                <Route path="/settings" component={CleanerSettingsPage} />
              </>
            ) : (
              <Route>
                <SubscriptionInactive />
              </Route>
            )
          ) : isAffiliate ? (
            <>
              <Route path="/">
                <Redirect to="/affiliate" />
              </Route>
              <Route path="/affiliate/stripe/return" component={StripeReturnPage} />
              <Route path="/affiliate/stripe/refresh" component={StripeReturnPage} />
              <Route path="/affiliate/payout-request/:requestId" component={PayoutRequestPage} />
              <Route path="/affiliate" component={AffiliatePage} />
              <Route>
                <Redirect to="/affiliate" />
              </Route>
            </>
          ) : (
            /* Unknown role fallback - safe deny */
            <Route>
              <SubscriptionInactive />
            </Route>
          )}
          <Route path="/affiliate/stripe/return" component={StripeReturnPage} />
          <Route path="/affiliate/stripe/refresh" component={StripeReturnPage} />
          <Route path="/affiliate/payout-request/:requestId" component={PayoutRequestPage} />
          <Route path="/affiliate" component={AffiliatePage} />
          <Route path="/notifications" component={NotificationsPage} />
          <Route path="/manuals/:slug" component={ManualViewerPage} />
          <Route path="/manuals" component={ManualsPage} />
          <Route path="/invite/:token" component={AcceptInvitePage} />
          <Route path="/terms" component={TermsPage} />
          <Route path="/privacy" component={PrivacyPage} />
          <Route path="/contact" component={ContactPage} />
          <Route>
            <Redirect to="/" />
          </Route>
        </Switch>}
      </AppLayout>
      <Analytics />
      </WorkspaceRestrictionProvider>
    </ErrorBoundary>
  );
}
