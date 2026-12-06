import React from "react";
import { createRoot } from "react-dom/client";
import i18n from "../../../packages/frontend/src/i18n";
import { ConnectTestimonials } from "../../../packages/frontend/src/components/owner/ConnectTestimonials";
import "../../../packages/frontend/src/index.css";
void i18n
  .changeLanguage(new URLSearchParams(location.search).get("lang") ?? "en")
  .then(() =>
    createRoot(document.getElementById("root")!).render(
      <ConnectTestimonials />,
    ),
  );
