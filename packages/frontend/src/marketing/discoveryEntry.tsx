import { StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { PublicDiscoveryPage } from "./PublicDiscoveryPage";
import { resolvePublicDiscoveryRoute } from "./publicDiscoveryRoutes";
import "../index.css";
import { registerServiceWorker } from "../lib/registerServiceWorker";

const route = resolvePublicDiscoveryRoute(window.location.pathname);
const root = document.getElementById("root");
const footerYear = Number(root?.dataset.footerYear);

if (root && route && Number.isInteger(footerYear)) {
  hydrateRoot(root, <StrictMode><PublicDiscoveryPage route={route} footerYear={footerYear} /></StrictMode>);
}

registerServiceWorker();
