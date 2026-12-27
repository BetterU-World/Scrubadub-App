import React from "react";
import { createRoot } from "react-dom/client";
import { Link, Route, Switch } from "wouter";
import { AppLayout } from "@/components/layout/AppLayout";
import { QuickEstimatePage } from "@/pages/owner/QuickEstimatePage";
import { SavedEstimatesPage } from "@/pages/owner/SavedEstimatesPage";
import { WalkthroughWorkspacePage } from "@/components/owner/WalkthroughWorkspacePage";
import { QuickEstimateEntry } from "@/components/owner/QuickEstimateEntry";
import i18n from "@/i18n";
import "@/index.css";
const locale =
  new URLSearchParams(location.search).get("lang") === "es" ? "es" : "en";
await i18n.changeLanguage(locale);
document.documentElement.lang = locale;
createRoot(document.getElementById("root")!).render(
  <AppLayout>
    <aside className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
      LOCAL VISUAL FIXTURE · Actual components and application shell · Mocked
      session/queries/persistence · No live backend
    </aside>
    <Switch>
      <Route path="/estimates/quick" component={QuickEstimatePage} />
      <Route
        path="/estimates/saved/:estimateId"
        component={SavedEstimatesPage}
      />
      <Route path="/estimates/saved" component={SavedEstimatesPage} />
      <Route path="/walkthroughs/start" component={WalkthroughWorkspacePage} />
      <Route
        path="/walkthroughs/:walkthroughId"
        component={WalkthroughWorkspacePage}
      />
      <Route>
        <h1 className="mb-4 text-2xl font-bold">Sales</h1>
        <QuickEstimateEntry />
        <p className="mt-4">
          <Link href="/estimates/saved">Resume saved work</Link>
        </p>
      </Route>
    </Switch>
  </AppLayout>,
);
