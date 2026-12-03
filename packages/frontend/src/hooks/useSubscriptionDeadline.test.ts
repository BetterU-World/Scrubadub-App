// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { useSubscriptionDeadline } from "./useSubscriptionDeadline";

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2099-01-01"));
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers(); });

function Harness({ deadline = 1500, now = 1000 }: { deadline?: number | null; now?: number }) {
  const [nonce, refresh] = useState(0);
  useSubscriptionDeadline({ nextEvaluationAt: deadline, serverNow: now }, refresh);
  return createElement("span", null, nonce);
}

it("requests server re-evaluation at the relative deadline despite browser clock skew", () => {
  act(() => root.render(createElement(Harness)));
  act(() => vi.advanceTimersByTime(499)); expect(container.textContent).toBe("0");
  act(() => vi.advanceTimersByTime(1)); expect(container.textContent).toBe("1");
});
it("cancels stale timers on recovery and refreshes when a sleeping tab becomes visible", () => {
  act(() => root.render(createElement(Harness)));
  act(() => document.dispatchEvent(new Event("visibilitychange"))); expect(container.textContent).toBe("1");
  act(() => root.render(createElement(Harness, { deadline: null })));
  act(() => vi.advanceTimersByTime(1000)); expect(container.textContent).toBe("1");
});
it("replaces an old deadline when earlier failure evidence is discovered", () => {
  act(() => root.render(createElement(Harness)));
  act(() => root.render(createElement(Harness, { deadline: 1100 })));
  act(() => vi.advanceTimersByTime(100)); expect(container.textContent).toBe("1");
  act(() => vi.advanceTimersByTime(500)); expect(container.textContent).toBe("1");
});
