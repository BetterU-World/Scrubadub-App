import { useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
const key =
  "phase41-builder-" + new URLSearchParams(location.search).get("case");
const rows = [
  {
    id: "a",
    rating: 5,
    comment: "First synthetic testimonial",
    displayName: "A. Customer",
    createdAt: 2,
  },
  {
    id: "b",
    rating: 4,
    comment: "Second synthetic testimonial",
    displayName: "B. Customer",
    createdAt: 1,
  },
];
let site = JSON.parse(localStorage.getItem(key) ?? "null") ?? {
  slug: "synthetic-cleaning",
  templateId: "A",
  brandName: "Synthetic Cleaning",
  bio: "Synthetic cleaning services",
  serviceArea: "Tampa",
  isPublished: true,
  services: ["Home cleaning"],
  sections: [],
  publicRequestToken: "synthetic-request",
};
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
const mutations = new Map();
export function useQuery(ref: any, args: any) {
  useSyncExternalStore(subscribe, () => version);
  if (args === "skip") return undefined;
  switch (getFunctionName(ref)) {
    case "queries/companySites:getMySite":
      return site;
    case "testimonialSelections:options":
      return { available: true, items: rows };
    case "queries/companySites:getPreviewContent":
      return {
        addOns: [],
        reviews: args.includeReviews
          ? args.testimonialSelection === null ||
            args.testimonialSelection === undefined
            ? rows
            : args.testimonialSelection
                .map((id: string) => rows.find((r) => r.id === id))
                .filter(Boolean)
          : [],
      };
    case "queries/companySites:getPublicIntakeLinks":
      return {
        token: "synthetic-request",
        slug: site.slug,
        companyName: site.brandName,
        websitePublished: true,
        applicationsEnabled: false,
      };
    case "micrositeResources:list":
      return [];
    default:
      return undefined;
  }
}
export function useMutation(ref: any) {
  const name = getFunctionName(ref);
  if (!mutations.has(name))
    mutations.set(name, async (args: any) => {
      if (name === "mutations/companySites:upsertSite") {
        site = {
          ...site,
          ...args,
          testimonialSelection: args.testimonialSelection ?? undefined,
        };
        localStorage.setItem(key, JSON.stringify(site));
        (window as any).qaSaved = site;
        version++;
        listeners.forEach((f) => f());
        return "site";
      }
      return {};
    });
  return mutations.get(name);
}
export const useAction = useMutation;
