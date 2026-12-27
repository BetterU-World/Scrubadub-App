// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "./i18n/en/common.json";
import es from "./i18n/es/common.json";

let failure: Error | null;
let onboardingFailure: { query: "preferences" | "progress"; error: Error } | undefined;
let role: "owner" | "manager" | "cleaner" | "maintenance" = "owner";
let salesCapability = false;
let language: "en" | "es" = "en";
let preferences: Record<string, unknown> | undefined;
let sessionState: "pending" | "invalid" | "valid";
let billing: any = { subscriptionStatus: "active" };
const recovery = vi.hoisted(() => ({ get: vi.fn() }));
const calls: string[] = [];
const layoutGuidance: unknown[] = [];
vi.mock("convex/react", () => ({
  useQuery: (reference: any, args: any) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(reference); calls.push(name);
    if (name === "authQueries:getCurrentUser") {
      if (sessionState === "pending") return undefined;
      if (sessionState === "invalid") return null;
      return { _id: "staff", companyId: "company", name: "Test Staff", companyName: "Test Company", role, status: "active", isSuperadmin: false, canManageSalesAndCommercial: salesCapability };
    }
    if (name === "queries/dashboard:getStats") return undefined;
    // This auth fixture does not enable the optional estimate entry point.
    if (name === "queries/smartEstimatePreview:quickAccess") return false;
    if (["queries/jobs:getForManager", "queries/jobs:getForCleaner", "queries/teams:listMyTeams"].includes(name)) return [];
    if (name === "queries/workers:getWorkerProfileForUser") return null;
    if (name === "queries/notifications:unreadCount") return 0;
    if (name === "queries/manuals:getVisibleManuals") return [];
    if (onboardingFailure && name === `ownerOnboarding:${onboardingFailure.query}`) throw onboardingFailure.error;
    if (name === "ownerOnboarding:preferences") return preferences;
    if (name === "ownerOnboarding:progress") return { jobId: null, propertyId: null, cleaner: null, invitation: null };
    if (name === "queries/billing:getCompanySubscription") {
      if (failure) throw failure;
      return billing;
    }
    throw Error(`Unexpected query ${name}`);
  },
  useAction: (ref: any) => getFunctionName(ref) === "actions/subscriptionRecovery:getBillingRecovery" ? recovery.get : vi.fn(), useMutation: () => vi.fn(), usePaginatedQuery: () => ({}), useConvex: () => ({}),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({
  t: (key: string) => key.split(".").reduce<any>((value, part) => value?.[part], language === "es" ? es : en) ?? key,
  i18n: { language },
}) }));
vi.mock("@sentry/react", () => ({ captureException: vi.fn() }));
vi.mock("@vercel/analytics/react", () => ({ Analytics: () => null }));
vi.mock("@/components/layout/AppLayout", () => ({ AppLayout: ({ children, subscriptionGuidance }: { children: ReactNode; subscriptionGuidance?: unknown }) => { layoutGuidance.push(subscriptionGuidance); return children; } }));
vi.mock("@/components/shared/OfflineIndicator", () => ({ OfflineIndicator: () => null }));
vi.mock("@/pages/auth/LoginPage", () => ({ LoginPage: () => createElement("form", { "data-testid": "staff-sign-in" }, "Sign In") }));
vi.mock("@/pages/auth/LandingPage", () => ({ LandingPage: () => createElement("p", null, "Public landing") }));
vi.mock("@/components/owner/WalkthroughWorkspacePage", () => ({ WalkthroughWorkspacePage: () => createElement("main", {"data-testid":"walkthrough-workspace"}, "Walkthrough workspace") }));

import App from "./App";
import { StaffSessionRecovery } from "./components/shared/StaffSessionRecovery";
import { ErrorBoundary } from "./components/shared/ErrorBoundary";
import { getStaffSessionToken, setStaffSessionToken } from "./lib/staffSession";
import { isStaffSessionError } from "./lib/staffSessionError";

