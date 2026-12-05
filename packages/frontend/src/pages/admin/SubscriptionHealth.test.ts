// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import type { Id } from "../../../../../convex/_generated/dataModel";
import {
  SubscriptionHealth,
  CompanySubscriptionDiagnostics,
} from "./SubscriptionHealth";

const state = vi.hoisted(() => ({
  admin: true,
  token: "founder-token",
  id: "founder",
  data: {} as Record<string, unknown>,
}));
const run = vi.hoisted(() => vi.fn());
const reads = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { _id: state.id, isSuperadmin: state.admin },
    sessionToken: state.token,
  }),
}));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: { href: string; children: string }) =>
    createElement("a", { href, ...props }, children),
}));
vi.mock("convex/react", () => ({
  useAction: () => run,
  useQuery: (ref: Parameters<typeof getFunctionName>[0], args: unknown) => {
    const name = getFunctionName(ref).split(":")[1];
    reads(name, args);
    return args === "skip" ? undefined : state.data[name];
  },
}));
const page = (rows: unknown[] = [], isDone = true) => ({
  page: rows,
  isDone,
  continueCursor: isDone ? "" : "next",
});
const health = {
  id: "company",
  name: "Retained Company",
  measuredAt: 1000,
  rawStatus: "active",
  identity: "conflict",
  state: "unresolved",
  reason: "subscription_identity_conflict",
  source: "none",
  enforced: false,
  effectiveAllowsOperations: true,
  workspaceAccessAllowed: true,
  graceExpiresAt: null,
  restrictionAt: null,
  scheduledEnd: null,
  trialEndsAt: null,
  recordedReconciliationAt: null,
  relevant: true,
  retainedKinds: ["jobs", "saved microsites"],
  concerns: ["subscription_identity_conflict"],
};
const report = {
  asOf: 1000,
  finishedAt: 2000,
  pages: 3,
  mode: {
    enforced: false,
    reconciliationEnabled: false,
    noticesEnabled: false,
    externalSideEffectsDisabled: true,
  },
  counts: { companiesExamined: 1, relevantCompanies: 1, unresolved: 1 },
};
let root: Root, element: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.admin = true;
  state.token = "founder-token";
  state.id = "founder";
  state.data = { companies: page([health], false), noticeAccounts: page() };
  run.mockReset();
  run.mockResolvedValue(report);
  reads.mockClear();
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});
const render = async (detail = false) =>
  act(async () =>
    root.render(
      detail
        ? createElement(CompanySubscriptionDiagnostics, {
            companyId: "company" as Id<"companies">,
          })
        : createElement(SubscriptionHealth),
    ),
  );
const button = (text: string) =>
  Array.from(element.querySelectorAll("button")).find(
    (b) => b.textContent === text,
  )!;
