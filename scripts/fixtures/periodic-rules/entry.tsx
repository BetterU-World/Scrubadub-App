import React from "react";
import { createRoot } from "react-dom/client";
import { Route, Router, Switch } from "wouter";
import i18n from "../../../packages/frontend/src/i18n";
import { ResidentialSchedulesPanel } from "../../../packages/frontend/src/components/owner/ResidentialSchedulesPanel";
import { CleaningFormPage } from "../../../packages/frontend/src/pages/cleaner/CleaningFormPage";
import { JobRequirementsPanel } from "../../../packages/frontend/src/components/checklists/JobRequirementsPanel";
import { FeedbackProvider } from "../../../packages/frontend/src/components/ui/FeedbackProvider";
import "../../../packages/frontend/src/index.css";
void i18n
  .changeLanguage(new URLSearchParams(location.search).get("lang") ?? "en")
  .then(() => {
    (window as any).qaText = (key: string, args?: any) => i18n.t(key, args);
    createRoot(document.getElementById("root")!).render(
      <div className="min-h-screen bg-gray-50 p-4 sm:p-8 max-w-5xl mx-auto">
        <FeedbackProvider>
          {new URLSearchParams(location.search).get("view") === "worker" ? (
            <Router hook={() => ["/jobs/job/form", () => {}]}>
              <Route path="/jobs/:id/form">
                <CleaningFormPage />
              </Route>
            </Router>
          ) : (
            <Switch>
              <Route path="/jobs/:id">
                <JobRequirementsPanel
                  jobId={"job" as any}
                  status="scheduled"
                  hasForm={false}
                />
              </Route>
              <Route>
                <ResidentialSchedulesPanel />
              </Route>
            </Switch>
          )}
        </FeedbackProvider>
      </div>,
    );
  });
