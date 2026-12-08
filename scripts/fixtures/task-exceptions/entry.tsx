import { JobTaskExceptions } from "../../../packages/frontend/src/components/checklists/TaskExceptions";
import React from "react";
import { createRoot } from "react-dom/client";
import { Route, Router } from "wouter";
import i18n from "../../../packages/frontend/src/i18n";
import { CleaningFormPage } from "../../../packages/frontend/src/pages/cleaner/CleaningFormPage";
import { TaskContributions } from "../../../packages/frontend/src/components/checklists/TaskContributions";
import { FeedbackProvider } from "../../../packages/frontend/src/components/ui/FeedbackProvider";
import { currentActor, state, useVersion, names } from "./state";
import "../../../packages/frontend/src/index.css";
function App() {
  useVersion();
  const actor = currentActor();
  return (
    <main className="max-w-3xl mx-auto p-4 min-w-0">
      <p className="text-xs mb-3">
        Synthetic task-exception fixture — {names[actor]} — no production writes
      </p>
      <FeedbackProvider>
        {actor === "owner" ? (
          <section>
            <h1 className="font-semibold">Reviewer</h1>
            <JobTaskExceptions jobId={"job" as any} />
            {state.items.map((item: any) => (
              <TaskContributions key={item._id} item={item} />
            ))}
          </section>
        ) : (
          <Router hook={() => ["/jobs/job/form", () => {}]}>
            <Route path="/jobs/:id/form">
              <CleaningFormPage key={actor} />
            </Route>
          </Router>
        )}
      </FeedbackProvider>
    </main>
  );
}
void i18n
  .changeLanguage(new URLSearchParams(location.search).get("lang") ?? "en")
  .then(() => {
    (window as any).qaText = (key: string, args?: any) => i18n.t(key, args);
    createRoot(document.getElementById("root")!).render(<App />);
  });
