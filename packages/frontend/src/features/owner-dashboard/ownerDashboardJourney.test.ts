import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
const state = vi.hoisted(() => ({ language: "en" }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key.split(".").reduce((o: any, k) => o?.[k], state.language === "en" ? en : es) ?? key }) }));
import { OwnerDashboardPresentation } from "./OwnerDashboardPresentation";
import { adaptProductionOwnerDashboard } from "./ownerDashboardAdapter";
it.each(["en", "es"])("offers the existing Quick Job route directly on the production owner dashboard (%s)", language => {
  state.language = language;
  const model = adaptProductionOwnerDashboard({ firstName: "Ana", companyName: "Pine Cleaning", stats: undefined });
  const html = renderToStaticMarkup(createElement(OwnerDashboardPresentation, { model, interactionMode: "production" }));
  expect(html).toContain('href="/jobs/quick"');
  expect(html).toContain((language === "en" ? en : es).quick.schedule);
  const demo = renderToStaticMarkup(createElement(OwnerDashboardPresentation, { model, interactionMode: "static" }));
  expect(demo).not.toContain('href="/jobs/quick"');
});
