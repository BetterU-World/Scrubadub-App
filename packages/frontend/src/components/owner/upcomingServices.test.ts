// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { UpcomingServicesPanel } from "./UpcomingServicesPanel";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
let locale: "en" | "es" = "en",
  role = "owner",
  canSchedule = true;
const mocks = vi.hoisted(() => ({ query: vi.fn() }));
const t = (key: string, args: any = {}) => {
  let value: any =
    key.split(".").reduce((o: any, k) => o?.[k], locale === "en" ? en : es) ??
    args.defaultValue ??
    key;
  for (const [k, v] of Object.entries(args))
    value = String(value)
      .split("{{" + k + "}}")
      .join(String(v));
  return value;
};
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t, i18n: { language: locale } }),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: {
      _id: "manager",
      role,
      canManageSchedule: canSchedule,
      canCreateJobs: true,
      canManageBusinessConfiguration: false,
    },
    sessionToken: "verified",
  }),
}));
vi.mock("convex/react", () => ({
  useQuery: (ref: any, args: any) => mocks.query(getFunctionName(ref), args),
}));
const task = {
  label: "Saved task",
  instructions: "Safe instructions",
  completionRequired: true,
  photoRequired: true,
  notesAllowed: true,
  hasReference: true,
};
const row: any = {
  key: "saved",
  state: "saved",
  originalDate: "2030-01-07",
  currentDate: "2030-01-10",
  startTime: "09:00",
  type: "standard",
  propertyName: "Home",
  cancelled: false,
  requirements: "captured",
  baseSource: "property",
  baseTasks: 1,
  addOns: [{ name: "Oven", quantity: 2 }],
  periodic: [{ name: "Fans", slot: "Fans" }],
  sections: [
    { label: "Kitchen", kind: "base", tasks: [task] },
    {
      label: "Fans",
      kind: "periodic",
      tasks: [{ ...task, label: "Frozen fans" }],
    },
  ],
  hasMonthly: true,
  jobId: "job",
  jobStatus: "scheduled",
};
let data: any;
const fresh = () => ({
  startDate: "2030-01-07",
  endDate: "2030-01-20",
  today: "2030-01-07",
  timezone: "America/New_York",
  propertyName: "Home",
  scheduleStatus: "active",
  issues: [],
  validationLimited: true,
  overflow: false,
  hasEarlier: false,
  hasLater: true,
  cards: [
    structuredClone(row),
    {
      ...structuredClone(row),
      key: "projected",
      state: "projected",
      requirements: "projected",
      jobId: undefined,
    },
  ],
  monthlyConsumed: [],
});
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  locale = "en";
  role = "owner";
  canSchedule = true;
  data = fresh();
  mocks.query.mockReset().mockImplementation(() => data);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
const render = () =>
  act(async () =>
    root.render(h(UpcomingServicesPanel, { scheduleId: "schedule" as any })),
  );
const toggle = async (el: HTMLDetailsElement) => {
  await act(async () => {
    el.open = !el.open;
    el.dispatchEvent(new Event("toggle"));
  });
};
const open = async () => {
  await render();
  await toggle(host.querySelector("details")!);
};
const button = (key: string) =>
  Array.from(host.querySelectorAll("button")).find(
    (b) => b.textContent === t(key),
  )!;
it.each(["en", "es"] as const)(
  "distinguishes frozen/projected, hides tasks lazily, preserves policies and canonical links (%s)",
  async (lang) => {
    locale = lang;
    await render();
    expect(mocks.query).not.toHaveBeenCalled();
    await toggle(host.querySelector("details")!);
    expect(mocks.query.mock.lastCall?.[0]).toBe("upcomingServices:preview");
    expect(host.textContent).toContain(t("upcoming.state.saved"));
    expect(host.textContent).toContain(t("upcoming.state.projected"));
    expect(host.querySelectorAll('a[href="/jobs/job"]')).toHaveLength(1);
    expect(host.textContent).not.toContain("Frozen fans");
    const saved = host.querySelector("article")!;
    await toggle(saved.querySelector("details")!);
    expect(saved.textContent).toContain("Frozen fans");
    expect(saved.textContent).toContain(t("upcoming.photo"));
    expect(saved.textContent).toContain(t("upcoming.reference"));
    expect(saved.textContent).not.toContain("Saved task");
    await toggle(saved.querySelector("details")!.querySelector("details")!);
    expect(saved.textContent).toContain("Saved task");
    expect(saved.textContent).toContain("Safe instructions");
  },
);
it("navigates bounded windows and resets the offset when narrowing", async () => {
  await open();
  expect(button("upcoming.earlier").disabled).toBe(true);
  await act(async () => button("upcoming.later").click());
  expect(mocks.query.mock.lastCall?.[1]).toMatchObject({
    offsetDays: 14,
    days: 14,
    sessionToken: "verified",
    scheduleId: "schedule",
  });
  await act(async () => {
    const select = host.querySelector("select")!;
    select.value = "1";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(mocks.query.mock.lastCall?.[1]).toMatchObject({
    offsetDays: 0,
    days: 1,
  });
  data = { ...data, hasLater: false };
  await render();
  expect(button("upcoming.later").disabled).toBe(true);
});
it.each(["paused", "ended"] as const)(
  "explains %s and consumed monthly cancellations without generating links",
  async (status) => {
    data.scheduleStatus = status;
    data.cards = [{ ...row, cancelled: true, jobStatus: "cancelled" }];
    data.monthlyConsumed = [{ name: "Fans", month: "2030-01" }];
    await open();
    expect(host.textContent).toContain(t("upcoming." + status));
    expect(host.textContent).toContain(t("upcoming.cancelledMonthly"));
    expect(host.textContent).toContain(
      t("upcoming.claimed", { name: "Fans", month: "2030-01" }),
    );
  },
);
it("shows explicit overflow rather than partial saved cards, plus localized attention", async () => {
  data.overflow = true;
  data.cards = [];
  data.issues = ["relationship"];
  await open();
  expect(host.textContent).toContain(t("upcoming.overflow"));
  expect(host.textContent).toContain(t("upcoming.issues.relationship"));
  expect(host.querySelector('a[href="/calendar"]')).not.toBeNull();
  expect(host.querySelector("article")).toBeNull();
});
it("allows operational managers without configuration permissions, excludes workers and unauthorized managers", async () => {
  role = "manager";
  await open();
  expect(host.querySelector("article")).not.toBeNull();
  canSchedule = false;
  await render();
  expect(host.textContent).toBe("");
  role = "cleaner";
  await render();
  expect(host.textContent).toBe("");
});
it("shows loading and empty monthly guidance", async () => {
  data = undefined;
  await open();
  expect(host.textContent).toContain(t("common.loading"));
  data = { ...fresh(), cards: [] };
  await render();
  expect(host.textContent).toContain(t("upcoming.empty"));
  expect(host.textContent).toContain(t("upcoming.limited"));
});
