// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
const state = vi.hoisted(() => ({
  role: "owner", eligible: true, reason: "choose_client", selected: false, loading: false,
  associate: vi.fn(), done: vi.fn(), queries: [] as string[],
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { _id: "owner", role: state.role }, sessionToken: "verified" }) }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string, args: any = {}) =>
  key.split(".").reduce((o: any, k: string) => o?.[k], en as any) ?? args.defaultValue ?? key }) }));
vi.mock("convex/react", () => ({
  useMutation: () => state.associate,
  useQuery: (ref: any, args: any) => {
    const n = getFunctionName(ref); state.queries.push(n);
    if (state.loading) return;
    if (n.endsWith(":listForSelect")) return [{ _id: "client", displayName: "Alex Customer", email: "alex@history.test", clientType: "residential" }];
    return { eligible: state.eligible, reason: args.clientId && state.eligible ? "ready" : state.reason,
      matched: args.clientId ? ["email"] : [], contact: { name: "Alex Customer", email: "alex@history.test" } };
  },
}));
import { HistoricalClientAssociation } from "./HistoricalClientAssociation";
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  state.role = "owner"; state.eligible = true; state.reason = "choose_client"; state.loading = false;
  state.queries = []; state.done.mockReset(); state.associate.mockReset().mockResolvedValue(null);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = () => act(async () => root.render(createElement(HistoricalClientAssociation, { jobId: "job" as any, onAssociated: state.done })));
async function fill() {
  const select = host.querySelector("select")!;
  await act(async () => { select.value = "client"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  const text = host.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(text, "The saved booking email matches the actual customer.");
    text.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
}

it("lets an owner select the customer, review evidence and explicitly confirm", async () => {
  await render();
  expect(host.textContent).toContain("alex@history.test");
  expect(host.querySelector('button[type=submit]')?.hasAttribute("disabled")).toBe(true);
  await fill();
  expect(host.querySelector('button[type=submit]')?.hasAttribute("disabled")).toBe(false);
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(state.associate).toHaveBeenCalledWith(expect.objectContaining({ jobId: "job", clientId: "client", confirmed: true,
    explanation: "The saved booking email matches the actual customer." }));
  expect(state.done).toHaveBeenCalledOnce();
});

it("keeps manager association controls and queries unavailable", async () => {
  state.role = "manager"; await render();
  expect(host.textContent).toContain(en.historicalClient.ownerRequired);
  expect(state.queries).toEqual([]); expect(host.querySelector("form")).toBeNull();
});

it("explains ineligibility and provides no unsupported repair", async () => {
  state.eligible = false; state.reason = "financial"; await render();
  expect(host.textContent).toContain(en.historicalClient.reasons.financial);
  expect(host.querySelector("form")).toBeNull();
});

it("preserves input on a failed save and offers the existing client creation return path", async () => {
  state.associate.mockRejectedValueOnce(new Error("stale"));
  await render(); await fill();
  expect(host.querySelector('a[href="/clients?new=1&invoiceJob=job"]')).not.toBeNull();
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(host.querySelector('[role=alert]')?.textContent).toBe(en.historicalClient.failed);
  expect(host.querySelector("textarea")?.value).toContain("saved booking");
  expect(state.done).not.toHaveBeenCalled();
});

it("has an explicit loading state and matching English/Spanish messages", async () => {
  state.loading = true; await render(); expect(host.querySelector('[role=status]')).not.toBeNull();
  expect(Object.keys(en.historicalClient).sort()).toEqual(Object.keys(es.historicalClient).sort());
  expect(Object.keys(en.historicalClient.reasons).sort()).toEqual(Object.keys(es.historicalClient.reasons).sort());
});

it("explains missing immutable evidence without offering contact backfill or association controls", async () => {
  state.eligible = false; state.reason = "insufficient"; await render();
  expect(host.textContent).toContain(en.historicalClient.reasons.insufficient);
  expect(host.querySelector("form")).toBeNull();
  expect(host.querySelector("a")).toBeNull();
  expect(state.associate).not.toHaveBeenCalled();
});
