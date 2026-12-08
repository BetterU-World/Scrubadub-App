// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getFunctionName } from "convex/server";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import {
  ResidentialSchedulesPanel,
  recurrenceSummary,
} from "./ResidentialSchedulesPanel";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
let locale: "en" | "es" = "en",
  restricted = false,
  role = "owner";
const mocks = vi.hoisted(() => ({ save: vi.fn(), status: vi.fn() }));
const t = (key: string, args: any = {}) => {
  const dict = locale === "en" ? en : es;
  const plural =
    args.count !== undefined ? (args.count === 1 ? "_one" : "_other") : "";
  const read = (path: string) =>
    path.split(".").reduce((v: any, k) => v?.[k], dict);
  let text = read(key + plural) ?? read(key) ?? key;
  for (const [k, v] of Object.entries(args))
    text = String(text)
      .split("{{" + k + "}}")
      .join(String(v));
  return text;
};
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t, i18n: { language: locale } }),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: {
      _id: "owner",
      companyId: "company",
      role,
      canManageSchedule: role === "manager",
      canCreateJobs: role === "manager",
    },
    sessionToken: "verified",
  }),
}));
vi.mock("@/components/shared/RestrictedWorkspace", () => ({
  useWorkspaceRestriction: () => ({ restricted }),
}));
vi.mock("convex/react", () => ({
  useQuery: () => [],
  usePaginatedQuery: (ref: any, args: any) => ({
    results:
      args === "skip"
        ? []
        : getFunctionName(ref) === "residentialSchedules:properties"
          ? [{ _id: "property", name: "Home", address: "Home" }]
          : [],
    status: "Exhausted",
    loadMore: vi.fn(),
  }),
  useMutation: (ref: any) =>
    getFunctionName(ref) === "residentialSchedules:save"
      ? mocks.save
      : mocks.status,
}));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  locale = "en";
  role = "owner";
  restricted = false;
  vi.clearAllMocks();
  history.replaceState({}, "", "/?recurring=true");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
const render = () => act(async () => root.render(h(ResidentialSchedulesPanel)));
const click = async (key: string) =>
  act(async () => {
    const button = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === t(key),
    );
    expect(button).toBeTruthy();
    button!.click();
  });
const change = async (selector: string, value: string) =>
  act(async () => {
    const input = host.querySelector(selector) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
it.each(["en", "es"] as const)(
  "keeps clear %s recurrence summaries, draft confirmation and failed-save recovery",
  async (lang) => {
    locale = lang;
    await render();
    await click("residential.create");
    expect(host.textContent).toContain(t("jobForm.duration"));
    expect(host.textContent).not.toContain("quick.duration");
    await change("input[type=date]", "2030-01-07");
    await change("input[type=time]", "10:00");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await click("common.cancel");
    expect(host.querySelector("form")).toBeTruthy();
    expect(confirm).toHaveBeenCalledWith(t("residential.discard"));
    mocks.save.mockRejectedValue({ data: "residential.errors.stale" });
    await act(async () =>
      host
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
    );
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      t("residential.errors.stale"),
    );
    expect(
      (host.querySelector('input[type="time"]') as HTMLInputElement).value,
    ).toBe("10:00");
    confirm.mockReturnValue(true);
    await click("common.cancel");
    expect(host.querySelector("form")).toBeNull();
    expect(
      recurrenceSummary(
        {
          frequency: "weekly",
          intervalWeeks: 2,
          daysOfWeek: [1],
          startDate: "2030-01-07",
          startTime: "09:00",
        },
        lang,
        t,
      ),
    ).toContain(lang === "en" ? "Every 2 weeks" : "Cada 2 semanas");
  },
);
it("uses manager scheduling capabilities and keeps restricted history read-only", async () => {
  role = "manager";
  await render();
  expect(host.textContent).toContain(t("residential.create"));
  restricted = true;
  await render();
  expect(
    Array.from(host.querySelectorAll("button")).some(
      (b) => b.textContent === t("residential.create"),
    ),
  ).toBe(false);
});
it("does not expose recurrence controls to a worker", async () => {
  role = "cleaner";
  await render();
  expect(host.textContent).toBe("");
});
