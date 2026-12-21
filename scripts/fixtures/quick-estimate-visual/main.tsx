import React from "react";
import { createRoot } from "react-dom/client";
import { Link, Route, Switch } from "wouter";
import { QuickEstimatePage } from "@/pages/owner/QuickEstimatePage";
import { SavedEstimatesPage } from "@/pages/owner/SavedEstimatesPage";
import { RequestListPage } from "@/pages/owner/RequestListPage";
import { SmartEstimateBuilder } from "@/components/owner/SmartEstimateBuilder";
import { OwnerDashboardPresentation } from "@/features/owner-dashboard/OwnerDashboardPresentation";
import { adaptProductionOwnerDashboard } from "@/features/owner-dashboard/ownerDashboardAdapter";
import i18n from "@/i18n";
import "@/index.css";
const lang = new URLSearchParams(location.search).get("lang") === "es" ? "es" : "en";
await i18n.changeLanguage(lang); document.documentElement.lang = lang;
const auth = { userId: "fixture-owner" as any, sessionToken: "local-fixture-only" };
createRoot(document.getElementById("root")!).render(<>
  <aside className="bg-amber-100 px-4 py-2 text-xs">Local visual fixture · simulated session and save · no backend persistence</aside>
  <header className="flex gap-4 border-b bg-white p-4"><strong>SCRUB</strong><Link href="/">Dashboard</Link><Link href="/requests">Requests</Link><a href={`?lang=${lang === "en" ? "es" : "en"}`}>{lang === "en" ? "Español" : "English"}</a></header>
  <main className="mx-auto max-w-6xl p-4 sm:p-6"><Switch>
    <Route path="/estimates/quick" component={QuickEstimatePage} />
    <Route path="/estimates/saved/:id" component={SavedEstimatesPage} />
    <Route path="/estimates/saved" component={SavedEstimatesPage} />
    <Route path="/requests/fixture-request"><SmartEstimateBuilder auth={auth} clientRequestId={"fixture-request" as any}
      proposalDirty={false} onClose={() => location.assign("/estimates/quick")} onReviewAddOns={() => {}} onApplied={() => {}} /></Route>
    <Route path="/requests" component={RequestListPage} />
    <Route><OwnerDashboardPresentation interactionMode="production" model={adaptProductionOwnerDashboard({ firstName: "Ana", companyName: "Bright Harbor — Visual Fixture", stats: undefined })} /></Route>
  </Switch></main>
</>);
