import React from "react";
import { createRoot } from "react-dom/client";
import i18n from "../../../packages/frontend/src/i18n";
import { QualityInspectionPanel } from "../../../packages/frontend/src/components/checklists/QualityInspectionPanel";
import { QualityStandardsPanel } from "../../../packages/frontend/src/components/checklists/QualityStandardsPanel";
import { state, useVersion } from "./state";
import "../../../packages/frontend/src/index.css";
function App() {
  useVersion();
  return (
    <main className="mx-auto max-w-4xl p-4 space-y-4">
      <p className="text-xs text-gray-500">
        Synthetic quality-inspection fixture — no live backend or production
        writes
      </p>
      <aside className="rounded border p-3 text-sm" data-execution>
        Original cleaner evidence: Avery · completed · photo retained · 48
        minutes
      </aside>
      {state.mode === "company" ? (
        <QualityStandardsPanel />
      ) : state.mode === "property" ? (
        <QualityStandardsPanel propertyId={"property" as any} />
      ) : (
        <QualityInspectionPanel key={state.actor} jobId={"job" as any} />
      )}
    </main>
  );
}
void i18n
  .changeLanguage(new URLSearchParams(location.search).get("lang") ?? "en")
  .then(() => {
    (window as any).qaText = (key: string, args?: any) => i18n.t(key, args);
    createRoot(document.getElementById("root")!).render(<App />);
  });
