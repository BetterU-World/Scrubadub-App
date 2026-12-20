// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
const state = vi.hoisted(() => ({
  language: "en", user: { _id: "owner", companyId: "company", role: "owner", canManageInvoices: true } as any,
  job: { _id: "job", propertyId: "original", cleanerIds: [], type: "standard", scheduledDate: "2026-01-15", durationMinutes: 60 },
  update: vi.fn(), navigate: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({ getStaffSessionToken: () => "session",
  useAuth: () => ({ user: state.user, sessionToken: "session" }) }));
vi.mock("wouter", () => ({ useParams: () => ({ id: "job" }), useLocation: () => ["/jobs/job/edit", state.navigate],
  Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) =>
  key.split(".").reduce((o: any, k) => o?.[k], state.language === "en" ? en : es) ?? key }) }));
vi.mock("convex/react", () => ({
  useQuery: (ref: any) => {
    const n = getFunctionName(ref);
    if (n === "queries/jobs:get") return state.job;
    if (n === "queries/properties:list") return [{ _id: "original", name: "Original home", active: true }, { _id: "other", name: "Other home", active: true }];
    if (n === "queries/companies:getCompanyProfile") return {};
    return [];
  },
  useMutation: (ref: any) => getFunctionName(ref) === "mutations/jobs:update" ? state.update : vi.fn(),
}));
vi.mock("@/components/AssignmentControls", () => ({ AssignmentControls: () => null }));
vi.mock("@/components/AssignmentSummary", () => ({ AssignmentSummary: () => null }));
vi.mock("@/components/owner/OwnerGuideLink", () => ({ OwnerGuideLink: () => null }));
vi.mock("@/components/ui/FeedbackProvider", () => ({ useFeedback: () => ({ success: vi.fn() }) }));
import { JobFormPage } from "./JobFormPage";
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  state.language = "en"; state.user = { _id: "owner", companyId: "company", role: "owner", canManageInvoices: true };
  state.update.mockReset(); state.navigate.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = () => act(async () => root.render(createElement(JobFormPage)));
const submit = () => act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });

it.each(["en", "es"])("shows localized actionable historical rejection and a canonical eligibility link (%s)", async language => {
  state.language = language;
  state.update.mockRejectedValueOnce(new Error("[CONVEX M(mutations/jobs:update)] Historical location changes require review. Request ID: private"));
  await render(); await submit();
  const dictionary = language === "en" ? en : es;
  expect(host.querySelector("[role=alert]")?.textContent).toContain(dictionary.historicalClient.propertyLocked);
  expect(host.textContent).not.toContain("Request ID");
  expect(host.querySelector('a[href="/invoices/new?job=job"]')?.textContent).toBe(dictionary.historicalClient.reviewInvoice);
  expect(state.navigate).not.toHaveBeenCalled();
  // Retrying with the original location still uses the ordinary update mutation.
  state.update.mockResolvedValueOnce(null); await submit();
  expect(state.update).toHaveBeenLastCalledWith(expect.objectContaining({ propertyId: "original", jobId: "job" }));
  expect(host.querySelector("[role=alert]")).toBeNull();
  expect(state.navigate).toHaveBeenCalledWith("/jobs/job");
});

it.each(["en", "es"])("explains financial location locks without suggesting customer replacement (%s)", async language => {
  state.language = language;
  state.update.mockRejectedValueOnce(new Error("Job financial history prevents changing its location."));
  await render(); await submit();
  expect(host.querySelector("[role=alert]")?.textContent).toContain((language === "en" ? en : es).historicalClient.financialLocationLocked);
});

it("does not offer invoice navigation to a manager without invoice permission", async () => {
  state.user = { ...state.user, role: "manager", canManageInvoices: false };
  state.update.mockRejectedValueOnce(new Error("Historical location changes require review."));
  await render(); await submit();
  expect(host.querySelector("[role=alert]")).not.toBeNull();
  expect(host.querySelector('a[href="/invoices/new?job=job"]')).toBeNull();
});
