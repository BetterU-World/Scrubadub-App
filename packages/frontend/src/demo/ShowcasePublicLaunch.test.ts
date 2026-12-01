import en from "../i18n/en/common.json";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ShowcaseEntryPage } from "../pages/demo/ShowcaseEntryPage";
import { LandingPage } from "../pages/auth/LandingPage";
import { DemoClientRequestNewPage } from "../pages/demo/DemoClientRequestNewPage";
import { DemoClientPage } from "../pages/demo/DemoClientPage";
import {
  DemoOwnerDetailPage,
  DemoOwnerOperationsPage,
} from "../pages/demo/DemoOwnerOperationsPages";
import { getShowcaseWorker } from "./fixtures/operationsShowcaseFixtures";

const root = resolve(__dirname, "../../../..");
(globalThis as any).location = { pathname: "/", search: "", hash: "" };
describe("Showcase Public Launch V1", () => {
  it("renders the public persona entrance and transparency copy", () => {
    const html = renderToStaticMarkup(createElement(ShowcaseEntryPage));
    expect(html).toContain("Choose how you want to experience SCRUB");
    expect(html).toContain("/internal/demo/owner");
    expect(html).toContain("/internal/demo/worker");
    expect(html).toContain("/internal/demo/client");
    expect(html).toContain("fictional, representative workspace");
  });
  it("renders a local-only production-shaped client request form", () => {
    const html = renderToStaticMarkup(
      createElement(DemoClientRequestNewPage, {
        presentation: true,
        currentPath: "/internal/demo/client/requests/new",
      }),
    );
    expect(html).toContain("Request Service");
    expect(html).toContain("Linden House");
    expect(html).toContain("Review request");
    const source = readFileSync(
      resolve(
        root,
        "packages/frontend/src/pages/demo/DemoClientRequestNewPage.tsx",
      ),
      "utf8",
    );
    expect(source).toContain("setNotice(true)");
    expect(source).not.toContain("useMutation");
    expect(source).not.toContain("api.");
  });
  it("wires Request Service and Pay Online to Showcase-safe behavior", () => {
    const requests = renderToStaticMarkup(
      createElement(DemoClientPage, {
        page: "/requests",
        presentation: true,
        currentPath: "/internal/demo/client/requests",
      }),
    );
    expect(requests).toContain("Request Service");
    expect(requests).toContain("/requests/new");
    const source = readFileSync(
      resolve(root, "packages/frontend/src/pages/demo/DemoClientPage.tsx"),
      "utf8",
    );
    expect(source).toContain("onPay={() => setNotice(true)}");
    expect(source).not.toContain("stripe");
  });
  it("represents the current non-financial Operations Manager profile", () => {
    const manager = getShowcaseWorker("olivia") as any;
    expect(manager.role).toBe("Operations Manager");
    expect(manager.permissions.flatMap((x: any) => x[1])).toContain(
      "Manage schedules and Job Requests",
    );
    expect(manager.permissions.flatMap((x: any) => x[1])).not.toContain(
      "View financials",
    );
    const list = renderToStaticMarkup(
      createElement(DemoOwnerOperationsPage, {
        page: "/employees",
        presentation: true,
        currentPath: "/internal/demo/owner/employees",
      }),
    );
    const detail = renderToStaticMarkup(
      createElement(DemoOwnerDetailPage, {
        kind: "employee",
        id: "olivia",
        presentation: true,
        currentPath: "/internal/demo/owner/employees/olivia",
      }),
    );
    expect(list).toContain("Olivia Grant");
    expect(detail).toContain("Manager permissions");
    expect(detail).toContain("Owner authority remains separate");
  });
  it("keeps signup and ordinary Showcase links visible in the landing hero", async () => {
    const i18n = createInstance();
    await i18n.init({ lng: "en", defaultNS: "common", resources: { en: { common: en } } });
    const html = renderToStaticMarkup(createElement(I18nextProvider, { i18n, children: createElement(LandingPage) }));
    const hero = html.split('class="home-hero"')[1].split("</section>")[0];
    expect(hero).toMatch(/<a href="\/get-started"[^>]*>Start your 14-day free trial/);
    expect(hero).toMatch(/<a href="\/showcase"[^>]*>See SCRUB in action/);
  });
});
