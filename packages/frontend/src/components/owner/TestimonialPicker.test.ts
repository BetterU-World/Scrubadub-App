// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { TestimonialPicker } from "./TestimonialPicker";
import i18n from "@/i18n";
const state = vi.hoisted(() => ({
  data: undefined as any,
  value: undefined as any,
}));
vi.mock("convex/react", () => ({ useQuery: () => state.data }));
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
function Fixture() {
  const [value, setValue] = useState(state.value);
  return createElement(TestimonialPicker, {
    sessionToken: "owner",
    value,
    onChange: (next) => {
      state.value = next;
      setValue(next);
    },
  });
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  state.value = undefined;
  state.data = {
    available: true,
    items: [
      {
        id: "a",
        displayName: "A. Customer",
        rating: 5,
        comment: "<script>literal</script>",
      },
      { id: "b", displayName: "B. Customer", rating: 4, comment: "Second" },
    ],
  };
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  await i18n.changeLanguage("en");
  vi.unstubAllGlobals();
});
it.each(["en", "es"])(
  "chooses, orders, removes, intentionally clears and resets automatic in %s",
  async (lang) => {
    await i18n.changeLanguage(lang);
    await act(async () => root.render(createElement(Fixture)));
    const mode = host.querySelector("select")!;
    expect(mode.value).toBe("automatic");
    await act(async () => {
      mode.value = "selected";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(state.value).toEqual(["a", "b"]);
    expect(host.querySelector("script")).toBeNull();
    const up = [...host.querySelectorAll("button")].find(
      (b) =>
        b.getAttribute("aria-label") ===
        i18n.t("miniSiteSections.moveUp", { label: "B. Customer" }),
    )!;
    await act(async () => up.click());
    expect(state.value).toEqual(["b", "a"]);
    await act(async () =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === i18n.t("testimonialPicker.clear"))!
        .click(),
    );
    expect(state.value).toEqual([]);
    expect(host.textContent).toContain(i18n.t("testimonialPicker.empty"));
    await act(async () =>
      host.querySelector<HTMLInputElement>("input[type=checkbox]")!.click(),
    );
    expect(state.value).toEqual(["a"]);
    await act(async () => {
      mode.value = "automatic";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(state.value).toBeUndefined();
  },
);
it("retains withdrawn selections without private identity and allows removal when candidate reads fail closed", async () => {
  state.value = ["missing"];
  state.data = { available: false, items: [] };
  await act(async () => root.render(createElement(Fixture)));
  expect(host.textContent).toContain(i18n.t("testimonialPicker.withdrawn"));
  expect(host.textContent).toContain(i18n.t("testimonialPicker.unavailable"));
  await act(async () =>
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === i18n.t("testimonialPicker.remove"))!
      .click(),
  );
  expect(state.value).toEqual([]);
});
