import React, { useLayoutEffect } from "react";
import ReactDOM from "react-dom/client";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import * as Sentry from "@sentry/react";
import { Analytics } from "@vercel/analytics/react";

import App from "./App";
import "./index.css";
import "./i18n";
import { FeedbackProvider } from "./components/ui/FeedbackProvider";
import { DemoApp } from "./demo/DemoApp";
import { shouldRenderDemoApp } from "./demo/demoRoute";
import { ShowcaseEntryPage } from "./pages/demo/ShowcaseEntryPage";
import { EnvironmentBanner } from "./components/shared/EnvironmentBanner";
import { ErrorBoundary } from "./components/shared/ErrorBoundary";
import { StaffSessionRecovery } from "./components/shared/StaffSessionRecovery";
import { resolvePublicDiscoveryRoute } from "./marketing/publicDiscoveryRoutes";
import { registerServiceWorker } from "./lib/registerServiceWorker";

function removePublicSnapshot() {
  document.getElementById("public-app-snapshot")?.remove();
}

function AppHandoff() {
  useLayoutEffect(removePublicSnapshot, []);
  return <StaffSessionRecovery><App /></StaffSessionRecovery>;
}

const showcaseEntry = window.location.pathname === "/showcase";
const discoveryRoute = resolvePublicDiscoveryRoute(window.location.pathname);
const demoMode = shouldRenderDemoApp(
  window.location.pathname,
  import.meta.env.VITE_ENABLE_DEMO_MODE,
);

if (discoveryRoute) {
  const root = ReactDOM.createRoot(document.getElementById("root")!);
  void import("./marketing/PublicDiscoveryPage").then(({ PublicDiscoveryPage, applyPublicDiscoveryMetadata }) => {
    applyPublicDiscoveryMetadata(document, discoveryRoute);
    root.render(<React.StrictMode><PublicDiscoveryPage route={discoveryRoute} /></React.StrictMode>);
  }).catch(() => {
    root.render(<main><h1>Page temporarily unavailable</h1><a href="/">Return to SCRUB</a></main>);
  });
} else if (showcaseEntry) {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <Analytics />
      <ShowcaseEntryPage />
    </React.StrictMode>,
  );
} else if (demoMode) {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <DemoApp />
    </React.StrictMode>,
  );
} else {
  const sentryDsn = import.meta.env.VITE_SENTRY_DSN;
  if (sentryDsn) {
    Sentry.init({
      dsn: sentryDsn,
      environment: import.meta.env.MODE,
      sampleRate: 1.0,
      // Keep noise low — only unhandled errors + explicit captures
    });
  }

  const convexUrl = import.meta.env.VITE_CONVEX_URL;
  if (!convexUrl) {
    removePublicSnapshot();
    document.getElementById("root")!.innerHTML =
      '<div style="font-family:system-ui;padding:2rem">' +
      "<h1>Missing VITE_CONVEX_URL</h1>" +
      "<p>Run <code>npx convex dev</code> from the repo root to generate " +
      "<code>.env.local</code>, then restart Vite.</p></div>";
  } else {
    const convex = new ConvexReactClient(convexUrl);

    ReactDOM.createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <EnvironmentBanner />
        <ConvexProvider client={convex}>
          <FeedbackProvider>
            <ErrorBoundary>
              <AppHandoff />
            </ErrorBoundary>
          </FeedbackProvider>
        </ConvexProvider>
      </React.StrictMode>,
    );
  }
}

// Register service worker for PWA (production only)
if (!demoMode) registerServiceWorker();
