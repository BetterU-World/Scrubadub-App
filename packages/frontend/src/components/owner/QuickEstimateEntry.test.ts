import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { QuickEstimateEntry } from "./QuickEstimateEntry";
const state = vi.hoisted(() => ({ allowed: true, restricted: false, locale: "en" }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children) }));
vi.mock("convex/react", () => ({ useQuery: () => state.allowed }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { _id: "sales-manager" }, sessionToken: "synthetic" }) }));
vi.mock("@/components/shared/RestrictedWorkspace", () => ({ useWorkspaceRestriction: () => ({ restricted: state.restricted }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key.split(".").reduce<any>((obj, part) => obj?.[part], state.locale === "es" ? es : en) ?? key }) }));
describe("bounded sales entry", () => {
  it.each(["en", "es"])("offers the implemented estimate and walkthrough actions in a localized dashboard menu (%s)", locale => {
    state.allowed = true; state.restricted = false; state.locale = locale;
    const html = renderToStaticMarkup(createElement(QuickEstimateEntry, { menu: true }));
    expect(html).toContain('href="/estimates/quick"');
    expect(html).toContain((locale === "es" ? es : en).quickEstimate.salesAction);
    expect(html).toContain('href="/estimates/saved"');
    expect(html).toContain("/walkthroughs/start");
    expect(html.match(/<a /g)).toHaveLength(3);
  });
  it("hides entry for disabled authoring and restricted workspaces", () => {
    state.allowed = false; state.restricted = false;
    expect(renderToStaticMarkup(createElement(QuickEstimateEntry))).toBe("");
    state.allowed = true; state.restricted = true;
    expect(renderToStaticMarkup(createElement(QuickEstimateEntry))).toBe("");
  });
});