const click = async (text: string) => act(async () => button(text).click());
const text = () => element.textContent!;
function detail() {
  state.data.diagnostics = {
    health,
    customerRef: "…123456",
    subscriptionRef: "…abcdef",
    connectLinked: true,
    evidence: {
      entitlementEstablishedAt: null,
      delinquencyStartedAt: null,
      canonicalWatermarkAt: null,
      noticeSnapshotAt: null,
      noticeSnapshotMatches: false,
    },
    trial: {
      marker: "consumed",
      unusedVerifiedAt: null,
      usedAt: 1000,
      priorPaidAt: null,
      canonicalTrialEnd: null,
    },
    microsite: { exists: true, savedPublished: true, effectivePublic: false },
    checkoutBindingIssue: false,
    checkout: {
      status: "unknown",
      plan: "team",
      createdAt: 1000,
      leaseUntil: 2000,
      providerExpiresAt: null,
      consentVerifiedAt: null,
      sessionRef: "…abcdef",
      issue: "unknown_provider_outcome",
    },
    recoveryGuidance:
      "Verify incomplete or conflicting identity through authorized recovery.",
  };
}
it("requires founder UI capability and a token, without reading company records", async () => {
  state.admin = false;
  await render();
  expect(text()).toBe("");
  expect(reads).not.toHaveBeenCalled();
  await render(true);
  expect(reads).toHaveBeenLastCalledWith("diagnostics", "skip");
  expect(text()).toBe("");
  state.admin = true;
  state.token = "";
  await render();
  expect(text()).toBe("");
  expect(run).not.toHaveBeenCalled();
});
it("runs complete totals only on request and distinguishes raw, canonical, shadow and incomplete capture", async () => {
  await render();
  expect(run).not.toHaveBeenCalled();
  expect(text()).toContain("Raw Stripe: active · Canonical: unresolved");
  await click("Generate complete health report");
  expect(run).toHaveBeenCalledExactlyOnceWith({
    userId: "founder",
    sessionToken: "founder-token",
  });
  expect(text()).toContain("OFF — shadow projection");
  expect(text()).toContain("not an atomic or live-provider snapshot");
  expect(text()).toContain("zero is not evidence that no recovery occurred");
  expect(text()).toContain("Provider-accepted notices (not delivered)");
  expect(
    element.querySelector('a[href="/admin/companies/company"]'),
  ).not.toBeNull();
});
it("does not show stale successful totals after a failed refresh or provider exception text", async () => {
  await render();
  await click("Generate complete health report");
  run.mockRejectedValueOnce(new Error("secret provider request"));
  await click("Refresh health report");
  expect(element.querySelector('[role="alert"]')?.textContent).toContain(
    "No partial totals",
  );
  expect(text()).not.toContain("secret provider");
  expect(text()).not.toContain("Companies examined");
});
it.each(["token", "capability"])(
  "discards in-flight reports after %s revocation and prevents duplicates",
  async (change) => {
    let finish!: (value: typeof report) => void;
    run.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await render();
    await act(async () => {
      button("Generate complete health report").click();
      button("Generate complete health report").click();
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(text()).toContain("No partial counts");
    if (change === "token") state.token = "replacement-token";
    else state.admin = false;
    await render();
    await act(async () => finish(report));
    expect(text()).not.toContain("Companies examined");
  },
);
it("paginates company records and refreshes through a new server evaluation key", async () => {
  await render();
  const first = reads.mock.calls.find(([name]) => name === "companies")![1];
  await click("Next page");
  expect(reads).toHaveBeenLastCalledWith(
    "companies",
    expect.objectContaining({
      cursor: "next",
      userId: "founder",
      sessionToken: "founder-token",
    }),
  );
  await click("Refresh company page");
  expect(reads).toHaveBeenLastCalledWith(
    "companies",
    expect.objectContaining({ cursor: null, refreshKey: first.refreshKey + 1 }),
  );
  expect(button("Previous page").disabled).toBe(true);
});
it("renders retained state, reservation uncertainty and distinct delivery outcomes without writes", async () => {
  detail();
  state.data.noticeAccounts = page([
    { id: "account", subscriptionRef: "…abcdef", updatedAt: 1000 },
  ]);
  state.data.notices = page(
    ["failed", "rejected", "unknown", "missed", "accepted"].map((status) => ({
      id: status,
      status,
      kind: "payment_recovered",
      dueAt: 1000,
      expiresAt: 2000,
      attempts: 1,
      providerRef: null,
      signalAt: 1000,
      updatedAt: 1000,
      needsReview: status !== "accepted",
    })),
  );
  await render(true);
  expect(text()).toContain("consumed");
  expect(text()).toContain("unknown provider outcome");
  expect(text()).toContain("Saved microsite publicationYes");
  expect(text()).toContain("Effective public micrositeNo");
  expect(text()).toContain("Accepted means provider acceptance, not delivery");
  for (const status of ["failed", "rejected", "unknown", "missed", "accepted"])
    expect(text()).toContain(`payment recovered · ${status}`);
  expect(text()).toContain("no deletion deadline");
  expect(text()).toContain("not backup or restore certification");
  expect(
    Array.from(element.querySelectorAll("button")).every((b) =>
      /Refresh|page|history|state|verification/i.test(b.textContent!),
    ),
  ).toBe(true);
});
it("supports accessible mobile-sized diagnostic tabs and existing work evidence without unlocks", async () => {
  detail();
  state.data.calendars = {
    ...page([
      {
        id: "calendar",
        platform: "airbnb",
        enabled: true,
        subscriptionSuspendedAt: 1000,
        generationNotBefore: "2026-12-05",
        lastSyncAt: null,
        lastCheckedAt: null,
        lastSyncStatus: "error",
      },
    ]),
    subscriptionGatePermitsGeneration: false,
  };
  state.data.work = page(
    ["admitted_execution", "execution_review", "boundary_review"].map(
      (reason) => ({
        id: reason,
        reason,
        status: "in_progress",
        scheduledDate: "2026-12-04",
        proofPresent: reason === "admitted_execution",
        admittedAt: null,
        allowed: reason === "admitted_execution",
      }),
    ),
  );
  await render(true);
  await click("Calendar state");
  expect(button("Calendar state").getAttribute("aria-pressed")).toBe("true");
  expect(button("Calendar state").className).toContain("min-h-11");
  expect(text()).toContain("gate permits generation: No");
  expect(text()).toContain("saved enabled: Yes");
  expect(text()).toContain("2026-12-05");
  await click("Existing-work verification");
  for (const copy of [
    "Verified continuation evidence",
    "Historical execution eligibility is not established",
    "Restriction timing requires independent verification",
  ])
    expect(text()).toContain(copy);
  const select = element.querySelector("select")!;
  expect(select.closest("label")?.textContent).toContain("Existing-work state");
  await act(async () => {
    select.value = "submitted";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(reads).toHaveBeenLastCalledWith(
    "work",
    expect.objectContaining({
      companyId: "company",
      status: "submitted",
      cursor: null,
    }),
  );
});
