import React from "react";
import { createRoot } from "react-dom/client";
import { Route, Router } from "wouter";
import i18n from "../../../packages/frontend/src/i18n";
import { ChecklistLibraryPage } from "../../../packages/frontend/src/pages/owner/ChecklistLibraryPage";
import { CleaningFormPage } from "../../../packages/frontend/src/pages/cleaner/CleaningFormPage";
import { FeedbackProvider } from "../../../packages/frontend/src/components/ui/FeedbackProvider";
import "../../../packages/frontend/src/index.css";

const worker = new URLSearchParams(location.search).get("view") === "worker";
void i18n.changeLanguage(new URLSearchParams(location.search).get("lang") ?? "en").then(() => {
  (window as any).qaText = (key: string) => i18n.t(key);
  createRoot(document.getElementById("root")!).render(<div className="min-h-screen bg-gray-50 px-4 py-6 sm:px-8"><FeedbackProvider>
    {worker ? <Router hook={() => ["/jobs/job/form", () => {}]}><Route path="/jobs/:id/form"><CleaningFormPage /></Route></Router> : <ChecklistLibraryPage />}
  </FeedbackProvider></div>);
});
