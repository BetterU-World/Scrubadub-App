// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
const state = vi.hoisted(() => ({ language: "en", create: vi.fn(), navigate: vi.fn(), mutations: [] as string[] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { _id: "owner", companyId: "company", role: "owner" }, sessionToken: "session" }) }));
vi.mock("wouter", () => ({ useLocation: () => ["/clients", state.navigate], Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key.split(".").reduce((o: any, k) => o?.[k], state.language === "en" ? en : es) ?? key }) }));
vi.mock("convex/react", () => ({ useQuery: (ref: any, args: any) => args !== "skip" && getFunctionName(ref) === "queries/clientRelationships:list" ? [] : undefined, useMutation: (ref: any) => { state.mutations.push(getFunctionName(ref)); return state.create; } }));
vi.mock("@/components/ui/FeedbackProvider", () => ({ useFeedbackState: () => [null, vi.fn()] }));
import { ClientRelationshipListPage } from "./ClientRelationshipListPage";
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; state.create.mockReset().mockResolvedValue("client"); state.navigate.mockReset(); state.mutations = [];
  window.history.replaceState(null, "", "/clients?new=1&invoiceJob=historical");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
it.each(["en", "es"])("localizes the existing form and returns without automatic association or property linking (%s)", async language => {
  state.language = language;
  await act(async () => root.render(createElement(ClientRelationshipListPage)));
  const copy = language === "en" ? en : es;
  const labels = [...host.querySelectorAll("form label")];
  for (const field of Object.values(copy.clientRelationships.fields).filter(f => f !== copy.clientRelationships.fields.notes)) {
    expect(labels.some(label => label.textContent?.includes(field))).toBe(true);
  }
  const input = host.querySelector<HTMLInputElement>("form input")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Alex Customer"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(host.querySelector('form button[type=submit]')?.textContent).toContain(copy.common.save);
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(state.create).toHaveBeenCalledWith(expect.objectContaining({ displayName: "Alex Customer", status: "active" }));
  expect(state.create.mock.calls[0][0].originatingPropertyId).toBeUndefined();
  expect(state.navigate).toHaveBeenCalledWith("/invoices/new?job=historical");
  expect(state.mutations.every(n => n === "mutations/clientRelationships:create")).toBe(true);
});
