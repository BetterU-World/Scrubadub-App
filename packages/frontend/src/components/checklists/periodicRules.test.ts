// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { PeriodicRulesPanel } from "./PeriodicRulesPanel";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
let locale: "en" | "es" = "en",
  role = "owner",
  restricted = false;
const mocks = vi.hoisted(() => ({ save: vi.fn(), query: vi.fn() }));
const t = (key: string, args: any = {}) => {
  let value: any =
    key.split(".").reduce((o: any, k) => o?.[k], locale === "en" ? en : es) ??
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
      role,
      canManageBusinessConfiguration: role === "manager",
      canManageSchedule: true,
      canCreateJobs: true,
    },
    sessionToken: "verified",
  }),
}));
vi.mock("@/components/shared/RestrictedWorkspace", () => ({
  useWorkspaceRestriction: () => ({ restricted }),
}));
vi.mock("convex/react", () => ({
  useQuery: (ref: any) => {
    mocks.query(getFunctionName(ref));
    return [];
  },
  useMutation: () => mocks.save,
}));
// The shared editor has its own actual-component suite; this isolates parent publication/concurrency.
vi.mock("./ChecklistEditor", () => ({
  ChecklistEditor: ({ initial, onSave }: any) =>
    h(
      "button",
      {
        type: "button",
        onClick: () =>
          onSave({
            ...initial,
            sections: [
              {
                key: null,
                label: "Work",
                tasks: [
                  {
                    key: null,
                    label: "Fans",
                    completionRequired: true,
                    photoRequired: true,
                    notesAllowed: true,
                  },
                ],
              },
            ],
          }),
      },
      "Save task draft",
    ),
}));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  locale = "en";
  role = "owner";
  restricted = false;
  vi.clearAllMocks();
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
    root.render(
      h(PeriodicRulesPanel, {
        scheduleId: "schedule" as any,
        jobType: "standard",
      }),
    ),
  );
const click = async (key: string) =>
  act(async () => {
    const b = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === t(key),
    );
    expect(b).toBeTruthy();
    b!.click();
  });
const open = () =>
  act(async () => {
    const d = host.querySelector("details")!;
    d.open = true;
    d.dispatchEvent(new Event("toggle"));
  });
it.each(["en", "es"] as const)(
  "keeps %s drafts private until explicit publish and preserves failed-save drafts",
  async (lang) => {
    locale = lang;
    await render();
    expect(mocks.query).not.toHaveBeenCalled();
    await open();
    await click("periodic.create");
    await act(async () => {
      const e = host.querySelector("input[maxlength]")!;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(e, "Fans");
      e.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("periodic.editWork");
    await click("Save task draft");
    expect(mocks.save).not.toHaveBeenCalled();
    mocks.save.mockRejectedValue({ data: "periodic.errors.stale" });
    await click("periodic.publish");
    expect(host.textContent).toContain(t("periodic.stale"));
    expect(
      (host.querySelector("input[maxlength]") as HTMLInputElement).value,
    ).toBe("Fans");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await click("common.cancel");
    expect(host.querySelector("input[maxlength]")).toBeTruthy();
    confirm.mockReturnValue(true);
    await click("common.cancel");
    expect(host.querySelector("input[maxlength]")).toBeNull();
  },
);
it("keeps worker and sales-only roles outside configuration", async () => {
  role = "cleaner";
  await render();
  expect(host.textContent).toBe("");
  role = "sales";
  await render();
  expect(host.textContent).toBe("");
});
it("shows configuration to authorized managers and restricts subscription controls", async () => {
  role = "manager";
  restricted = true;
  await render();
  await open();
  expect(host.textContent).toContain(t("periodic.help"));
  expect(
    Array.from(host.querySelectorAll("button")).some(
      (b) => b.textContent === t("periodic.create"),
    ),
  ).toBe(false);
});
