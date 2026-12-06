import React from "react";
import { createRoot } from "react-dom/client";
import i18n from "../../../packages/frontend/src/i18n";
import { SiteSetupPage } from "../../../packages/frontend/src/pages/owner/SiteSetupPage";
import "../../../packages/frontend/src/index.css";
void i18n
  .changeLanguage(new URLSearchParams(location.search).get("lang") ?? "en")
  .then(() => {
    (window as any).qaStrings = {
      preview: i18n.t("miniSiteSections.preview"),
      mode: i18n.t("testimonialPicker.selected"),
      empty: i18n.t("testimonialPicker.empty"),
    };
    createRoot(document.getElementById("root")!).render(<SiteSetupPage />);
  });
