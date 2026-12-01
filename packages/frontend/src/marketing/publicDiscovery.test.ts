// @vitest-environment jsdom
import { act, createElement as h, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { getShowcasePage } from "../demo/showcaseRegistry";
import { RESERVED_SLUGS as clientHostReservations } from "../../api/_miniSiteRuntime";
import { RESERVED_SLUGS as tenantReservations } from "../../../../convex/lib/slugs";
import {
  capabilityIds,
  getCapabilityShowcasePath,
  getProposedCapabilityPath,
  getPublicCapabilities,
  industrySolutions,
  isPublicAvailability,
} from "./productRegistry";

test("projects only qualified, public facts and verifies demo destinations against the Showcase registry", () => {
  const capabilities = getPublicCapabilities();
  expect(capabilities.map(({ id }) => id)).toEqual(capabilityIds);
  expect(new Set(capabilityIds).size).toBe(10);
  expect(Object.keys(industrySolutions)).toHaveLength(3);
  expect(isPublicAvailability("planned")).toBe(false);
  expect(isPublicAvailability("unverified")).toBe(false);
  expect(isPublicAvailability("released")).toBe(true);
  expect(isPublicAvailability("limited")).toBe(true);

  for (const capability of capabilities) {
    expect(capability.description.trim()).not.toBe("");
    expect(capability.functions.length).toBeGreaterThan(0);
    expect(capability.pillars.length).toBeGreaterThan(0);
    expect(capability.audiences.every((audience) => audience in industrySolutions)).toBe(true);
    expect(capability.related.every((id) => capabilities.some((item) => item.id === id))).toBe(true);
    expect(capability).not.toHaveProperty("sourceReferences");
    expect(capability).not.toHaveProperty("showcasePath");
    if (capability.availability === "limited") expect(capability.limitations.trim()).not.toBe("");
    expect(getCapabilityShowcasePath(capability.id, false)).toBeUndefined();

    const path = getCapabilityShowcasePath(capability.id, true);
    if (path) {
      const [, , , persona, ...segments] = path.split("/");
      if (persona !== "owner" && persona !== "worker" && persona !== "client") {
        throw new Error(`Invalid Showcase persona in ${path}`);
      }
      expect(getShowcasePage(persona, `/${segments.join("/")}`)?.availability).toBe("implemented");
    }
  }
});

test("the proposed namespace does not imply ownership of a tenant slug", () => {
  for (const slug of ["platform", "solutions"]) {
    expect(tenantReservations.has(slug)).toBe(false);
    expect(clientHostReservations.has(slug)).toBe(false);
  }
  expect(getProposedCapabilityPath("property-management")).toBe("/platform/property-management");

  for (const slug of [
    "cleaning-business-software",
    "airbnb-cleaning-software",
    "cleaning-company-management-software",
    "cleaning-checklist-app",
    "janitorial-software",
    "maid-service-software",
    "commercial-cleaning-software",
    "house-cleaning-business-software",
  ]) {
    expect(tenantReservations.has(slug)).toBe(true);
    expect(clientHostReservations.has(slug)).toBe(true);
  }
});

const title = "SCRUB Showcase | Cleaning business management software";
const description = "Explore how cleaning businesses use SCRUB to schedule jobs and manage properties.";

function RenderingProof() {
  const [expanded, setExpanded] = useState(false);
  const scheduling = getPublicCapabilities().find(({ id }) => id === "scheduling-and-jobs");
  if (!scheduling) throw new Error("Scheduling is required in the rendering proof");

  return h("main", null,
    h("h1", null, "Explore how SCRUB supports cleaning businesses"),
    h("h2", null, scheduling.name),
    h("p", null, scheduling.description),
    h("a", { href: "/showcase" }, "Explore the Showcase"),
    h("section", null,
      h("h2", null, "How do rental events become cleaning jobs?"),
      h("p", null, scheduling.limitations),
      h("button", {
        type: "button",
        "aria-expanded": expanded,
        "aria-controls": "workflow-example",
        onClick: () => setExpanded(!expanded),
      }, "Show workflow example"),
      h("p", { id: "workflow-example", hidden: !expanded }, "Review a guest event and assign a cleaner after the job is created."),
    ),
  );
}

test("initial HTML has page metadata and useful content and the same React tree hydrates", async () => {
  const serverDocument = renderToString(h("html", { lang: "en" },
    h("head", null,
      h("title", null, title),
      h("meta", { name: "description", content: description }),
      h("link", { rel: "canonical", href: "https://scrubscrubscrub.com/showcase" }),
    ),
    h("body", null, h("div", { id: "proof-root" }, h(RenderingProof))),
  ));
  const initialDocument = new DOMParser().parseFromString(`<!doctype html>${serverDocument}`, "text/html");
  expect(initialDocument.title).toBe(title);
  expect(initialDocument.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(description);
  expect(initialDocument.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://scrubscrubscrub.com/showcase");
  expect(initialDocument.querySelector("h1")?.textContent).toContain("cleaning businesses");
  expect(initialDocument.querySelector('a[href="/showcase"]')).not.toBeNull();
  expect(initialDocument.querySelector("section p:not([hidden])")?.textContent).toContain("iCal");
  expect(initialDocument.body.textContent).not.toContain("pages/owner/");

  const container = initialDocument.getElementById("proof-root")!;
  const heading = container.querySelector("h1");
  const onRecoverableError = vi.fn();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    const root = hydrateRoot(container, h(RenderingProof), { onRecoverableError });
    try {
      await act(async () => {});
      expect(container.querySelector("h1")).toBe(heading);
      const button = container.querySelector("button")!;
      await act(async () => button.click());
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(container.querySelector("#workflow-example")?.hasAttribute("hidden")).toBe(false);
      expect(onRecoverableError).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
