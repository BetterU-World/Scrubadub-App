// @vitest-environment jsdom
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import { webcrypto } from "node:crypto";
import schema from "../../../../../convex/schema";
import { api } from "../../../../../convex/_generated/api";
import { hashTokenForLookup } from "../../../../../convex/lib/tokenHash";
import type { OwnerGuidance } from "../../../../../convex/lib/subscriptionGuidance";
import i18n from "../../i18n";
import { OwnerSubscriptionNotice, RestorationGuidance } from "./SubscriptionGuidance";
import { ExistingWorkReview, RestrictedWorkspaceNotice, WorkspaceRestrictionProvider } from "./RestrictedWorkspace";
import { useSubscriptionDeadline } from "../../hooks/useSubscriptionDeadline";
const state = vi.hoisted(() => ({ user: { _id: "owner", companyId: "company", role: "owner" } as any, review: undefined as any, calls: [] as any[] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: state.user }), getStaffSessionToken: () => "verified" }));
vi.mock("convex/react", () => ({ useQuery: (_ref: any, args: any) => { state.calls.push(args); return args === "skip" ? undefined : state.review; } }));
const modules = import.meta.glob("../../../../../convex/**/*.ts");
let root: Root, host: HTMLDivElement;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); state.user = { _id: "owner", companyId: "company", role: "owner" }; state.review = undefined; state.calls.length = 0;
  await i18n.changeLanguage("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const base: OwnerGuidance = { kind: "none", deadlineAt: null, nextEvaluationAt: null, timezone: "UTC", enforced: true, operationsAvailable: true, verifiedAvailable: true, complimentary: false };
async function mount(child: any, restricted = false) {
  await act(async () => root.render(createElement(Router, { hook: memoryLocation({ path: "/jobs" }).hook, children: createElement(WorkspaceRestrictionProvider, { value: { restricted, refreshKey: 7 }, children: child }) })));
}
it.each(["en", "es"])("renders concise unresolved review copy without rollout jargon in %s", async language => {
  await i18n.changeLanguage(language); vi.stubGlobal("innerWidth", 390);
  await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base, kind: "unresolved", enforced: false, verifiedAvailable: false } }));
  expect(host.textContent).toContain(i18n.t("subscriptionGuidance.states.unresolved.body"));
  expect(host.querySelectorAll("p")).toHaveLength(1);
  for (const phrase of ["subscription evidence", "record permissions", "Strict subscription", "evidencia de", "restricciones estrictas", "permisos sobre registros"]) expect(host.textContent).not.toContain(phrase);
  const link = host.querySelector<HTMLAnchorElement>('a[href="/billing/recovery"]')!;
  link.focus(); expect(document.activeElement).toBe(link); expect(link.className).toContain("min-h-11");
});
it.each(["en", "es"])("uses actual legacy projections without a warning, recovery CTA or false restoration in %s", async language => {
  await i18n.changeLanguage(language); vi.stubGlobal("innerWidth", 390); vi.stubGlobal("crypto", webcrypto);
  vi.stubEnv("TOKEN_PEPPER", "shadow-browser"); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
  const now = Date.now(), t = convexTest(schema, modules);
  const companyId = await t.run(async ctx => {
    const id = await ctx.db.insert("companies", { name: "Synthetic legacy trial", timezone: "UTC", stripeCustomerId: "cus_fixture", stripeSubscriptionId: "sub_fixture", subscriptionStatus: "trialing", currentPeriodEnd: Math.floor((now + 86400000) / 1000) });
    const userId = await ctx.db.insert("users", { companyId: id, name: "Owner", email: "", role: "owner", status: "active", passwordHash: "unused" });
    state.user = { _id: userId, companyId: id, role: "owner" };
    await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup("verified"), createdAt: now, lastUsedAt: now, expiresAt: now + 86400000, idleExpiresAt: now + 86400000 }); return id;
  });
  const view = await t.query(api.queries.billing.getCompanySubscription, { companyId, sessionToken: "verified" });
  expect(view.eligibility?.state).toBe("unresolved"); expect(view.ownerGuidance).toMatchObject({ kind: "none", verifiedAvailable: false });
  await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base, kind: "unresolved", verifiedAvailable: false } }));
  await mount(createElement(OwnerSubscriptionNotice, { guidance: view.ownerGuidance }));
  expect(host.textContent).toBe(""); expect(host.querySelector('a[href="/billing/recovery"]')).toBeNull();
  expect(host.querySelector('[role="status"]')).toBeNull();
  await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base } }));
  expect(host.textContent).toBe("");
});
it.each(["grace", "approaching", "restricted", "scheduled", "ended", "unresolved", "unavailable"] as const)("renders actionable owner %s guidance with a verified date and keyboard-accessible recovery", async kind => {
  const deadline = Date.parse("2026-12-07T12:00:00Z");
  await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base, kind, deadlineAt: deadline, verifiedAvailable: false } }));
  expect(host.textContent).toContain(i18n.t(`subscriptionGuidance.states.${kind}.title`));
  const link = host.querySelector<HTMLAnchorElement>('a[href="/billing/recovery"]')!; link.focus(); expect(document.activeElement).toBe(link); expect(link.className).toContain("min-h-11");
  expect(host.querySelector("time")?.getAttribute("datetime")).toBe(new Date(deadline).toISOString()); expect(host.textContent).toContain("UTC");
  expect(host.querySelector('[role="status"]')?.getAttribute("aria-live")).toBe("polite");
});
it.each(["en", "es"])("explains restoration and future-only generation in %s at mobile width", async language => {
  await i18n.changeLanguage(language); vi.stubGlobal("innerWidth", 360);
  await mount(createElement(RestorationGuidance));
  for (const key of ["records", "automation", "reviewWork", "notPayment"]) expect(host.textContent).toContain(i18n.t(`subscriptionGuidance.${key}`));
  expect(host.textContent).not.toContain("subscriptionGuidance.");
  expect(host.querySelector('nav')?.className).toContain("flex-col");
  for (const href of ["/calendar", "/commercial-accounts", "/jobs"]) { const link = host.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!; expect(link.className).toContain("min-h-11"); link.focus(); expect(document.activeElement).toBe(link); }
});
it("shows restoration only after an observed server transition, then clears it on renewed restriction", async () => {
  await mount(createElement(OwnerSubscriptionNotice, { guidance: base })); expect(host.textContent).toBe("");
  await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base, kind: "restricted", operationsAvailable: false, verifiedAvailable: false } }));
  await mount(createElement(OwnerSubscriptionNotice, { guidance: base })); expect(host.textContent).toContain(i18n.t("subscriptionGuidance.restoredTitle"));
  await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base, kind: "unresolved", verifiedAvailable: false } })); expect(host.textContent).not.toContain(i18n.t("subscriptionGuidance.restoredTitle"));
});
it("does not claim suspension in shadow mode or access loss for complimentary cancellation", async () => {
  await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base, kind: "grace", enforced: false, verifiedAvailable: false } }));
  expect(host.textContent).toContain(i18n.t("subscriptionGuidance.shadowPolicy")); expect(host.textContent).not.toContain(i18n.t("subscriptionGuidance.gracePolicy"));
  await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base, kind: "scheduled", complimentary: true } })); expect(host.textContent).toContain(i18n.t("subscriptionGuidance.scheduledComplimentary"));
});
it.each(["manager", "cleaner", "maintenance", "client", "affiliate"])("keeps owner guidance private and neutral notices useful for %s", async role => {
  state.user.role = role;
  await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base, kind: "approaching" } }), true); expect(host.textContent).toBe("");
  await mount(createElement(RestrictedWorkspaceNotice), true); expect(host.textContent).toContain(i18n.t("restrictedWorkspace.body")); expect(host.querySelector('a[href="/billing/recovery"]')).toBeNull();
  for (const phrase of ["payment failure", "Stripe", "grace deadline", "past_due"]) expect(host.textContent).not.toContain(phrase);
  await mount(createElement(RestorationGuidance)); expect(host.textContent).toBe("");
});
it.each([["admitted_execution", "verified", true], ["execution_review", "history", false], ["boundary_review", "boundary", false]] as const)("explains owner work diagnostic %s without an override", async (reason, key, allowed) => {
  state.review = { reason, allowed, boundaryKnown: reason !== "boundary_review", proofPresent: allowed };
  await mount(createElement(ExistingWorkReview, { jobId: "job" as any, required: !allowed }), true);
  expect(host.textContent).toContain(i18n.t(`subscriptionGuidance.work.${key}.body`)); expect(state.calls.at(-1)).toMatchObject({ userId: "owner", sessionToken: "verified", refreshKey: 7 });
  expect(host.querySelector("button")).toBeNull(); expect(host.querySelector('a[href^="mailto:"]') !== null).toBe(!allowed);
});
it("never requests owner diagnostics for another role", async () => {
  state.user.role = "manager"; await mount(createElement(ExistingWorkReview, { jobId: "job" as any, required: true }), true);
  expect(state.calls.every(args => args === "skip")).toBe(true); expect(host.textContent).toBe(i18n.t("restrictedWorkspace.review"));
});
it("uses actual backend projections and the existing deadline hook for grace → approaching → restricted", async () => {
  const T = Date.parse("2026-12-04T12:00:00Z"), DAY = 86400000; vi.useFakeTimers({ now: T }); vi.stubGlobal("crypto", webcrypto);
  vi.stubEnv("TOKEN_PEPPER", "phase4b-browser"); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  const t = convexTest(schema, modules);
  const companyId = await t.run(async ctx => {
    const id = await ctx.db.insert("companies", { name: "Browser fixture", timezone: "UTC", subscriptionStatus: "past_due", subscriptionIdentityState: "verified", subscriptionDelinquencyStartedAt: T - 2 * DAY + 500 });
    const userId = await ctx.db.insert("users", { companyId: id, name: "Owner", email: "", role: "owner", status: "active", passwordHash: "unused" });
    state.user = { _id: userId, companyId: id, role: "owner" };
    await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup("verified"), createdAt: T, lastUsedAt: T, expiresAt: T + 30 * DAY, idleExpiresAt: T + 30 * DAY }); return id;
  });
  const read = (refreshKey = 0) => t.query(api.queries.billing.getCompanySubscription, { companyId, sessionToken: "verified", refreshKey });
  const initial = await read();
  let pending: ReturnType<typeof read> | undefined;
  function Harness() {
    const [nonce, refresh] = useState(0), [projection, setProjection] = useState(initial);
    const guidance = projection.ownerGuidance;
    useSubscriptionDeadline(guidance && { serverNow: projection.eligibility!.serverNow, nextEvaluationAt: guidance.nextEvaluationAt }, refresh);
    useEffect(() => { if (nonce) { pending = read(nonce); void pending.then(setProjection); } }, [nonce]);
    return createElement(OwnerSubscriptionNotice, { guidance });
  }
  await mount(createElement(Harness)); expect(host.textContent).toContain(i18n.t("subscriptionGuidance.states.grace.title"));
  await act(async () => { await vi.advanceTimersByTimeAsync(500); }); await act(async () => { await pending; }); expect(host.textContent).toContain(i18n.t("subscriptionGuidance.states.approaching.title"));
  await act(async () => { await vi.advanceTimersByTimeAsync(DAY); }); await act(async () => { await pending; }); expect(host.textContent).toContain(i18n.t("subscriptionGuidance.states.restricted.title"));
});

it.each(["en", "es"])("localizes every owner state and work-review reason in %s", async language => {
  await i18n.changeLanguage(language);
  for (const kind of ["grace", "approaching", "restricted", "scheduled", "ended", "unresolved", "unavailable"] as const) {
    await mount(createElement(OwnerSubscriptionNotice, { guidance: { ...base, kind, verifiedAvailable: false } }));
    expect(host.textContent).toContain(i18n.t(`subscriptionGuidance.states.${kind}.title`)); expect(host.textContent).not.toContain("subscriptionGuidance.");
  }
  for (const [reason, key] of [["admitted_execution", "verified"], ["execution_review", "history"], ["boundary_review", "boundary"]]) {
    state.review = { reason, allowed: reason === "admitted_execution" };
    await mount(createElement(ExistingWorkReview, { jobId: "job" as any, required: reason !== "admitted_execution" }), true);
    expect(host.textContent).toContain(i18n.t(`subscriptionGuidance.work.${key}.body`)); expect(host.textContent).not.toContain("subscriptionGuidance.");
  }
});
