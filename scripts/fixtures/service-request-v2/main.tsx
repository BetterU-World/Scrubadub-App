import React from "react";
import { createRoot } from "react-dom/client";
import { Route } from "wouter";
import { PublicRequestPage } from "@/pages/public/PublicRequestPage";
import { CompanyServicesPage } from "@/pages/owner/CompanyServicesPage";
import i18n from "@/i18n";
import "@/index.css";
const params = new URLSearchParams(location.search);
await i18n.changeLanguage(params.get("lang") === "es" ? "es" : "en");
createRoot(document.getElementById("root")!).render(location.pathname.startsWith("/owner/")
  ? <main className="min-h-screen bg-gray-50 p-4 sm:p-6"><CompanyServicesPage /></main>
  : <Route path="/r/:token" component={PublicRequestPage} />);
