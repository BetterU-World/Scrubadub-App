// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { getFunctionName } from "convex/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requests: [] as Array<{ name: string; args: Record<string, unknown> }>, more: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("convex/react", () => ({ usePaginatedQuery: (reference: unknown, args: Record<string, unknown>) => {
  mocks.requests.push({ name: getFunctionName(reference as never), args });
  return { results: args.search === "Harbor" ? [{ _id: "older-eligible", name: "Harbor target" }] : [], status: args.search ? "Exhausted" : "CanLoadMore", loadMore: mocks.more };
} }));
import { ChecklistDefaultPicker } from "./ChecklistDefaultPicker";

describe("independent applicable-default picker", () => {
  it("finds and selects a search result outside loaded library pages, retaining selection across searches", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers(); mocks.requests.length = 0; mocks.more.mockClear();
    const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
    function Picker() {
      const [selected, setSelected] = useState({ id: "", name: "" });
      return createElement(ChecklistDefaultPicker, { auth: { sessionToken: "verified" }, jobType: "standard", propertyType: "office",
        value: selected.id, selectedName: selected.name, disabled: false, onChange: (id, name) => setSelected({ id, name }) });
    }
    try {
      await act(async () => root.render(createElement(Picker)));
      const more = Array.from(host.querySelectorAll("button")).find(button => button.textContent === "checklists.loadDefaultMatches")!;
      await act(async () => more.click()); expect(mocks.more).toHaveBeenCalledWith(50);
      const search = host.querySelector("input")!;
      const enter = async (value: string) => {
        await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, value); search.dispatchEvent(new Event("input", { bubbles: true })); });
        await act(async () => vi.advanceTimersByTimeAsync(250));
      };
      await enter("Harbor");
      const select = host.querySelector("select")!;
      expect(Array.from(select.options).map(option => option.textContent)).toContain("Harbor target");
      await act(async () => { select.value = "older-eligible"; select.dispatchEvent(new Event("change", { bubbles: true })); });
      expect(select.value).toBe("older-eligible");
      await enter("No match");
      expect(select.value).toBe("older-eligible");
      expect(select.selectedOptions[0].textContent).toBe("Harbor target");
      expect(host.textContent).toContain("checklists.noDefaultMatches");
      expect(mocks.requests.every(request => request.name === "queries/checklistDefinitions:defaultCandidates")).toBe(true);
      expect(mocks.requests.at(-1)?.args).toMatchObject({ sessionToken: "verified", jobType: "standard", propertyType: "office", search: "No match" });
    } finally { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); }
  });
});
