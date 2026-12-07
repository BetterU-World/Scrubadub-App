// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getFunctionName } from "convex/server";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { AddOnChecklistPanel } from "./AddOnChecklistPanel";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
let locale: "en" | "es" = "en",
  state: any,
  restricted = false;
const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  bind: vi.fn(),
  queries: vi.fn(),
}));
const t = (key: string, args: any = {}) => {
  let result: any =
    key.split(".").reduce((o: any, k) => o?.[k], locale === "en" ? en : es) ??
    key;
  for (const [k, v] of Object.entries(args))
    result = String(result).split("{{" + k + "}}").join(String(v));
  return result;
};
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { _id: "owner", role: "owner" },
    sessionToken: "verified",
  }),
}));
vi.mock("@/components/shared/RestrictedWorkspace", () => ({
  useWorkspaceRestriction: () => ({ restricted }),
}));
vi.mock("convex/react", () => ({
  useQuery: (ref: any, args: any) => {
    mocks.queries(getFunctionName(ref), args);
    return getFunctionName(ref) === "addOnChecklists:get" ? state : [];
  },
  useMutation: (ref: any) =>
    getFunctionName(ref) === "addOnChecklists:save" ? mocks.save : mocks.bind,
}));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  locale = "en";
  restricted = false;
  vi.clearAllMocks();
  state = { definition: null, revision: null, editable: true };
  mocks.save.mockResolvedValue({
    definitionId: "definition",
    revisionId: "new",
  });
  mocks.bind.mockResolvedValue(null);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
const render = async () =>
  act(async () =>
    root.render(
      h(AddOnChecklistPanel, { addOnId: "oven" as any, name: "Oven" }),
    ),
  );
const click = async (key: string) =>
  act(async () =>
    Array.from(document.querySelectorAll("button"))
      .find((b) => b.textContent?.trim() === t(key))!
      .click(),
  );
const open = async () => {
  await render();
  expect(mocks.queries).not.toHaveBeenCalled();
  await act(async () => {
    const detail = host.querySelector("details")!;
    detail.open = true;
    detail.dispatchEvent(new Event("toggle"));
  });
};
const label = async (value: string) =>
  act(async () => {
    const input = host.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
function bound() {
  state = {
    definition: { _id: "definition", state: "active" },
    revision: {
      _id: "old",
      name: "Oven",
      purpose: "add_on",
      applicability: { jobTypes: ["standard"], propertyTypes: ["office"] },
      sections: [
        {
          key: "section",
          label: "Oven",
          tasks: [
            {
              key: "task",
              label: "Clean oven",
              completionRequired: true,
              photoRequired: true,
              notesAllowed: true,
            },
          ],
        },
      ],
    },
    editable: true,
  };
}
describe("catalog mini checklist authoring", () => {
  it.each(["en", "es"] as const)(
    "opens read-only, cancels without activation, then explicitly publishes in %s",
    async (language) => {
      locale = language;
      await open();
      await click("checklists.create");
      await click("common.cancel");
      expect(mocks.save).not.toHaveBeenCalled();
      await click("checklists.create");
      await label("Clean oven interior");
      await click("checklists.save");
      expect(mocks.save).toHaveBeenCalledOnce();
      expect(mocks.save.mock.calls[0][0]).toMatchObject({
        addOnId: "oven",
        expectedDefinitionId: null,
        expectedRevisionId: null,
        content: { purpose: "add_on" },
      });
      expect(
        mocks.save.mock.calls[0][0].content.sections[0].tasks[0].label,
      ).toBe("Clean oven interior");
      expect(mocks.bind).not.toHaveBeenCalled();
    },
  );
  it("keeps a stale draft and expected revision rather than adopting a reactive publication", async () => {
    bound();
    await open();
    await click("checklists.edit");
    await label("My unsaved task");
    state = {
      ...state,
      revision: { ...state.revision, _id: "latest", name: "Another manager" },
    };
    mocks.save.mockRejectedValue(Error("Checklist revision changed"));
    await render();
    await click("checklists.save");
    expect(mocks.save.mock.calls[0][0].expectedRevisionId).toBe("old");
    expect(host.querySelector("textarea")?.value).toBe("My unsaved task");
    await click("checklists.inspectLatest");
    expect(host.textContent).toContain("Another manager");
    expect(host.querySelector("textarea")?.value).toBe("My unsaved task");
  });
  it("removes only the binding after confirmation with captured concurrency guards", async () => {
    bound();
    await open();
    await click("addonChecklists.remove");
    expect(mocks.bind).not.toHaveBeenCalled();
    await act(async () =>
      Array.from(
        document.querySelector('[role="dialog"]')!.querySelectorAll("button"),
      )
        .find((b) => b.textContent === t("addonChecklists.remove"))!
        .click(),
    );
    expect(mocks.bind.mock.calls[0][0]).toMatchObject({
      definitionId: null,
      expectedDefinitionId: "definition",
      expectedRevisionId: "old",
    });
  });
  it("keeps restricted/inactive checklists read-only", async () => {
    bound();
    restricted = true;
    await open();
    expect(
      Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent === t("checklists.edit"),
      )?.disabled,
    ).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
