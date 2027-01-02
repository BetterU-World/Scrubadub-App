import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  getMobileNavItemsForRole,
  getMoreNavItemsForRole,
  getNavSectionsForRole,
  isMoreNavActive,
  isNavItemActive,
  ownerSections,
} from "./navigation";

const hrefs = (items: { href: string }[]) => items.map((item) => item.href);

describe("role mobile navigation", () => {
  it("selects the approved visible destinations without overflow", () => {
    expect(hrefs(getMobileNavItemsForRole("owner"))).toEqual([
      "/",
      "/jobs",
      "/requests",
      "/properties",
    ]);
    expect(hrefs(getMobileNavItemsForRole("manager"))).toEqual([
      "/",
      "/jobs",
      "/red-flags",
    ]);
    expect(hrefs(getMobileNavItemsForRole("manager", false, true))).toContain("/calendar");
    expect(hrefs(getMobileNavItemsForRole("cleaner"))).toEqual([
      "/",
      "/jobs",
      "/availability",
    ]);
    expect(hrefs(getMobileNavItemsForRole("maintenance"))).toEqual([
      "/",
      "/jobs",
      "/availability",
    ]);
    expect(getMobileNavItemsForRole("affiliate")).toEqual([]);
  });

  it("derives More from the same permission-filtered configuration", () => {
    expect(hrefs(getMoreNavItemsForRole("owner"))).toContain("/calendar");
    expect(hrefs(getMoreNavItemsForRole("owner"))).toContain("/clients");
    expect(hrefs(getMoreNavItemsForRole("cleaner"))).toContain("/payments");
    expect(hrefs(getMoreNavItemsForRole("cleaner"))).toContain("/calendar");
    expect(getMoreNavItemsForRole("owner").find((item) => item.href === "/manuals")?.labelKey).toBe("learningCenter.title");
    for (const role of ["manager", "cleaner", "maintenance"]) {
      expect(getMoreNavItemsForRole(role).find((item) => item.href === "/manuals")?.labelKey).toBe("nav.manuals");
    }

    const withoutCapability = getNavSectionsForRole("manager", false).flatMap(
      (section) => hrefs(section.items)
    );
    const withCapability = getNavSectionsForRole("manager", true).flatMap(
      (section) => hrefs(section.items)
    );
    expect(withoutCapability).not.toContain("/owner/settings/add-ons");
    expect(withCapability).toContain("/owner/settings/add-ons");
  });

  it("maps delegated Manager administration independently", () => {
    const delegated = hrefs(getMoreNavItemsForRole("manager", false, false, true, true, true, true));
    expect(delegated).toEqual(expect.arrayContaining([
      "/clients", "/requests", "/commercial-accounts", "/employees",
      "/owner/settings/documents", "/owner/settings/onboarding",
    ]));
    expect(delegated).not.toContain("/inventory-templates");
    expect(delegated).not.toContain("/owner/settings/add-ons");
    expect(delegated).not.toContain("/owner/settings/checklists");
    expect(delegated).not.toContain("/owner/settings/property-standards");

    const configurationOnly = hrefs(getMoreNavItemsForRole("manager", true));
    expect(configurationOnly).toEqual(expect.arrayContaining([
      "/inventory-templates", "/owner/settings/add-ons",
      "/owner/settings/checklists",
    ]));
    expect(configurationOnly).not.toContain("/clients");
    expect(configurationOnly).toContain("/owner/settings/property-standards");
    expect(configurationOnly).not.toContain("/properties");

    const salesOnly = hrefs(getMoreNavItemsForRole("manager", false, false, false, true));
    expect(salesOnly).toContain("/owner/settings/documents");
    expect(salesOnly).not.toContain("/owner/settings/onboarding");
    const documentsOnly = hrefs(getMoreNavItemsForRole("manager", false, false, false, false, false, true));
    expect(documentsOnly).toContain("/owner/settings/documents");
    expect(documentsOnly).toContain("/owner/settings/onboarding");
    expect(documentsOnly).not.toContain("/requests");
  });

  it("shows Properties for any operational read capability without showing Clients", () => {
    const entries = (canCreateJobs: boolean, canManageSchedule: boolean, canManageClients: boolean) =>
      hrefs(getNavSectionsForRole("manager", false, canManageSchedule, canManageClients, false, false, false, false, false, false, canCreateJobs).flatMap(section => section.items));
    expect(entries(false, false, false)).not.toContain("/properties");
    for (const permissions of [[true, false, false], [false, true, false], [false, false, true]] as const) {
      expect(entries(permissions[0], permissions[1], permissions[2])).toContain("/properties");
    }
    expect(entries(true, false, false)).not.toContain("/clients");
    expect(entries(false, true, false)).not.toContain("/clients");
    expect(entries(false, false, true)).toContain("/clients");
  });

  it("uses the canonical Financials route only for financial visibility", () => {
    const financialOnly = hrefs(getMoreNavItemsForRole(
      "manager", false, false, false, false, false, false, true, false, false
    ));
    const invoicesOnly = hrefs(getMoreNavItemsForRole(
      "manager", false, false, false, false, false, false, false, true, false
    ));
    const withoutFinancials = hrefs(getMoreNavItemsForRole("manager"));

    expect(financialOnly).toContain("/financials");
    expect(invoicesOnly).toContain("/commercial-invoices");
    expect(invoicesOnly).not.toContain("/financials");
    expect(withoutFinancials).not.toContain("/financials");
    expect(hrefs(ownerSections.flatMap((section) => section.items))).toContain("/financials");
  });

  it("matches route families on path boundaries", () => {
    const jobs = ownerSections[0].items.find((item) => item.href === "/jobs")!;
    const root = ownerSections[0].items.find((item) => item.href === "/")!;

    expect(isNavItemActive(jobs, "/jobs/new")).toBe(true);
    expect(isNavItemActive(jobs, "/jobs/job-123/edit")).toBe(true);
    expect(isNavItemActive(jobs, "/jobsite")).toBe(false);
    expect(isNavItemActive(root, "/")).toBe(true);
    expect(isNavItemActive(root, "/jobs")).toBe(false);
  });

  it("supports declarative aliases and More active state", () => {
    const payments = ownerSections[1].items.find(
      (item) => item.href === "/owner/payments"
    )!;
    expect(isNavItemActive(payments, "/owner/cleaner-payments")).toBe(true);
    expect(isNavItemActive(payments, "/owner/settlements")).toBe(true);
    expect(isMoreNavActive("/calendar", "owner")).toBe(true);
    expect(isMoreNavActive("/jobs/job-123", "owner")).toBe(false);
    expect(isMoreNavActive("/admin", "owner", false, true)).toBe(true);
    expect(isMoreNavActive("/terms", "owner")).toBe(false);
  });

  it("keeps the More control accessible", () => {
    const mobileNavSource = readFileSync(
      resolve(process.cwd(), "packages/frontend/src/components/layout/MobileNav.tsx"),
      "utf8"
    );
    const layoutSource = readFileSync(
      resolve(process.cwd(), "packages/frontend/src/components/layout/AppLayout.tsx"),
      "utf8"
    );
    const sidebarSource = readFileSync(
      resolve(process.cwd(), "packages/frontend/src/components/layout/Sidebar.tsx"),
      "utf8"
    );

    expect(mobileNavSource).toContain('aria-current={isActive ? "page" : undefined}');
    expect(mobileNavSource).toContain('aria-current={moreIsActive ? "page" : undefined}');
    expect(mobileNavSource).toContain('aria-controls="mobile-navigation"');
    expect(mobileNavSource).toContain("aria-expanded={menuOpen}");
    expect(mobileNavSource).not.toContain("overflow-x-auto");
    expect(layoutSource).toContain("menuTriggerRef.current = trigger");
    expect(layoutSource).toContain("hasMobileNavigation && (");
    expect(sidebarSource).toContain("triggerRef?.current?.focus()");
  });
});

describe("Company Services discovery", () => {
 it("uses desktop and mobile More navigation with the business configuration permission", () => {
  const all = (role: string, allowed = false) => getNavSectionsForRole(role, allowed).flatMap(s => s.items).map(i => i.href);
  expect(all("owner")).toContain("/owner/settings/services");
  expect(all("manager", true)).toContain("/owner/settings/services");
  expect(all("manager")).not.toContain("/owner/settings/services");
  expect(hrefs(getMoreNavItemsForRole("owner"))).toContain("/owner/settings/services");
  expect(hrefs(getMoreNavItemsForRole("manager", true))).toContain("/owner/settings/services");
 });
});
