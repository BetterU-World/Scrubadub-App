import { parseTestimonialOptions } from "../../../shared/testimonialDisplay";
import React from "react";
import { createRoot } from "react-dom/client";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import {
  TestimonialPublicPage,
  TestimonialDisplay,
} from "./TestimonialDisplay";
// Deliberately isolated: no App, auth/session/storage, analytics or service worker.
document.documentElement.lang =
  parseTestimonialOptions(location.search)?.lang ?? "en";
const url = import.meta.env.VITE_CONVEX_URL;
createRoot(document.getElementById("root")!).render(
  url ? (
    <ConvexProvider client={new ConvexReactClient(url)}>
      <TestimonialPublicPage />
    </ConvexProvider>
  ) : (
    <TestimonialDisplay
      data={null}
      lang={document.documentElement.lang as "en" | "es"}
    />
  ),
);