let root: Root;
let host: HTMLDivElement;
function suppressExpectedError(event: ErrorEvent) {
  if (isStaffSessionError(event.error) || event.error?.message === "Billing unavailable" ||
      (onboardingFailure && event.error === onboardingFailure.error)) event.preventDefault();
}
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear(); setStaffSessionToken(""); failure = null; calls.length = 0; layoutGuidance.length = 0;
  role = "owner"; salesCapability = false; language = "en"; billing = { subscriptionStatus: "active" }; recovery.get.mockReset().mockResolvedValue({ kind: "support", companyName: "Existing company", trial: "unknown", trialDays: 0, graceExpiresAt: null, endsAt: null, restored: false, canManage: true, canResume: false, canCheckout: false, canCloseCheckout: false, pendingPlan: null, plans: [] });
  sessionState = "valid";
  onboardingFailure = undefined;
  preferences = { companyId: "company", cohort: "existing" };
  vi.spyOn(console, "error").mockImplementation(() => {});
  window.addEventListener("error", suppressExpectedError);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  window.removeEventListener("error", suppressExpectedError); vi.restoreAllMocks(); vi.unstubAllEnvs();
});

async function mount(path: string) {
  const location = memoryLocation({ path, record: true });
  await act(async () => root.render(createElement(Router, { hook: location.hook,
    children: createElement(ErrorBoundary, null, createElement(StaffSessionRecovery, null, createElement(App))) })));
  return location;
}

