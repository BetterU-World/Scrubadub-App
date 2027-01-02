import React from "react";
import { createRoot } from "react-dom/client";
import { Route } from "wouter";
import { PublicRequestPage } from "@/pages/public/PublicRequestPage";
import { CompanyServicesPage } from "@/pages/owner/CompanyServicesPage";
import { StructuredIntakeDetails } from "@/components/owner/StructuredIntakeDetails";
import { WorkspaceEditor } from "@/components/owner/EstimatingWorkspace";
import { reported, workRow } from "./guided";
import i18n from "@/i18n";
import "@/index.css";
const params = new URLSearchParams(location.search);
await i18n.changeLanguage(params.get("lang") === "es" ? "es" : "en");
createRoot(document.getElementById("root")!).render(
  location.pathname === "/owner/request" ? (
    <main className="mx-auto max-w-4xl space-y-4 p-4">
      <h1 className="text-2xl font-bold">{i18n.t("guided.reported")}</h1>
      <section className="card">
        <StructuredIntakeDetails intake={reported} />
      </section>
    </main>
  ) : location.pathname === "/owner/workspace" ? (
    <main className="min-h-screen bg-gray-50 p-4">
      <WorkspaceEditor
        auth={{ userId: "local-owner" as any, sessionToken: "loopback-only" }}
        row={workRow}
        onSaved={() => {}}
      />
    </main>
  ) : location.pathname.startsWith("/owner/") ? (
    <main className="min-h-screen bg-gray-50 p-4 sm:p-6">
      <CompanyServicesPage />
    </main>
  ) : (
    <Route path="/r/:token" component={PublicRequestPage} />
  ),
);
