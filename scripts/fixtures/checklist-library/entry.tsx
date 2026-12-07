import { CompanyAddOnsPage } from "../../../packages/frontend/src/pages/owner/CompanyAddOnsPage";
import React from "react";
import { createRoot } from "react-dom/client";
import { Route, Router } from "wouter";
import i18n from "../../../packages/frontend/src/i18n";
import { ChecklistLibraryPage } from "../../../packages/frontend/src/pages/owner/ChecklistLibraryPage";
import { CleaningFormPage } from "../../../packages/frontend/src/pages/cleaner/CleaningFormPage";
import { PropertyStandardsPanel } from "../../../packages/frontend/src/components/checklists/PropertyStandardsPanel";
import { JobRequirementsPanel } from "../../../packages/frontend/src/components/checklists/JobRequirementsPanel";
import { FeedbackProvider } from "../../../packages/frontend/src/components/ui/FeedbackProvider";
import "../../../packages/frontend/src/index.css";

const worker = new URLSearchParams(location.search).get("view") === "worker";
const propertyExperience = new URLSearchParams(location.search).get("view") === "property";
void i18n.changeLanguage(new URLSearchParams(location.search).get("lang") ?? "en").then(() => {
  (window as any).qaText = (key: string) => i18n.t(key);
  createRoot(document.getElementById("root")!).render(<div className="min-h-screen bg-gray-50 px-4 py-6 sm:px-8"><FeedbackProvider>
    {new URLSearchParams(location.search).get("view") === "addons" ? <CompanyAddOnsPage /> : worker ? <Router hook={() => ["/jobs/job/form", () => {}]}><Route path="/jobs/:id/form"><CleaningFormPage /></Route></Router> : propertyExperience ? <div className="mx-auto max-w-3xl space-y-8"><div className="card"><h1 className="text-2xl font-bold mb-5">Harbor office</h1><PropertyStandardsPanel propertyId={"property" as any} propertyName="Harbor office" active /></div><div id="scheduled-requirements"><JobRequirementsPanel jobId={"job" as any} status="scheduled" hasForm={false} /></div></div> : <ChecklistLibraryPage />}
  </FeedbackProvider></div>);
});
