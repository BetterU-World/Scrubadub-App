import React from "react";
import { createRoot } from "react-dom/client";
import i18n from "../../../packages/frontend/src/i18n";
import { ResidentialSchedulesPanel } from "../../../packages/frontend/src/components/owner/ResidentialSchedulesPanel";
import "../../../packages/frontend/src/index.css";
void i18n
  .changeLanguage(new URLSearchParams(location.search).get("lang") ?? "en")
  .then(() => {
    (window as any).qaText = (key: string, args?: any) => i18n.t(key, args);
    createRoot(document.getElementById("root")!).render(
      <main className="min-h-screen bg-gray-50 p-4 sm:p-8 max-w-5xl mx-auto">
        <p className="mb-4 text-xs">
          Synthetic browser fixture — no backend writes
        </p>
        <ResidentialSchedulesPanel />
      </main>,
    );
  });