describe("real App staff-auth boundary wiring", () => {
  it.each([
    ["owner", "/walkthroughs/start"], ["owner", "/walkthroughs/saved-id"],
    ["manager", "/walkthroughs/start"], ["manager", "/walkthroughs/saved-id"],
  ] as const)("routes the authorized %s's %s into the staff shell rather than public-site routing", async (currentRole, path) => {
    role = currentRole; salesCapability = true; setStaffSessionToken("synthetic-session");
    const location = await mount(path);
    expect(host.querySelector('[data-testid="walkthrough-workspace"]')).not.toBeNull();
    expect(location.history?.at(-1)).toBe(path);
    expect(host.querySelector('[data-testid="staff-sign-in"]')).toBeNull();
    expect(calls).toContain("authQueries:getCurrentUser");
  });
  it.each([
    ["manager", "queries/jobs:getForManager"],
    ["cleaner", "queries/jobs:getForCleaner"],
  ] as const)("enters the %s workspace from the verified root", async (currentRole, query) => {
    role = currentRole;
    setStaffSessionToken("synthetic-verified-session");
    await mount("/");
    expect(calls).toContain(query);
    expect(host.querySelector("h1")).not.toBeNull();
    expect(host.textContent).not.toContain("Public landing");
    expect(host.querySelector('[data-testid="staff-sign-in"]')).toBeNull();
  });

  it("waits for staff verification at root and sends a rejected stored session through recovery", async () => {
    sessionState = "pending";
    setStaffSessionToken("synthetic-pending-session");
    await mount("/");
    expect(host.textContent).not.toContain("Public landing");
    expect(host.querySelector("[data-owner-dashboard-presentation]")).toBeNull();
    expect(calls).not.toContain("queries/billing:getCompanySubscription");

    sessionState = "invalid";
    const location = await mount("/");
    expect(getStaffSessionToken()).toBe("");
    expect(host.querySelector('[data-testid="staff-sign-in"]')).not.toBeNull();
    expect(host.querySelector("footer")).not.toBeNull();
    expect(location.history?.at(-1)).toBe("/login");
  });

  it("returns to the public homepage when a verified owner session is cleared", async () => {
    setStaffSessionToken("synthetic-valid-session");
    await mount("/");
    expect(host.querySelector("[data-owner-dashboard-presentation]")).not.toBeNull();
    expect(host.textContent).not.toContain("Public landing");
    await act(async () => setStaffSessionToken(""));
    expect(host.textContent).toContain("Public landing");
    expect(host.querySelector("[data-owner-dashboard-presentation]")).toBeNull();
    expect(host.querySelector("footer")).toBeNull();
  });

  it.each(["owner", "manager", "cleaner", "maintenance"] as const)("preserves guide-card visibility for %s through the real Manuals route", async currentRole => {
    role = currentRole; setStaffSessionToken("synthetic-session");
    await mount("/manuals");
    expect(host.querySelector('a[href="/manuals/manager"]') !== null).toBe(role === "owner" || role === "manager");
    expect(host.querySelector('a[href="/manuals/owner"]') !== null).toBe(role === "owner");
    expect(host.querySelector('a[href="/manuals/cleaner"]')).not.toBeNull();
    expect(host.querySelector("h1")?.textContent).toBe(role === "owner" ? en.learningCenter.title : en.manuals.title);
    expect(host.querySelectorAll("#getting-started button")).toHaveLength(role === "owner" ? 3 : 0);
    expect(host.querySelector('a[href="/manuals/owner#troubleshooting"]') !== null).toBe(role === "owner");
    expect(calls).toContain("queries/manuals:getVisibleManuals");
    expect(calls).not.toContain("queries/manuals:exportManuals");
  });

  it("waits for eligibility before showing either owner notice", async () => {
    setStaffSessionToken("synthetic-session");
    preferences = undefined;
    await mount("/");
    expect(host.querySelector("#owner-onboarding-entry")).toBeNull();
  });

  it("shows the welcome to a signup owner and the announcement to an established owner", async () => {
    setStaffSessionToken("synthetic-session");
    preferences = { companyId: "company", cohort: "signup" };
    await mount("/");
    expect(host.querySelector("#owner-onboarding-entry")?.textContent).toBe(en.ownerOnboarding.welcome);
    expect(host.textContent).toContain(en.ownerOnboarding.returnPath);

    preferences = { companyId: "company", cohort: "existing" };
    setStaffSessionToken("unchanged-browser-different-account");
    await mount("/");
    expect(host.querySelector("#owner-onboarding-entry")?.textContent).toBe(en.ownerOnboarding.announcement);
    expect(host.querySelector('[aria-labelledby="owner-onboarding-entry"] a[href="/manuals"]')).not.toBeNull();
  });

  it("keeps Getting Started available after dashboard and announcement dismissal", async () => {
    setStaffSessionToken("second-device");
    preferences = { companyId: "company", cohort: "existing", announcementDismissed: true, dashboardDismissed: true, goal: "schedule" };
    await mount("/manuals");
    expect(host.querySelector("#owner-onboarding-entry")).toBeNull();
    expect(host.querySelector('#getting-started a[href="/jobs/quick"]')).not.toBeNull();
    expect(host.querySelector('#getting-started a[href="/jobs/new"]')).not.toBeNull();
  });

  it.each(["preferences", "progress"] as const)("keeps the workspace, manuals, and workflow links available when onboarding %s throws", async query => {
    setStaffSessionToken("synthetic-session");
    preferences = { companyId: "company", cohort: "existing", announcementDismissed: true, goal: "schedule" };
    onboardingFailure = { query, error: new Error("Onboarding unavailable") };
    const location = await mount("/");
    expect(calls).toContain(`ownerOnboarding:${query}`);
    expect(host.querySelector("[data-owner-dashboard-presentation]")).not.toBeNull();
    expect(host.querySelector("#dashboard-getting-started")).toBeNull();
    expect(host.textContent).not.toContain("Onboarding unavailable");

    await act(async () => location.navigate("/manuals"));
    expect(host.querySelector("h1")?.textContent).toBe(en.learningCenter.title);
    expect(host.textContent).toContain(en.learningCenter.manuals);
    for (const href of ["/jobs/quick", "/jobs/new", "/employees?invite=true", "/properties/new"]) {
      expect(host.querySelector(`#getting-started a[href="${href}"]`)).not.toBeNull();
    }
    const guide = host.querySelector<HTMLAnchorElement>('a[href="/manuals/owner"]');
    expect(guide).not.toBeNull();
    await act(async () => guide!.click());
    expect(location.history?.at(-1)).toBe("/manuals/owner");
    expect(host.querySelector("article h1")?.textContent).toBe("Owner App Guide");
    expect(getStaffSessionToken()).toBe("synthetic-session");
  });

  it("routes a genuine onboarding session rejection through staff-session recovery", async () => {
    setStaffSessionToken("synthetic-session");
    onboardingFailure = { query: "preferences", error: new Error("A verified session is required. Please sign in again.") };
    const location = await mount("/");
    expect(host.querySelector('[data-testid="staff-sign-in"]')).not.toBeNull();
    expect(getStaffSessionToken()).toBe("");
    expect(location.history?.at(-1)).toBe("/login");
  });

  it.each(["en", "es"] as const)("lets a zero-capability Manager open the %s guide from its real card and route", async locale => {
    role = "manager"; language = locale; setStaffSessionToken("synthetic-session");
    const location = await mount("/manuals");
    const card = host.querySelector('a[href="/manuals/manager"]') as HTMLAnchorElement;
    expect(card.textContent).toContain((locale === "es" ? es : en).manuals.managerGuide);
    await act(async () => card.click());
    expect(location.history?.at(-1)).toBe("/manuals/manager");
    expect(host.querySelector("h1")?.textContent).toBe(locale === "es" ? "Guía de la aplicación para gerentes" : "Manager App Guide");
    expect(host.querySelectorAll("article h2")).toHaveLength(18);
    expect(host.textContent).toContain(locale === "es" ? "Límites de revisión de Service Execution V2" : "Service Execution V2 review boundaries");
    expect(calls.every(name => ["authQueries:getCurrentUser", "queries/billing:getCompanySubscription", "queries/manuals:getVisibleManuals"].includes(name))).toBe(true);
  });

  it("recovers App's top-level billing rejection to its actual sign-in route", async () => {
    setStaffSessionToken("synthetic-session");
    failure = new Error("A verified session is required. Please sign in again.");
    const location = await mount("/jobs");
    expect(host.querySelector('[data-testid="staff-sign-in"]')).not.toBeNull();
    expect(getStaffSessionToken()).toBe("");
    expect(location.history?.at(-1)).toBe("/login");
    expect(calls.filter(name => name === "queries/billing:getCompanySubscription").length).toBeLessThanOrEqual(4);
  });

  it("moves a mounted unauthenticated App into its workspace when a login/signup establishes a session", async () => {
    await mount("/login");
    expect(host.querySelector('[data-testid="staff-sign-in"]')).not.toBeNull();
    await act(async () => setStaffSessionToken("synthetic-new-session"));
    expect(host.querySelector("[data-owner-dashboard-presentation]")).not.toBeNull();
    expect(getStaffSessionToken()).toBe("synthetic-new-session");
  });

  it("shows neutral billing failures without exposing details or expiring a valid session", async () => {
    setStaffSessionToken("synthetic-session"); failure = new Error("Billing unavailable");
    await mount("/jobs");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("An unexpected error occurred");
    expect(host.textContent).not.toContain("Billing unavailable");
    expect(host.querySelector('[data-testid="staff-sign-in"]')).toBeNull();
    expect(getStaffSessionToken()).toBe("synthetic-session");
  });
});

 describe("owner billing recovery route isolation", () => {
  it.each(["/billing/recovery", "/billing/success", "/billing/cancel", "/subscribe"])("opens and refreshes %s before subscription and onboarding guards", async path => {
    setStaffSessionToken("synthetic-session"); billing = { subscriptionStatus: "canceled", eligibility: { workspaceAccessAllowed: false } };
    const location = await mount(path);
    expect(host.textContent).toContain("Existing company"); expect(recovery.get).toHaveBeenCalled();
    expect(calls.some(name => name.startsWith("ownerOnboarding:") || name.startsWith("queries/dashboard:"))).toBe(false);
    expect(location.history?.at(-1)).toBe(path);
    await act(async () => location.navigate(path)); expect(host.textContent).toContain("Existing company");
  });
  it.each(["past_due", "unpaid", "canceled", undefined])("routes an owner with %s billing to recovery without a loop", async status => {
    vi.stubEnv("DEV", false); setStaffSessionToken("synthetic-session"); billing = { subscriptionStatus: status, eligibility: { workspaceAccessAllowed: false } };
    const location = await mount("/jobs"); expect(location.history?.at(-1)).toBe("/billing/recovery"); expect(host.textContent).toContain("Existing company"); expect(location.history!.length).toBeLessThan(5);
  });
  it("preserves existing sign-in recovery on a direct expired-session billing visit", async () => {
    sessionState = "invalid"; setStaffSessionToken("expired"); await mount("/billing/recovery"); expect(host.querySelector('[data-testid="staff-sign-in"]')).not.toBeNull(); expect(recovery.get).not.toHaveBeenCalled();
  });
  it.each(["manager", "cleaner"] as const)("does not enter the owner recovery boundary as a %s", async currentRole => {
    role = currentRole; setStaffSessionToken("synthetic-session"); await mount("/billing/recovery"); expect(recovery.get).not.toHaveBeenCalled();
  });
});

 describe("Phase 3 retained workspace routes", () => {
  it.each(["owner", "manager", "cleaner", "maintenance"] as const)("keeps authorized historical manuals reachable for restricted %s", async currentRole => {
    role = currentRole; setStaffSessionToken("synthetic-session");
    billing = { subscriptionStatus: "canceled", eligibility: { enforced: true, allowsOperations: false, workspaceAccessAllowed: false } };
    const location = await mount("/manuals");
    expect(location.history?.at(-1)).toBe("/manuals");
    expect(calls).toContain("queries/manuals:getVisibleManuals");
    expect(host.querySelector('a[href="/manuals/owner"]') !== null).toBe(currentRole === "owner");
    expect(recovery.get).not.toHaveBeenCalled();
  });
  it.each(["en", "es"] as const)("contains direct new-work routes with %s neutral copy", async locale => {
    language = locale; setStaffSessionToken("synthetic-session");
    billing = { eligibility: { enforced: true, allowsOperations: false, workspaceAccessAllowed: false } };
    const location = await mount("/jobs/quick");
    expect(location.history?.at(-1)).toBe("/jobs/quick");
    expect(host.textContent).toContain((locale === "en" ? en : es).restrictedWorkspace.actionTitle);
    expect(host.querySelector('a[href="/jobs"]')).not.toBeNull();
  });
});

 describe("Phase 4B owner guidance isolation", () => {
  it.each(["owner", "manager", "cleaner", "maintenance"] as const)("passes private guidance only to an owner layout, preserving %s history routes", async currentRole => {
    role = currentRole; setStaffSessionToken("synthetic-session");
    const guidance = { kind: "restricted", deadlineAt: null, nextEvaluationAt: null, timezone: "UTC", enforced: true, operationsAvailable: false, verifiedAvailable: false, complimentary: false };
    billing = { eligibility: { enforced: true, allowsOperations: false, workspaceAccessAllowed: false }, ownerGuidance: guidance };
    const location = await mount("/manuals"); expect(location.history?.at(-1)).toBe("/manuals");
    expect(layoutGuidance.at(-1)).toEqual(currentRole === "owner" ? guidance : null); expect(recovery.get).not.toHaveBeenCalled();
  });
});
